/**
 * A table of compounds read from SDF, CSV/TSV or SMILES text. Reading only cuts
 * the text into rows; structures are worked out later, where they are needed.
 */
import { createSdfSplitter } from './sdfBatch';
import { parseSdfFields } from './sdfData';

export interface CompoundRow {
  /** Position in the file, from 1. */
  id: number;
  name: string;
  /** An SDF record without its `$$$$` line, or a SMILES. */
  kind: 'record' | 'smiles';
  structure: string;
  /** Data items or other columns, by name. */
  fields: Map<string, string>;
}
export interface CompoundFile { rows: CompoundRow[]; columns: string[] }
export interface CompoundFacts {
  smiles?: string;
  formula?: string;
  mw?: number;
  logp?: number;
  tpsa?: number;
  hbd?: number;
  hba?: number;
  error?: string;
}
export type FactKey = 'formula' | 'mw' | 'logp' | 'tpsa' | 'hbd' | 'hba';
export const FACT_COLUMNS: { key: FactKey; label: string }[] = [
  { key: 'formula', label: 'Formula' },
  { key: 'mw', label: 'MW' },
  { key: 'logp', label: 'LogP' },
  { key: 'tpsa', label: 'TPSA' },
  { key: 'hbd', label: 'HBD' },
  { key: 'hba', label: 'HBA' },
];
export type SortKey = { kind: 'id' } | { kind: 'name' } | { kind: 'fact'; key: FactKey } | { kind: 'field'; name: string };

/** Rows of delimiter-separated text; quoted cells may hold delimiters and line breaks. */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = false;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((value) => value.trim() !== ''));
}

function readSdf(text: string): CompoundFile {
  const rows: CompoundRow[] = [];
  const columns = new Set<string>();
  const splitter = createSdfSplitter((record) => {
    const fields = new Map<string, string>();
    for (const { name, value } of parseSdfFields(record)) {
      // A name used twice in one record keeps both values.
      fields.set(name, fields.has(name) ? `${fields.get(name)}\n${value}` : value);
      columns.add(name);
    }
    const end = record.indexOf('\n');
    rows.push({ id: rows.length + 1, name: record.slice(0, Math.max(0, end)).trim(), kind: 'record', structure: record, fields });
  });
  splitter.push(text);
  splitter.end();
  return { rows, columns: [...columns] };
}

function readDelimited(text: string, delimiter: string): CompoundFile {
  const [header = [], ...body] = parseDelimited(text.replace(/^\uFEFF/, ''), delimiter);
  const names = header.map((name, i) => name.trim() || `Column ${i + 1}`);
  const structureColumn = names.findIndex((name) => /smiles/i.test(name));
  if (structureColumn < 0) throw new Error('No column named SMILES');
  const nameColumn = names.findIndex((name) => /^(name|compound( name)?|title|id)$/i.test(name));
  const rest = names.map((name, i) => ({ name, i })).filter(({ i }) => i !== structureColumn && i !== nameColumn);
  return {
    columns: rest.map(({ name }) => name),
    rows: body.map((cells, index) => ({
      id: index + 1,
      name: nameColumn < 0 ? '' : (cells[nameColumn] ?? '').trim(),
      kind: 'smiles',
      structure: (cells[structureColumn] ?? '').trim(),
      fields: new Map(rest.map(({ name, i }) => [name, cells[i] ?? ''])),
    })),
  };
}

/** One "SMILES name" per line. */
function readSmiles(text: string): CompoundFile {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean);
  if (/^smiles\b/i.test(lines[0] ?? '')) lines.shift();
  return {
    columns: [],
    rows: lines.map((line, index) => {
      const [structure] = line.split(/\s+/, 1);
      return { id: index + 1, name: line.slice(structure.length).trim(), kind: 'smiles', structure, fields: new Map() };
    }),
  };
}

export function readCompounds(fileName: string, text: string): CompoundFile {
  if (/\.(sdf|sd|mol)$/i.test(fileName)) return readSdf(text);
  if (/\.csv$/i.test(fileName)) return readDelimited(text, ',');
  if (/\.(tsv|tab)$/i.test(fileName)) return readDelimited(text, '\t');
  return readSmiles(text);
}

function sortValue(row: CompoundRow, facts: CompoundFacts | undefined, key: SortKey): string | number | undefined {
  switch (key.kind) {
    case 'id': return row.id;
    case 'name': return row.name || undefined;
    case 'fact': return facts?.[key.key];
    default: {
      const value = row.fields.get(key.name)?.trim();
      if (!value) return undefined;
      const number = Number(value);
      return Number.isFinite(number) ? number : value;
    }
  }
}

/** Numbers before text, and rows without a value last in either direction. */
export function sortRows(rows: CompoundRow[], facts: ReadonlyMap<number, CompoundFacts>, key: SortKey, descending: boolean): CompoundRow[] {
  const direction = descending ? -1 : 1;
  return rows
    .map((row) => ({ row, value: sortValue(row, facts.get(row.id), key) }))
    .sort((a, b) => {
      if (a.value === undefined || b.value === undefined) {
        return Number(a.value === undefined) - Number(b.value === undefined) || a.row.id - b.row.id;
      }
      const order = typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value
        : typeof a.value === 'number' ? -1
          : typeof b.value === 'number' ? 1
            : a.value.localeCompare(b.value);
      return order * direction || a.row.id - b.row.id;
    })
    .map(({ row }) => row);
}

const csvCell = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** CSV of the rows with their computed properties. A column of the file that has a computed one's name keeps both. */
export function toCsv(file: CompoundFile, rows: CompoundRow[], facts: ReadonlyMap<number, CompoundFacts>): string {
  const header = ['SMILES', 'Name', ...file.columns, ...FACT_COLUMNS.map((column) => column.label)];
  const body = rows.map((row) => {
    const known = facts.get(row.id);
    return [
      row.kind === 'smiles' ? row.structure : known?.smiles ?? '',
      row.name,
      ...file.columns.map((name) => row.fields.get(name) ?? ''),
      ...FACT_COLUMNS.map((column) => String(known?.[column.key] ?? '')),
    ];
  });
  return [header, ...body].map((cells) => `${cells.map(csvCell).join(',')}\n`).join('');
}

export function toSmilesList(rows: CompoundRow[], facts: ReadonlyMap<number, CompoundFacts>): string {
  return rows.map((row) => {
    const smiles = row.kind === 'smiles' ? row.structure : facts.get(row.id)?.smiles;
    return smiles ? `${smiles}${row.name ? `\t${row.name}` : ''}\n` : '';
  }).join('');
}

/** A data item value ends at a blank line, so blank lines inside one are dropped. */
const dataItem = (name: string, value: string) => `>  <${name.replace(/[<>\r\n]/g, ' ')}>\n${value.split(/\r\n?|\n/).filter((line) => line.trim()).map((line) => `${line}\n`).join('')}\n`;

/**
 * SDF of the rows. A record read from SDF is written as it was read, so nothing
 * of it is lost; a SMILES row takes its drawing from `molfiles`.
 */
export function toSdfList(rows: CompoundRow[], molfiles: ReadonlyMap<number, string>): string {
  return rows.map((row) => {
    if (row.kind === 'record') return `${row.structure}$$$$\n`;
    const molfile = molfiles.get(row.id);
    if (!molfile) return '';
    const lines = molfile.split('\n');
    const end = lines.findIndex((line) => line.startsWith('M  END'));
    const block = [row.name, ...lines.slice(1, end + 1)].join('\n');
    return `${block}\n${[...row.fields].map(([name, value]) => dataItem(name, value)).join('')}$$$$\n`;
  }).join('');
}
