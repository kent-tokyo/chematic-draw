import type { Molecule } from '../../../../packages/chematic-contract/src/index';

/**
 * Bonds whose wedge code is not a wedge. The core marks the double-bond
 * geometry of SMILES input on the single bonds next to it with the same codes,
 * so (E)-2-butene would be drawn with two wedges. A real wedge starts at a
 * stereocentre: at least three neighbours and, for carbon and nitrogen, no
 * double bond. Away from double bonds a wedge is always shown, as drawn.
 */
export function directionMarks(molecule: Pick<Molecule, 'atoms' | 'bonds'>): Set<number> {
  const degree = new Map<number, number>();
  const doubled = new Set<number>();
  for (const bond of molecule.bonds) {
    for (const id of [bond.from, bond.to]) {
      degree.set(id, (degree.get(id) ?? 0) + 1);
      if (bond.order === 2) doubled.add(id);
    }
  }
  const elements = new Map(molecule.atoms.map((atom) => [atom.id, atom.element]));
  const isStereocentre = (id: number) => (degree.get(id) ?? 0) >= 3
    && !(doubled.has(id) && (elements.get(id) === 'C' || elements.get(id) === 'N'));
  return new Set(molecule.bonds
    .filter((bond) => bond.order === 1 && bond.stereo !== 0 && (doubled.has(bond.from) || doubled.has(bond.to)) && !isStereocentre(bond.from))
    .map((bond) => bond.id));
}
