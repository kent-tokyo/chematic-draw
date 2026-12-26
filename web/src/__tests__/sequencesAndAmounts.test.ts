/** @jest-environment node */
import { amounts, referenceAmount } from '../renderer/lib/stoichiometry';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');

it('draws a sequence given as FASTA or HELM', () => {
  const smiles = (text: string) => wasm.to_canonical_smiles(wasm.parse_any(text));
  expect(smiles('PEPTIDE1{A.G}$$$$')).toBe(smiles('C[C@H](N)C(=O)NCC(=O)O'));
  expect(smiles('>insulin fragment\nGIVE\n')).toBe(smiles('PEPTIDE1{G.I.V.E}$$$$'));
});

it('numbers the atoms of a reaction', () => {
  const sides = wasm.map_reaction([wasm.parse_any('CC(=O)O'), wasm.parse_any('OCC')], [wasm.parse_any('CC(=O)OCC')]);
  const numbers = (molecules: Array<{ atoms: Array<{ atom_map: number }> }>) => molecules.flatMap((m) => m.atoms.map((a) => a.atom_map).filter(Boolean)).sort((a, b) => a - b);
  expect(numbers(sides.products)).toHaveLength(6);
  expect(numbers(sides.reactants)).toEqual(numbers(sides.products));
});

it('takes purity and concentration into the amounts', () => {
  const row = { equivalents: '2', density: '', actualMass: '' };
  expect(referenceAmount('200', 'mg', 100, '50')).toBeCloseTo(1);
  expect(amounts(1, 100, { ...row, purity: '80' }).mass).toBeCloseTo(250);
  expect(amounts(1, 100, { ...row, concentration: '0.5' }).volume).toBeCloseTo(4000);
  expect(amounts(1, 100, { ...row, equivalents: '1', actualMass: '100', purity: '90' }, true)).toMatchObject({ mass: 100, yield: 90 });
  expect(amounts(1, 100, { ...row, purity: '120' }).mass).toBeNull();
});
