/**
 * S-groups: structural repeating units (polymer brackets), superatoms (SUP) and
 * data fields (DAT). Each is a set of atoms, so what is drawn for it follows
 * the structure when atoms move. chem-wasm does not read or write S-groups.
 */
import type { MoleculeDto } from '../store/types';
import type { Sgroup, SruUnit } from '../../../../packages/chematic-contract/src/index';

export type { SruUnit } from '../../../../packages/chematic-contract/src/index';

type Point = [number, number];
export interface SruBrackets {
  /** Each bracket as tick, end, end, tick. */
  lines: Point[][];
  /** Lower end of the right-hand bracket, where the label goes. */
  label: Point;
}

interface Shape {
  atoms: Array<{ id: number; x: number; y: number }>;
  bonds: Array<{ from: number; to: number }>;
}

const crossingBonds = <B extends { from: number; to: number }>(bonds: B[], members: Set<number>): B[] =>
  bonds.filter((bond) => members.has(bond.from) !== members.has(bond.to));

/** Brackets in the coordinates of `shape`; `up` is -1 when y grows downwards. */
export function sruBrackets(shape: Shape, unit: Pick<SruUnit, 'atoms'>, up: 1 | -1 = -1): SruBrackets | null {
  const at = new Map(shape.atoms.map((atom) => [atom.id, atom]));
  const members = new Set(unit.atoms.filter((id) => at.has(id)));
  if (members.size === 0) return null;
  const lengths = shape.bonds
    .flatMap((bond) => {
      const a = at.get(bond.from);
      const b = at.get(bond.to);
      return a && b ? [Math.hypot(a.x - b.x, a.y - b.y)] : [];
    })
    .filter((length) => length > 0)
    .sort((a, b) => a - b);
  const length = lengths[Math.floor(lengths.length / 2)] ?? 40;
  const half = length * 0.45;
  const tick = length * 0.15;
  const bracket = (middle: Point, inward: Point): Point[] => {
    const across: Point = [-inward[1] * half, inward[0] * half];
    const a: Point = [middle[0] + across[0], middle[1] + across[1]];
    const b: Point = [middle[0] - across[0], middle[1] - across[1]];
    return [[a[0] + inward[0] * tick, a[1] + inward[1] * tick], a, b, [b[0] + inward[0] * tick, b[1] + inward[1] * tick]];
  };

  const crossing = crossingBonds(shape.bonds, members).filter((bond) => at.has(bond.from) && at.has(bond.to));
  let lines: Point[][];
  if (crossing.length === 2) {
    lines = crossing.map((bond) => {
      const inside = at.get(members.has(bond.from) ? bond.from : bond.to)!;
      const outside = at.get(members.has(bond.from) ? bond.to : bond.from)!;
      const size = Math.hypot(inside.x - outside.x, inside.y - outside.y) || 1;
      return bracket(
        [(inside.x + outside.x) / 2, (inside.y + outside.y) / 2],
        [(inside.x - outside.x) / size, (inside.y - outside.y) / size],
      );
    });
  } else {
    const xs = [...members].map((id) => at.get(id)!.x);
    const ys = [...members].map((id) => at.get(id)!.y);
    const middle = (Math.min(...ys) + Math.max(...ys)) / 2;
    const tall = (Math.max(...ys) - Math.min(...ys)) / 2 + half;
    lines = [[Math.min(...xs) - half, 1], [Math.max(...xs) + half, -1]].map(([x, inward]) => [
      [x + inward * tick, middle - tall], [x, middle - tall], [x, middle + tall], [x + inward * tick, middle + tall],
    ]);
  }
  const rightmost = lines.reduce((best, line) => (line[1][0] + line[2][0] > best[1][0] + best[2][0] ? line : best));
  const lower = (rightmost[1][1] - rightmost[2][1]) * up < 0 ? rightmost[1] : rightmost[2];
  return { lines, label: [lower[0] + tick, lower[1]] };
}

const CONNECT: Record<string, SruUnit['connect']> = { HT: 'ht', HH: 'hh', EU: 'eu' };

interface Found { type: 'SRU' | 'SUP' | 'DAT'; atoms: number[]; label: string; connect: SruUnit['connect']; field: string }

const found = (type: Found['type']): Found => ({ type, atoms: [], label: type === 'SRU' ? 'n' : '', connect: 'eu', field: '' });
const isType = (type: string): type is Found['type'] => type === 'SRU' || type === 'SUP' || type === 'DAT';

/** A `KEY=value` of a V3000 line; a quoted value doubles the quotes inside it. */
const value = (entry: string, key: string): string | undefined => {
  const match = new RegExp(`\\b${key}=(?:"((?:[^"]|"")*)"|(\\S+))`).exec(entry);
  return match ? match[1]?.replace(/""/g, '"') ?? match[2] : undefined;
};

function v3000Sgroups(lines: string[]): Found[] {
  const all: Found[] = [];
  let inside = false;
  let pending = '';
  for (const line of lines) {
    const body = /^M {2}V30 (.*)$/.exec(line)?.[1];
    if (body === undefined) continue;
    if (body.trim() === 'BEGIN SGROUP') inside = true;
    else if (body.trim() === 'END SGROUP') break;
    else if (inside) {
      // A trailing hyphen continues the line.
      if (body.endsWith('-')) { pending += body.slice(0, -1); continue; }
      const entry = pending + body;
      pending = '';
      const type = /^\s*\d+\s+([A-Z]{3})\b/.exec(entry)?.[1] ?? '';
      if (!isType(type)) continue;
      const group = found(type);
      group.atoms = /\bATOMS=\(([^)]*)\)/.exec(entry)?.[1].trim().split(/\s+/).slice(1).map(Number) ?? [];
      group.label = value(entry, type === 'DAT' ? 'FIELDDATA' : 'LABEL') ?? group.label;
      group.field = value(entry, 'FIELDNAME') ?? '';
      group.connect = CONNECT[value(entry, 'CONNECT') ?? ''] ?? 'eu';
      all.push(group);
    }
  }
  return all;
}

function v2000Sgroups(lines: string[]): Found[] {
  const groups = new Map<number, Found>();
  const numbers = (line: string) => line.slice(6).trim().split(/\s+/);
  const at = (line: string) => groups.get(Number(line.slice(6, 10)));
  for (const line of lines) {
    const tag = line.slice(0, 6);
    if (tag === 'M  STY') {
      const [, ...pairs] = numbers(line);
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const type = pairs[i + 1];
        if (isType(type)) groups.set(Number(pairs[i]), found(type));
      }
    } else if (tag === 'M  SAL') {
      const [id, , ...atoms] = numbers(line);
      groups.get(Number(id))?.atoms.push(...atoms.map(Number));
    } else if (tag === 'M  SMT') {
      const group = at(line);
      if (group) group.label = line.slice(11).trim() || group.label;
    } else if (tag === 'M  SDT') {
      const group = at(line);
      if (group) group.field = line.slice(11, 41).trim();
    } else if (tag === 'M  SCD' || tag === 'M  SED') {
      // SCD lines hold the start of a long value and SED its end.
      const group = at(line);
      if (group) group.label += tag === 'M  SCD' ? line.slice(11, 80).padEnd(69) : line.slice(11).trimEnd();
    } else if (tag === 'M  SCN') {
      const [, ...pairs] = numbers(line);
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const group = groups.get(Number(pairs[i]));
        if (group) group.connect = CONNECT[pairs[i + 1]] ?? 'eu';
      }
    }
  }
  return [...groups.values()];
}

/** Adds the S-groups of a MOL or SDF record to the molecule read from it. */
export function withMolSru(text: string, molecule: MoleculeDto): MoleculeDto {
  const end = text.search(/^M {2}END/m);
  if (end < 0) return molecule;
  const lines = text.slice(0, end).split(/\r?\n/);
  const all = lines.some((line) => line.startsWith('M  V30 BEGIN CTAB')) ? v3000Sgroups(lines) : v2000Sgroups(lines);
  const sru: SruUnit[] = [];
  const sgroups: Sgroup[] = [];
  for (const group of all) {
    // S-groups name atoms by their place in the file, which the core keeps.
    const atoms = group.atoms.flatMap((place) => (molecule.atoms[place - 1] ? [molecule.atoms[place - 1].id] : []));
    if (!atoms.length) continue;
    const { type, label, connect, field } = group;
    if (type === 'SRU') sru.push({ id: `sru-${sru.length + 1}`, atoms, label, connect });
    else sgroups.push({ id: `sg-${sgroups.length + 1}`, type, atoms, label, ...(type === 'DAT' && { field }) });
  }
  return { ...molecule, ...(sru.length && { sru }), ...(sgroups.length && { sgroups }) };
}

const pad = (value: number | string, width = 4) => String(value).padStart(width);

const quoted = (text: string) => (/^[^\s"()=]+$/.test(text) ? text : `"${text.replace(/"/g, '""')}"`);

/** Writes the molecule's S-groups into a MOL or SDF record of it. */
export function addMolSru(text: string, molecule: MoleculeDto): string {
  if (!molecule.sru?.length && !molecule.sgroups?.length) return text;
  const place = new Map(molecule.atoms.map((atom, i) => [atom.id, i + 1]));
  const lines = text.split('\n');
  const v3000 = lines.some((line) => line.startsWith('M  V30 BEGIN CTAB'));
  const count = v3000 ? molecule.atoms.length : Number(lines[3]?.slice(0, 3));
  if (count !== molecule.atoms.length) return text;
  // The file's own coordinates and bond order place brackets and crossing bonds.
  const rows = v3000
    ? lines.slice(lines.indexOf('M  V30 BEGIN ATOM') + 1, lines.indexOf('M  V30 END ATOM')).map((line) => line.split(/\s+/).slice(4, 6))
    : lines.slice(4, 4 + count).map((line) => [line.slice(0, 10), line.slice(10, 20)]);
  const bondRows = v3000
    ? lines.slice(lines.indexOf('M  V30 BEGIN BOND') + 1, lines.indexOf('M  V30 END BOND')).map((line) => line.split(/\s+/).slice(4, 6))
    : lines.slice(4 + count, 4 + count + Number(lines[3].slice(3, 6))).map((line) => [line.slice(0, 3), line.slice(3, 6)]);
  const shape = {
    atoms: rows.map(([x, y], i) => ({ id: i + 1, x: Number(x), y: Number(y) })),
    bonds: bondRows.map(([from, to]) => ({ from: Number(from), to: Number(to) })),
  };
  const all = [
    ...(molecule.sru ?? []).map((unit) => ({ ...unit, type: 'SRU' as const, field: undefined })),
    ...(molecule.sgroups ?? []).map((group) => ({ ...group, connect: undefined })),
  ];
  const units = all.flatMap((unit) => {
    const atoms = unit.atoms.flatMap((id) => (place.has(id) ? [place.get(id)!] : []));
    if (!atoms.length) return [];
    const members = new Set(atoms);
    const crossing = shape.bonds.flatMap((bond, i) => (members.has(bond.from) !== members.has(bond.to) ? [i + 1] : []));
    // A data field is not bracketed.
    const brackets = unit.type === 'DAT' ? [] : sruBrackets(shape, { atoms }, 1)?.lines ?? [];
    return [{ ...unit, atoms, crossing: unit.type === 'DAT' ? [] : crossing, brackets }];
  });
  if (!units.length) return text;

  if (v3000) {
    const list = (name: string, values: number[]) => `${name}=(${values.length} ${values.join(' ')})`;
    const block = ['M  V30 BEGIN SGROUP', ...units.flatMap((unit, i) => {
      let entry = [
        `${i + 1} ${unit.type} ${i + 1}`, list('ATOMS', unit.atoms),
        ...(unit.crossing.length ? [list('XBONDS', unit.crossing)] : []),
        ...unit.brackets.map((line) => `BRKXYZ=(9 ${[line[1], line[2]].map(([x, y]) => `${x.toFixed(4)} ${y.toFixed(4)} 0`).join(' ')} 0 0 0)`),
        ...(unit.type === 'SRU' ? [`CONNECT=${unit.connect!.toUpperCase()}`, `LABEL=${quoted(unit.label)}`] : []),
        ...(unit.type === 'SUP' ? [`LABEL=${quoted(unit.label)}`] : []),
        ...(unit.type === 'DAT' ? [`FIELDNAME=${quoted(unit.field ?? '')}`, `FIELDDATA=${quoted(unit.label)}`] : []),
      ].join(' ');
      const wrapped: string[] = [];
      for (; entry.length > 72; entry = entry.slice(72)) wrapped.push(`M  V30 ${entry.slice(0, 72)}-`);
      return [...wrapped, `M  V30 ${entry}`];
    }), 'M  V30 END SGROUP'];
    const counts = lines.findIndex((line) => line.startsWith('M  V30 COUNTS'));
    lines[counts] = lines[counts].replace(/^(M {2}V30 COUNTS \d+ \d+) \d+/, `$1 ${units.length}`);
    lines.splice(lines.indexOf('M  V30 END BOND') + 1, 0, ...block);
    return lines.join('\n');
  }

  const block = units.flatMap((unit, i) => {
    const id = pad(i + 1);
    const chunks = (tag: string, values: number[], size: number) => Array.from({ length: Math.ceil(values.length / size) }, (_, at) => {
      const part = values.slice(at * size, (at + 1) * size);
      return `M  ${tag}${id}${pad(part.length, 3)}${part.map((value) => pad(value)).join('')}`;
    });
    // A long value goes on SCD lines, 69 characters each, and ends on SED.
    const data = unit.type === 'DAT' ? unit.label.match(/.{1,69}/gs) ?? [''] : [];
    return [
      `M  STY  1${id} ${unit.type}`,
      ...(unit.type === 'SRU' ? [`M  SCN  1${id} ${unit.connect!.toUpperCase().padEnd(3)}`] : []),
      ...chunks('SAL', unit.atoms, 15),
      ...chunks('SBL', unit.crossing, 15),
      ...(unit.type === 'DAT' ? [
        `M  SDT${id} ${unit.field ?? ''}`,
        ...data.map((part, at) => `M  ${at + 1 < data.length ? 'SCD' : 'SED'}${id} ${part}`),
      ] : [`M  SMT${id} ${unit.label}`]),
      ...unit.brackets.map((line) => `M  SDI${id}  4${[...line[1], ...line[2]].map((value) => pad(value.toFixed(4), 10)).join('')}`),
    ];
  });
  lines.splice(lines.findIndex((line) => line.startsWith('M  END')), 0, ...block);
  return lines.join('\n');
}
