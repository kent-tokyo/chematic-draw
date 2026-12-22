/** @jest-environment node */
import { directionMarks } from '../renderer/lib/wedges';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
const hidden = (smiles: string) => directionMarks(wasm.parse_any(smiles)).size;
const coded = (smiles: string) => wasm.parse_any(smiles).bonds.filter((bond: { stereo: number }) => bond.stereo !== 0).length;

it.each(['C/C=C/C', 'C/C=C\\C', 'C/C=C/C(=O)O', 'C/C(C)=C/C'])('treats every code of %s as a direction mark', (smiles) => {
  expect(coded(smiles)).toBeGreaterThan(0);
  expect(hidden(smiles)).toBe(coded(smiles));
});

it.each(['N[C@@H](C)C(=O)O', 'C[C@H](O)C=C', 'C[S@](=O)c1ccccc1'])('keeps the wedge of %s', (smiles) => {
  expect(coded(smiles)).toBeGreaterThan(0);
  expect(hidden(smiles)).toBe(0);
});

it('keeps a wedge drawn away from any double bond', () => {
  const atoms = [0, 1].map((id) => ({ id, element: 'C', x: id * 40, y: 0, charge: 0, atom_map: 0 }));
  expect(directionMarks({ atoms, bonds: [{ id: 2, from: 0, to: 1, order: 1, stereo: 1 }] }).size).toBe(0);
});
