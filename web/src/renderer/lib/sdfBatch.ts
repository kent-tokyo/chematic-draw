/**
 * Batch conversion of an SDF file of any size: the text arrives in pieces and
 * the records are converted a few hundred at a time.
 */
import type { MoleculeDto } from '../store/types';
import type { SdfConversion } from '../wasm/wasmBridge';

export type SdfTarget = 'sdf' | 'smiles';
export interface SdfEngine {
  convertSdf(text: string, to: SdfTarget): SdfConversion;
  /** Reads one record, with its repeating units. */
  parse(record: string): MoleculeDto;
  /** A one-record SDF of the molecule, with its repeating units. */
  toSdf(molecule: MoleculeDto): string;
  toSmiles(molecule: MoleculeDto): string;
}
export interface SdfBatchResult {
  /** The converted records, in order, in pieces that are not joined. */
  parts: string[];
  converted: number;
  errors: SdfConversion['errors'];
  warnings: SdfConversion['warnings'];
}

const BATCH = 500;
const END_OF_RECORD = /^\$\$\$\$[ \t\r]*$/;

/** Cuts text that arrives in pieces into SDF records, without their `$$$$` lines. */
export function createSdfSplitter(emit: (record: string) => void) {
  let rest = '';
  let lines: string[] = [];
  const take = (line: string) => {
    if (!END_OF_RECORD.test(line)) { lines.push(line); return; }
    emit(lines.length ? `${lines.join('\n')}\n` : '');
    lines = [];
  };
  return {
    push(chunk: string) {
      const pieces = (rest + chunk).split('\n');
      rest = pieces.pop()!;
      pieces.forEach(take);
    },
    /** A last record may lack its `$$$$`; blank text after the last one is not a record. */
    end() {
      if (rest) take(rest);
      rest = '';
      if (lines.some((line) => line.trim())) emit(`${lines.join('\n')}\n`);
      lines = [];
    },
  };
}

/** The structure lines of a record: everything through "M  END". */
function structureLines(record: string): string[] {
  const lines = record.split(/\r?\n/);
  const end = lines.findIndex((line) => line.startsWith('M  END'));
  return end < 0 ? lines : lines.slice(0, end + 1);
}

const hasSgroups = (lines: string[]) => lines.some((line) => line.startsWith('M  STY') || line.startsWith('M  V30 BEGIN SGROUP'));

/** One record with repeating units, the way opening and saving it would write it. */
function convertWithSgroups(record: string, to: SdfTarget, engine: SdfEngine) {
  const lines = record.split(/\r?\n/);
  const structure = structureLines(record);
  const molecule = engine.parse(`${structure.join('\n')}\n`);
  const name = lines[0]?.trimEnd() ?? '';
  if (to === 'smiles') {
    const smiles = engine.toSmiles(molecule);
    return { text: name ? `${smiles}\t${name}\n` : `${smiles}\n`, warning: 'S-groups are not carried over' };
  }
  const written = engine.toSdf(molecule).split('\n').slice(1);
  const end = written.findIndex((line) => line.startsWith('M  END'));
  const data = lines.slice(structure.length);
  while (data.length && data[data.length - 1] === '') data.pop();
  const text = [name, ...written.slice(0, end + 1), ...data, ...(data.length ? [''] : []), '$$$$', ''].join('\n');
  // Repeating units, superatoms and data fields are kept; other kinds are not.
  const declared = structure.filter((line) => line.startsWith('M  STY'))
    .reduce((sum, line) => sum + Number(line.slice(6, 9)), 0)
    + structure.filter((line) => /^M {2}V30 \d+ [A-Z]{3}\b/.test(line)).length;
  return { text, warning: declared > (molecule.sru?.length ?? 0) + (molecule.sgroups?.length ?? 0) ? 'Some S-groups are not carried over' : null };
}

export function createSdfBatch(to: SdfTarget, engine: SdfEngine) {
  const result: SdfBatchResult = { parts: [], converted: 0, errors: [], warnings: [] };
  let waiting: string[] = [];
  let done = 0; // records before those waiting

  const flush = () => {
    if (!waiting.length) return;
    const converted = engine.convertSdf(waiting.map((record) => `${record}$$$$\n`).join(''), to);
    result.parts.push(converted.text);
    result.converted += converted.converted;
    for (const problem of converted.errors) result.errors.push({ ...problem, record: problem.record + done });
    for (const problem of converted.warnings) result.warnings.push({ ...problem, record: problem.record + done });
    done += waiting.length;
    waiting = [];
  };

  const add = (record: string) => {
    if (!hasSgroups(structureLines(record))) {
      waiting.push(record);
      if (waiting.length >= BATCH) flush();
      return;
    }
    flush();
    done += 1;
    try {
      const { text, warning } = convertWithSgroups(record, to, engine);
      result.parts.push(text);
      result.converted += 1;
      if (warning) result.warnings.push({ record: done, message: warning });
    } catch (error) {
      result.errors.push({ record: done, message: error instanceof Error ? error.message : String(error) });
    }
  };

  const splitter = createSdfSplitter(add);
  return {
    push: splitter.push,
    finish(): SdfBatchResult {
      splitter.end();
      flush();
      return result;
    },
  };
}
