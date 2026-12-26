import * as wasmBridge from '../renderer/wasm/wasmBridge';
import { parseSdfFields, withSdfFields } from '../renderer/lib/sdfData';
import { validateMoleculeDocument } from '../renderer/lib/documentCommands';
import type { MoleculeDto } from '../renderer/store/types';

export const FORMATS = ['smi', 'mol', 'mol3000', 'sdf', 'cml', 'mrv', 'mol2', 'cxsmiles', 'inchi', 'svg', 'tsv', 'helm', 'json'] as const;
export type Format = typeof FORMATS[number];

export interface Conversion {
  output: string;
  converted: number;
  /** One line per record that could not be converted. */
  errors: string[];
}

interface Record_ { text: string; name: string }

/** SDF is one record per `$$$$`, SMILES lists one per line, anything else is one record. */
export function splitRecords(text: string, inputName = ''): Record_[] {
  if (!text.trim()) return [];
  const extension = inputName.toLowerCase().split('.').pop() ?? '';
  if (extension === 'sdf' || /^\$\$\$\$/m.test(text)) {
    return text.split(/^\$\$\$\$[ \t]*\r?(?:\n|$)/m).filter((record) => record.trim())
      .map((record) => ({ text: record, name: record.split(/\r?\n/, 1)[0].trim() }));
  }
  if (extension === 'smi' || extension === 'smiles' || extension === 'txt') {
    return text.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).map((line) => {
      const [smiles, ...name] = line.trim().split(/\s+/);
      return { text: smiles, name: name.join(' ') };
    });
  }
  return [{ text, name: '' }];
}

/**
 * The formats the engine converts by itself, about twice as fast. Repeating
 * units and CDXML drawings are only kept by reading the molecule out.
 */
const DIRECT = { smi: 'smiles', mol: 'mol', mol3000: 'mol-v3000', sdf: 'sdf' } as const;

function writeDirect(record: Record_, format: keyof typeof DIRECT): string | null {
  if (isDocument(record.text) || record.text.includes('<CDXML') || /^M {2}(STY|V30 BEGIN SGROUP)/m.test(record.text)) return null;
  const text = wasmBridge.convertText(record.text, DIRECT[format]);
  if (format === 'smi') return `${text}${record.name ? `\t${record.name}` : ''}\n`;
  if (format === 'sdf') return titled(withSdfFields(text, parseSdfFields(record.text)), record.name);
  return titled(text, record.name);
}

/** The editor's own document, as the `json` format writes it. */
const isDocument = (text: string) => text.trimStart().startsWith('{');

/** Read one structure in any format, the editor's document included. */
export function parseStructure(text: string): MoleculeDto {
  if (!isDocument(text)) return wasmBridge.parseMolecule(text);
  const document = JSON.parse(text) as MoleculeDto;
  const errors = validateMoleculeDocument(document);
  if (errors.length > 0) throw new Error(errors.join('; '));
  return document;
}

function read(record: Record_): MoleculeDto {
  const molecule = parseStructure(record.text);
  const fields = parseSdfFields(record.text);
  return fields.length ? { ...molecule, sdf_fields: fields } : molecule;
}

/** Put the record's name on the title line a MOL record begins with. */
const titled = (molfile: string, name: string) => (name ? name + molfile.slice(molfile.indexOf('\n')) : molfile);

export function write(molecule: MoleculeDto, name: string, format: Format, style: string): string {
  switch (format) {
    case 'smi': return `${wasmBridge.toCanonicalSmiles(molecule)}${name ? `\t${name}` : ''}\n`;
    case 'mol': return titled(wasmBridge.toMolV2000(molecule), name);
    case 'mol3000': return titled(wasmBridge.toMolV3000(molecule), name);
    case 'sdf': return titled(wasmBridge.toSdf(molecule), name);
    case 'json': return `${JSON.stringify(molecule)}\n`;
    case 'cml': return wasmBridge.toCml(molecule);
    case 'mrv': return `${wasmBridge.toMrv(molecule)}\n`;
    case 'mol2': return wasmBridge.toMol2(molecule);
    case 'cxsmiles': return `${wasmBridge.toCxsmiles(molecule)}${name ? `\t${name}` : ''}\n`;
    case 'inchi': return `${wasmBridge.toInchi(molecule)}\n`;
    case 'helm': return `${wasmBridge.toHelm(molecule)}${name ? `\t${name}` : ''}\n`;
    case 'svg': return wasmBridge.toSvg(molecule, style === 'acs' || style === 'nature' || style === 'rsc' ? style : 'default');
    case 'tsv': {
      const p = wasmBridge.getProperties(molecule);
      return `${[name, wasmBridge.toCanonicalSmiles(molecule), p.formula, p.molecular_weight.toFixed(3), p.logp.toFixed(2), p.tpsa.toFixed(2), p.hbd, p.hba, p.rotatable_bonds].join('\t')}\n`;
    }
  }
}

const TSV_HEADER = 'name\tsmiles\tformula\tmw\tlogp\ttpsa\thbd\thba\trotatable_bonds\n';

export function convert(text: string, format: Format, options: { inputName?: string; style?: string } = {}): Conversion {
  const records = splitRecords(text, options.inputName);
  if (records.length === 0) throw new Error('The input holds no structure');
  if (records.length > 1 && (format === 'mol' || format === 'mol3000' || format === 'cml' || format === 'mrv' || format === 'mol2' || format === 'svg' || format === 'json')) {
    throw new Error(`${format} holds one structure; the input has ${records.length}. Use sdf, smi or tsv.`);
  }
  const outputs: string[] = [];
  const errors: string[] = [];
  records.forEach((record, index) => {
    try {
      const direct = format in DIRECT ? writeDirect(record, format as keyof typeof DIRECT) : null;
      outputs.push(direct ?? write(read(record), record.name, format, options.style ?? 'default'));
    } catch (error) {
      errors.push(`Record ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  return { output: (format === 'tsv' ? TSV_HEADER : '') + outputs.join(''), converted: outputs.length, errors };
}
