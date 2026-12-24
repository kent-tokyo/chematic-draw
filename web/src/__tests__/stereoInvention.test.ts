/**
 * @jest-environment node
 *
 * The editor must not state stereo that its input did not. Checked against
 * RDKit on 4,000 drug-like molecules: up to v2.17.0, 58 of the 317 with an
 * undefined centre opened with one configuration filled in, and InChI gave a
 * geometry to double bonds left open.
 */
let wasm: any;

beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../renderer/wasm/pkg-node/chem_wasm');
});

const canonical = (smiles: string): string => wasm.to_canonical_smiles(wasm.parse_any(smiles));
const marks = (smiles: string): number => (smiles.match(/@+/g) ?? []).length;

it.each([
  // One stated and one open centre, joined by the bond that carries the wedge.
  ['Oc1cccc2C3CCN(CC=C)[C@H]3CCc12', 1],
  ['CC(=O)OC[C@@]1(O)C[C@@]23CCC4[C@H]5CCO[C@H]5CC[C@@]4(C)C2CCC1C3', 5],
])('keeps the open centres of %s open', (smiles, stated) => {
  expect(marks(canonical(smiles))).toBe(stated);
});

it('gives no geometry to a double bond that SMILES left open', () => {
  expect(wasm.mol_to_inchi(wasm.parse_any('CC=CC'))).toBe('InChI=1S/C4H8/c1-3-4-2/h3-4H,1-2H3');
  // One stated, one open: only the stated one gets a parity.
  expect(wasm.mol_to_inchi(wasm.parse_any('C/C=C/C=CC'))).toMatch(/\/b5-3\+,6-4\?$/);
});

it('keeps a double bond beside a stereocentre through a MOL file', () => {
  // The wedge of the ring carbon must not take the only bond that shows E/Z.
  const smiles = 'OC(=O)[C@H]1C[C@H](CCN1)/C=C/CP(=O)(O)O';
  const molecule = wasm.parse_any(smiles);
  const reread = wasm.parse_any(wasm.to_mol_v2000(molecule));
  expect(wasm.mol_to_inchi(reread)).toBe(wasm.mol_to_inchi(molecule));
  expect(wasm.to_canonical_smiles(reread)).toMatch(/[\\/]/);
});

const atom = (id: number, x: number, y: number) => ({ id, element: 'C', x, y, charge: 0, atom_map: 0 });

it('reads E/Z from a drawn double bond in SMILES and in its label', () => {
  const trans = {
    atoms: [atom(0, 0, 0), atom(1, 40, 20), atom(2, 80, 0), atom(3, 120, 20)],
    bonds: [
      { id: 4, from: 0, to: 1, order: 1, stereo: 0 },
      { id: 5, from: 1, to: 2, order: 2, stereo: 0 },
      { id: 6, from: 2, to: 3, order: 1, stereo: 0 },
    ],
  };
  expect(wasm.to_canonical_smiles(trans)).toMatch(/[\\/]/);
  expect(wasm.assign_cip(trans)).toEqual([{ atom_id: 1, code: 'E' }]);
});

it('states the charge in a formula and weighs isotopes', () => {
  expect(wasm.get_properties(wasm.parse_any('CC(=O)[O-]')).formula).toBe('C2H3O2-');
  expect(wasm.get_properties(wasm.parse_any('[O-][99Tc](=O)(=O)=O')).molecular_weight).toBeCloseTo(162.9, 1);
});
