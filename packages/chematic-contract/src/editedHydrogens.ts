import type { Molecule, MoleculeAtom } from './index';

/** Elements whose hydrogens the engine infers from the drawn bonds. */
export const IMPLICIT_HYDROGEN_ELEMENTS: ReadonlySet<string> = new Set(['B', 'C', 'N', 'O', 'F', 'P', 'S', 'Cl', 'Br', 'I']);

function bondOrderSums(molecule: Molecule): Map<number, number> {
  const plain = new Map<number, number>();
  const aromatic = new Map<number, number>();
  for (const bond of molecule.bonds) {
    const counts = bond.order === 4 ? aromatic : plain;
    const amount = bond.order === 4 ? 1 : bond.order;
    for (const id of [bond.from, bond.to]) counts.set(id, (counts.get(id) ?? 0) + amount);
  }
  // Aromatic bonds count 1.5 each, rounded up, as the engine does.
  for (const [id, count] of aromatic) plain.set(id, (plain.get(id) ?? 0) + Math.ceil(count * 1.5));
  return plain;
}

function adjustAtom(before: MoleculeAtom, after: MoleculeAtom, addedOrder: number): MoleculeAtom {
  const { hydrogen_count: hydrogens, radical, ...rest } = after;
  if (hydrogens === undefined || hydrogens === null) return after;
  const sameKind = before.element === after.element && before.charge === after.charge;
  if (sameKind && addedOrder === 0) return after;
  // New bonds pair up radical electrons first; a removed bond is replaced by
  // hydrogen, so a radical that is left stays a radical.
  const unpaired = sameKind ? Math.max(0, (radical ?? 0) - Math.max(0, addedOrder)) : 0;
  if (unpaired > 0) return { ...rest, hydrogen_count: hydrogens + Math.max(0, -addedOrder), radical: unpaired };
  return IMPLICIT_HYDROGEN_ELEMENTS.has(after.element) ? rest : { ...rest, hydrogen_count: hydrogens };
}

/**
 * A stored label ("OH", or "" for a skeletal carbon) describes the atom as it
 * was. Drop it when the atom's bonds, element or charge change, so the canvas
 * derives it again. Nicknames of generic atoms stay.
 */
function dropStaleLabel(before: MoleculeAtom, after: MoleculeAtom, addedOrder: number): MoleculeAtom {
  if (after.wildcard || after.display_label === undefined) return after;
  if (before.element === after.element && before.charge === after.charge && addedOrder === 0) return after;
  const rest: MoleculeAtom = { ...after };
  delete rest.display_label;
  return rest;
}

/**
 * Atoms of an opened file carry the hydrogen count they had in the file.
 * After an edit changes an atom's bonds, element or charge that count is out
 * of date: deleting the oxygen of ethanol would leave an ethyl radical. Drop
 * it so the engine infers the hydrogens again, and keep intended radicals.
 */
export function adjustEditedHydrogens(before: Molecule, after: Molecule): Molecule {
  const previous = new Map(before.atoms.map((atom) => [atom.id, atom]));
  const sumsBefore = bondOrderSums(before);
  const sumsAfter = bondOrderSums(after);
  let changed = false;
  const atoms = after.atoms.map((atom) => {
    const old = previous.get(atom.id);
    if (!old) return atom;
    const added = (sumsAfter.get(atom.id) ?? 0) - (sumsBefore.get(atom.id) ?? 0);
    const next = dropStaleLabel(old, adjustAtom(old, atom, added), added);
    if (next !== atom) changed = true;
    return next;
  });
  return changed ? { ...after, atoms } : after;
}
