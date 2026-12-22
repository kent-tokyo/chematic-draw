import type { Molecule } from '../../../../packages/chematic-contract/src/index';

/**
 * Bonds whose wedge code is not a wedge. The core marks the double-bond
 * geometry of SMILES input on the single bonds next to it with the same codes,
 * so (E)-2-butene would be drawn with two wedges. A real wedge starts at a
 * stereocentre: at least three neighbours and, for carbon and nitrogen, no
 * double bond. Away from double bonds a wedge is always shown, as drawn.
 */
export function directionMarks(molecule: Pick<Molecule, 'atoms' | 'bonds'>): Set<number> {
  const elements = new Map(molecule.atoms.map((atom) => [atom.id, atom.element]));
  const carbonOrNitrogen = (id: number) => elements.get(id) === 'C' || elements.get(id) === 'N';
  const degree = new Map<number, number>();
  const doubled = new Set<number>();
  // Ends of the double bonds that can have E/Z geometry (not C=O or S=O).
  const geometric = new Set<number>();
  for (const bond of molecule.bonds) {
    for (const id of [bond.from, bond.to]) {
      degree.set(id, (degree.get(id) ?? 0) + 1);
      if (bond.order === 2) doubled.add(id);
      if (bond.order === 2 && carbonOrNitrogen(bond.from) && carbonOrNitrogen(bond.to)) geometric.add(id);
    }
  }
  const isStereocentre = (id: number) => (degree.get(id) ?? 0) >= 3
    && !(doubled.has(id) && carbonOrNitrogen(id));
  return new Set(molecule.bonds
    .filter((bond) => bond.order === 1 && bond.stereo !== 0 && (geometric.has(bond.from) || geometric.has(bond.to)) && !isStereocentre(bond.from))
    .map((bond) => bond.id));
}

/** Whether another path of at most six bonds joins the ends of a bond. */
function inSmallRing(bonds: Molecule['bonds'], closing: Molecule['bonds'][number]): boolean {
  let reached = new Set([closing.from]);
  for (let step = 0; step < 6 && !reached.has(closing.to); step += 1) {
    const next = new Set(reached);
    for (const bond of bonds) {
      if (bond.id === closing.id) continue;
      if (reached.has(bond.from)) next.add(bond.to);
      if (reached.has(bond.to)) next.add(bond.from);
    }
    reached = next;
  }
  return reached.has(closing.to);
}

/**
 * The direction marks that opening the file again derives from the coordinates:
 * those of a double bond that has one on both sides. A file can leave them out.
 * A mark on one side only, or in a ring of fewer than eight atoms (where no
 * geometry is derived), is a wedge someone drew, and stays.
 */
export function derivableMarks(molecule: Pick<Molecule, 'atoms' | 'bonds'>): Set<number> {
  const marks = directionMarks(molecule);
  const marked = (atom: number, axis: number) => molecule.bonds.filter(
    (bond) => bond.id !== axis && marks.has(bond.id) && (bond.from === atom || bond.to === atom),
  );
  return new Set(molecule.bonds
    .filter((bond) => bond.order === 2 && !inSmallRing(molecule.bonds, bond)
      && marked(bond.from, bond.id).length > 0 && marked(bond.to, bond.id).length > 0)
    .flatMap((bond) => [...marked(bond.from, bond.id), ...marked(bond.to, bond.id)])
    .map((bond) => bond.id));
}
