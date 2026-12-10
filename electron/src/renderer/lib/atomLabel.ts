import type { AtomDto } from '../store/types';

/** Radius of an unlabelled atom's hit/highlight disc, in world units. */
export const ATOM_RADIUS = 8;

/** Base label font size in world units (scaled by zoom like bonds). */
export const ATOM_LABEL_FONT_SIZE = 12;

/** Label text actually drawn for an atom ("" for a suppressed skeletal carbon). */
export function atomLabelText(atom: Pick<AtomDto, 'element' | 'display_label'>): string {
  return atom.display_label === undefined || atom.display_label === null
    ? atom.element
    : atom.display_label;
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
