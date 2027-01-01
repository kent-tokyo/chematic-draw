/** Captions beside a structure: atom numbers, R/S, E/Z and query bonds. */
import type { QueryBondKind } from '../../../../packages/chematic-contract/src/index';
import type { MoleculeDto } from '../store/types';
import { bondLengthOf } from './drawing';

export interface AtomNote { x: number; y: number; text: string; }
export interface CipLabel { atom_id: number; code: string; }

/** As ChemDraw writes them beside the bond. */
const QUERY_TEXT: Record<QueryBondKind, string> = {
  any: 'Any', 'single-or-double': 'S/D', 'single-or-aromatic': 'S/A', 'double-or-aromatic': 'D/A',
};

/**
 * Where each caption goes, in molecule coordinates: an atom's on its open side,
 * an E/Z one beside the middle of its double bond.
 */
export function atomNotes(molecule: MoleculeDto, numbers: boolean, labels: CipLabel[]): AtomNote[] {
  const queries = molecule.bonds.filter((bond) => bond.query);
  if (!numbers && labels.length === 0 && queries.length === 0) return [];
  const reach = bondLengthOf(molecule) * 0.38;
  const byId = new Map(molecule.atoms.map((atom) => [atom.id, atom]));
  const neighbours = new Map<number, number[]>();
  for (const bond of molecule.bonds) {
    (neighbours.get(bond.from) ?? neighbours.set(bond.from, []).get(bond.from)!).push(bond.to);
    (neighbours.get(bond.to) ?? neighbours.set(bond.to, []).get(bond.to)!).push(bond.from);
  }
  // Unit vector away from the atom's neighbours; up and right when they balance.
  const openSide = (id: number): [number, number] => {
    const atom = byId.get(id)!;
    let [x, y] = [0, 0];
    for (const other of neighbours.get(id) ?? []) {
      const { x: ox, y: oy } = byId.get(other)!;
      const length = Math.hypot(atom.x - ox, atom.y - oy) || 1;
      x += (atom.x - ox) / length;
      y += (atom.y - oy) / length;
    }
    const length = Math.hypot(x, y);
    return length > 0.1 ? [x / length, y / length] : [Math.SQRT1_2, -Math.SQRT1_2];
  };

  const notes: AtomNote[] = [];
  const beside = (id: number, text: string, turn: number) => {
    const atom = byId.get(id)!;
    const [x, y] = openSide(id);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    notes.push({ x: atom.x + reach * (x * c - y * s), y: atom.y + reach * (x * s + y * c), text });
  };
  const besideBond = ({ from, to }: MoleculeDto['bonds'][number], text: string) => {
    const [a, b] = [byId.get(from)!, byId.get(to)!];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    notes.push({ x: (a.x + b.x) / 2 - ((b.y - a.y) / length) * reach, y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * reach, text });
  };
  for (const { atom_id: id, code } of labels) {
    if (!byId.has(id)) continue;
    const double = code === 'E' || code === 'Z'
      ? molecule.bonds.find((bond) => bond.order === 2 && (bond.from === id || bond.to === id))
      : undefined;
    if (!double) {
      beside(id, `(${code})`, 0);
      continue;
    }
    besideBond(double, `(${code})`);
  }
  for (const bond of queries) besideBond(bond, QUERY_TEXT[bond.query!]);
  // A number steps aside when the same atom already carries a label.
  const labelled = new Set(labels.map((label) => label.atom_id));
  if (numbers) molecule.atoms.forEach((atom, index) => beside(atom.id, String(index + 1), labelled.has(atom.id) ? Math.PI / 2 : 0));
  return notes;
}
