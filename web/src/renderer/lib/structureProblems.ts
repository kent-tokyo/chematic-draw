/**
 * Mistakes marked on the canvas while drawing: a valence the element does not
 * have, atoms drawn on top of each other, and wedges that state nothing.
 */
import type { MoleculeDto } from '../store/types';
import { bondLengthOf } from './drawing';

export interface StructureProblem { kind: 'valence' | 'overlap' | 'wedge'; atomId: number; }

/** Atoms closer than this share of a bond length are read as one spot. */
const OVERLAP = 0.25;

/** The structure to give the checker: a wedge on a double bond would be read as a single bond. */
export function forValidation(molecule: MoleculeDto): MoleculeDto {
  return { ...molecule, bonds: molecule.bonds.map((bond) => (bond.order !== 1 && bond.stereo !== 0 ? { ...bond, stereo: 0 } : bond)) };
}

/** Valence errors of the checker (`atom <index> has valence …`), by atom id. */
export function valenceProblems(molecule: MoleculeDto, errors: readonly string[]): StructureProblem[] {
  // A dative bond takes no valence from its donor, which the checker counts.
  const donors = new Set(molecule.bonds.filter((bond) => bond.style === 'dative').map((bond) => bond.from));
  return errors.flatMap((error) => {
    const index = /^atom (\d+) has valence/.exec(error)?.[1];
    const atom = index === undefined ? undefined : molecule.atoms[Number(index)];
    return atom && !donors.has(atom.id) ? [{ kind: 'valence' as const, atomId: atom.id }] : [];
  });
}

export function drawingProblems(molecule: MoleculeDto): StructureProblem[] {
  const problems: StructureProblem[] = [];
  const limit = bondLengthOf(molecule) * OVERLAP;
  // Atoms are looked up by grid cell, so a large drawing stays fast.
  const cells = new Map<string, Array<{ x: number; y: number }>>();
  for (const atom of molecule.atoms) {
    const column = Math.floor(atom.x / limit);
    const row = Math.floor(atom.y / limit);
    let overlaps = false;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        overlaps ||= (cells.get(`${column + dx},${row + dy}`) ?? []).some((other) => Math.hypot(other.x - atom.x, other.y - atom.y) < limit);
      }
    }
    if (overlaps) problems.push({ kind: 'overlap', atomId: atom.id });
    const key = `${column},${row}`;
    cells.set(key, [...(cells.get(key) ?? []), atom]);
  }

  const neighbours = new Map<number, number>();
  const orders = new Map<number, number[]>();
  for (const bond of molecule.bonds) {
    if (bond.style === 'dative') continue;
    for (const end of [bond.from, bond.to]) {
      neighbours.set(end, (neighbours.get(end) ?? 0) + 1);
      orders.set(end, [...(orders.get(end) ?? []), bond.order]);
    }
  }
  // The checker allows nitrogen five bonds (nitro drawn N(=O)=O), so four
  // single bonds on an uncharged nitrogen are caught here.
  for (const atom of molecule.atoms) {
    const bonds = orders.get(atom.id) ?? [];
    if (atom.element === 'N' && atom.charge === 0 && bonds.length === 4 && bonds.every((order) => order === 1)) {
      problems.push({ kind: 'valence', atomId: atom.id });
    }
  }
  for (const bond of molecule.bonds) {
    // A wedge states a configuration at its narrow end: a single bond from an
    // atom with three or more neighbours.
    if (bond.stereo !== 0 && (bond.order !== 1 || (neighbours.get(bond.from) ?? 0) < 3)) {
      problems.push({ kind: 'wedge', atomId: bond.from });
    }
  }
  return problems;
}
