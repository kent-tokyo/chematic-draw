/** What the command line and the MCP server do besides converting. */
import * as wasmBridge from '../renderer/wasm/wasmBridge';
import * as rules from '../wasm/names/names_wasm';
import * as cjk from '../wasm/names-cjk/names_cjk';
import * as english from '../wasm/names-en/names_en';
import { preferSingleCompounds } from '../renderer/lib/preferSingle';
import { applyDocumentEdits } from '../renderer/lib/documentEdits';
import { parseStructure, splitRecords, write, type Format } from './convert';

export interface Report {
  output: string;
  /** False when the answer is "no": invalid, different, not found or not kept. */
  ok: boolean;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const json = (value: unknown, ok: boolean): Report => ({ output: `${JSON.stringify(value, null, 2)}\n`, ok });

function records(text: string, inputName?: string) {
  const found = splitRecords(text, inputName);
  if (found.length === 0) throw new Error('The input holds no structure');
  return found;
}

/** Errors (unreadable, impossible valence) and warnings, record by record. */
export function validate(text: string, inputName?: string): Report {
  const results = records(text, inputName).map((record, index) => {
    const at = { record: index + 1, name: record.name };
    try {
      return { ...at, ...wasmBridge.validateMolecule(parseStructure(record.text)) };
    } catch (error) {
      return { ...at, valid: false, errors: [message(error)], warnings: [] as string[] };
    }
  });
  return json(results, results.every((result) => result.valid));
}

/** A systematic English name for each structure, where the naming rules reach. */
export function nameStructures(text: string, inputName?: string): Report {
  let ok = true;
  const lines = records(text, inputName).map((record) => {
    let smiles = '';
    let name = '';
    try {
      smiles = wasmBridge.toCanonicalSmiles(parseStructure(record.text));
      name = rules.smiles_to_name(smiles);
    } catch {
      // An unreadable record stays in the list, without a name.
    }
    ok &&= name !== '';
    return `${smiles}\t${name}`;
  });
  return { output: `${lines.join('\n')}\n`, ok };
}

/** SMILES for a name, from the offline tables and naming rules only. */
export function resolveName(name: string): Report {
  const latin = /^[\x20-\x7e]*$/.test(name);
  let found = latin ? (JSON.parse(english.lookup_name(name)) as string[]) : [];
  if (latin && found.length === 0) found = [rules.english_name_to_smiles(name)].filter(Boolean);
  if (found.length === 0) found = JSON.parse(cjk.lookup_name(name)) as string[];
  found = preferSingleCompounds(found);
  return { output: found.map((smiles) => `${smiles}\n`).join(''), ok: found.length > 0 };
}

/** Whether two structures are the same compound, and how alike they are. */
export function compare(first: string, second: string): Report {
  const [a, b] = [first, second].map(parseStructure);
  const [inchiA, inchiB] = [a, b].map((molecule) => wasmBridge.toInchi(molecule));
  const same = inchiA === inchiB;
  const mcs = wasmBridge.findMcs(a, b);
  return json({
    same_inchi: same,
    smiles: [a, b].map((molecule) => wasmBridge.toCanonicalSmiles(molecule)),
    tanimoto: wasmBridge.tanimotoSimilarity(wasmBridge.getFingerprint(a), wasmBridge.getFingerprint(b)),
    common_substructure: mcs,
  }, same);
}

/** The records that hold the SMARTS pattern, with the positions of its atoms. */
export function search(text: string, pattern: string, inputName?: string): Report {
  const matches: { record: number; name: string; smiles: string; atoms: number[] }[] = [];
  const errors: string[] = [];
  records(text, inputName).forEach((record, index) => {
    try {
      const molecule = parseStructure(record.text);
      const atoms = wasmBridge.smarts(molecule, pattern);
      if (atoms.length === 0) return;
      matches.push({ record: index + 1, name: record.name, smiles: wasmBridge.toCanonicalSmiles(molecule), atoms });
    } catch (error) {
      errors.push(`Record ${index + 1}: ${message(error)}`);
    }
  });
  // A wrong pattern fails on every record: say so instead of "no match".
  if (matches.length === 0 && errors.length > 0) throw new Error(errors.join('\n'));
  return json({ matches, errors }, matches.length > 0);
}

/**
 * Change one structure with the editor's operations. Atom and bond ids are
 * those of the `json` format. A result with impossible valences is written
 * and reported, as the editor does.
 */
export function editStructure(text: string, edits: unknown, format: Format, style = 'default'): { output: string; problems: string[] } {
  if (format === 'tsv') throw new Error('Edits write a structure, not a table');
  const found = records(text);
  if (found.length > 1) throw new Error(`Edits apply to one structure; the input has ${found.length}`);
  const molecule = applyDocumentEdits(parseStructure(found[0].text), typeof edits === 'string' ? JSON.parse(edits) : edits, wasmBridge);
  const { errors, warnings } = wasmBridge.validateMolecule(molecule);
  return { output: write(molecule, found[0].name, format, style), problems: [...errors, ...warnings] };
}

const ROUNDTRIP = {
  smiles: wasmBridge.toCanonicalSmiles,
  mol: wasmBridge.toMolV2000,
  mol3000: wasmBridge.toMolV3000,
  sdf: wasmBridge.toSdf,
  cml: wasmBridge.toCml,
  mrv: wasmBridge.toMrv,
  mol2: wasmBridge.toMol2,
  cxsmiles: wasmBridge.toCxsmiles,
};

/** Saves each structure in every format, reads it back and compares InChI. */
export function checkRoundtrip(text: string, inputName?: string): Report {
  const failures: { record: number; name: string; format: string; reason: string }[] = [];
  const all = records(text, inputName);
  all.forEach((record, index) => {
    const fail = (format: string, reason: string) => failures.push({ record: index + 1, name: record.name, format, reason });
    let molecule;
    let before: string;
    try {
      molecule = parseStructure(record.text);
      before = wasmBridge.toInchi(molecule);
    } catch (error) {
      fail('input', message(error));
      return;
    }
    for (const [format, save] of Object.entries(ROUNDTRIP)) {
      try {
        const after = wasmBridge.toInchi(wasmBridge.parseMolecule(save(molecule)));
        if (after !== before) fail(format, `InChI changed: ${before} -> ${after}`);
      } catch (error) {
        fail(format, message(error));
      }
    }
  });
  return json({ checked: all.length, formats: Object.keys(ROUNDTRIP), failures }, failures.length === 0);
}
