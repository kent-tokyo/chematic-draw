/** Cyclohexane as it is drawn to show its shape: chair and boat. */
import type { MoleculeDto } from '../store/types';

// Atoms of a ring of side 40 seen slightly from above, going round.
const CHAIR: Array<[number, number]> = [[38, -12], [19, 1], [-19, -24], [-38, 12], [-19, -1], [19, 24]];
const BOAT: Array<[number, number]> = [[38, -26], [19, -15], [-19, -15], [-38, -26], [-19, 15], [19, 15]];

const ring = (points: Array<[number, number]>): MoleculeDto => ({
  atoms: points.map(([x, y], i) => ({ id: i + 1, element: 'C', x, y, charge: 0, atom_map: 0 })),
  bonds: points.map((_, i) => ({ id: i + 1, from: i + 1, to: ((i + 1) % points.length) + 1, order: 1, stereo: 0 })),
});

export const CHAIR_RING = ring(CHAIR);
export const BOAT_RING = ring(BOAT);
