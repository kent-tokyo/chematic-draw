import type { AtomDto, MoleculeDto } from '../store/types';

/** Radius of an unlabelled atom's hit/highlight disc, in world units. */
export const ATOM_RADIUS = 8;

/** Base label font size in world units (scaled by zoom like bonds). */
export const ATOM_LABEL_FONT_SIZE = 12;

const VALENCES: Readonly<Record<string, number>> = { B: 3, C: 4, N: 3, O: 2, P: 3, S: 2, Se: 2, F: 1, Cl: 1, Br: 1, I: 1 };

/**
 * Label of an atom that carries none, as chemists write it: a bonded carbon is
 * a bare corner, other elements show their hydrogens.
 */
export function derivedLabel(
  atom: Pick<AtomDto, 'element' | 'charge' | 'isotope' | 'radical' | 'wildcard' | 'hydrogen_count'>,
  bondOrderSum: number,
): string {
  if (atom.wildcard) return atom.element;
  if (atom.element === 'C' && bondOrderSum > 0 && !atom.charge && atom.isotope === undefined && !atom.radical) return '';
  const valence = VALENCES[atom.element];
  if (valence === undefined) return atom.element;
  const charge = atom.charge ?? 0;
  const adjusted = atom.element === 'C' ? valence - Math.abs(charge) : atom.element === 'B' ? valence - charge : valence + charge;
  const hydrogens = atom.hydrogen_count ?? Math.max(0, adjusted - Math.ceil(bondOrderSum) - (atom.radical ?? 0));
  return hydrogens === 0 ? atom.element : `${atom.element}H${hydrogens > 1 ? hydrogens : ''}`;
}

/** Label text actually drawn for an atom ("" for a suppressed skeletal carbon). */
export function atomLabelText(atom: Pick<AtomDto, 'element' | 'display_label'>): string {
  return atom.display_label === undefined || atom.display_label === null
    ? atom.element
    : atom.display_label;
}

const derivedCache = new WeakMap<MoleculeDto, MoleculeDto['atoms']>();

/** Fill in the labels of atoms that have none, for drawing. */
export function withDerivedLabels(molecule: MoleculeDto): MoleculeDto['atoms'] {
  let atoms = derivedCache.get(molecule);
  if (!atoms) {
    atoms = fillLabels(molecule);
    derivedCache.set(molecule, atoms);
  }
  return atoms;
}

function fillLabels(molecule: MoleculeDto): MoleculeDto['atoms'] {
  if (molecule.atoms.every((atom) => atom.display_label !== undefined && atom.display_label !== null)) return molecule.atoms;
  const sums = new Map<number, number>();
  for (const bond of molecule.bonds) {
    const order = bond.order === 4 ? 1.5 : bond.order;
    sums.set(bond.from, (sums.get(bond.from) ?? 0) + order);
    sums.set(bond.to, (sums.get(bond.to) ?? 0) + order);
  }
  return molecule.atoms.map((atom) => atom.display_label !== undefined && atom.display_label !== null
    ? atom
    : { ...atom, display_label: derivedLabel(atom, sums.get(atom.id) ?? 0) });
}

/**
 * Approximate half extents of an atom's drawn label in world units. Fit uses
 * them so a label at the edge of the structure is not cut off by the canvas.
 */
export function atomLabelHalfExtents(atom: Pick<AtomDto, 'element' | 'display_label' | 'charge'>): { x: number; y: number } {
  const label = atomLabelText(atom);
  if (label === '') return { x: ATOM_RADIUS, y: ATOM_RADIUS };
  // Bold Arial averages ~0.68 em per glyph for element symbols and digits.
  const charged = atom.charge !== 0;
  return {
    x: (label.length * ATOM_LABEL_FONT_SIZE * 0.68) / 2 + 3 + (charged ? 14 : 0),
    y: ATOM_LABEL_FONT_SIZE * 0.6 + 3 + (charged ? 8 : 0),
  };
}
