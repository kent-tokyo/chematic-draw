/**
 * @jest-environment node
 *
 * KET exchange. SAMPLE has the layout Indigo 1.49 writes.
 */
import { isKet, ketSimplifiesContent, parseKet, writeKet } from '../renderer/lib/ket';
import { exportLosses } from '../renderer/lib/exportLoss';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');

const SAMPLE = JSON.stringify({
  root: { nodes: [{ $ref: 'mol0' }] },
  mol0: {
    type: 'molecule',
    atoms: [
      { label: 'C', location: [-1.4, 1.02, 0], mapping: 5, isotope: 13 },
      { label: 'O', location: [-1.0, 0.1, 0], charge: -1 },
      { label: 'N', location: [1.58, 0.34, 0], implicitHCount: 1 },
      { label: 'D', location: [0, 0, 0] },
      { label: 'Si', location: [1, 0, 0] },
    ],
    bonds: [{ type: 1, atoms: [0, 1], stereo: 6 }],
  },
});

it('reads atoms, isotopes, charges, maps and stereo', () => {
  expect(isKet(SAMPLE)).toBe(true);
  expect(isKet('{"molecule":{}}')).toBe(false);
  const { atoms, bonds } = parseKet(SAMPLE);
  expect(atoms[0]).toMatchObject({ element: 'C', isotope: 13, atom_map: 5, x: -56, y: -40.8 });
  expect(atoms[1]).toMatchObject({ element: 'O', charge: -1 });
  expect(atoms[2]).toMatchObject({ element: 'N', hydrogen_count: 1 });
  expect(atoms[3]).toMatchObject({ element: 'H', isotope: 2 });
  expect(atoms[4]).toMatchObject({ element: 'Si', hydrogen_count: 4 });
  expect(bonds[0]).toMatchObject({ from: 0, to: 1, stereo: 2 });
});

it.each([
  'CCO', 'c1cc[nH]c1', 'CC(=O)[O-]', '[13CH4]', '[CH3]', 'N[C@@H](C)C(=O)O', 'N[C@H](C)C(=O)O', 'C/C=C/C', 'C/C=C\\C',
  'CC(C)Cc1ccc(cc1)[C@H](C)C(=O)O', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C', 'CS(=O)(=O)c1ccc2[nH]ccc2c1', '[SiH4]', '[Na+].[Cl-]',
])('keeps the InChI of %s', (smiles) => {
  const molecule = wasm.parse_any(smiles);
  expect(wasm.mol_to_inchi(parseKet(writeKet(molecule)))).toBe(wasm.mol_to_inchi(molecule));
});

it('gives a radical without a stated hydrogen count the right hydrogens', () => {
  const methyl = '{"root":{"nodes":[{"$ref":"mol0"}]},"mol0":{"type":"molecule","atoms":[{"label":"C","location":[0,0,0],"radical":2}],"bonds":[]}}';
  expect(parseKet(methyl).atoms[0]).toMatchObject({ radical: 1, hydrogen_count: 3 });
  expect(wasm.mol_to_inchi(parseKet(methyl))).toBe('InChI=1S/CH3/h1H3');
});

it('does not write double-bond direction marks as wedges', () => {
  const ket = JSON.parse(writeKet(wasm.parse_any('C/C=C/C')));
  expect(ket.mol0.bonds.filter((bond: { stereo?: number }) => bond.stereo)).toEqual([]);
});

it('keeps arrows and text, and reports brackets and dropped content', () => {
  const molecule = {
    ...wasm.parse_any('CCO'),
    drawing: {
      texts: [{ id: 't', x: 40, y: -80, text: 'heat\nδ' }],
      arrows: [{ id: 'a', x1: 0, y1: 40, x2: 120, y2: 40, kind: 'equilibrium' as const }],
      brackets: [],
    },
  };
  const read = parseKet(writeKet(molecule));
  expect(read.drawing?.texts[0]).toMatchObject({ x: 40, y: -80, text: 'heat\nδ' });
  expect(read.drawing?.arrows[0]).toMatchObject({ x1: 0, y1: 40, x2: 120, y2: 40, kind: 'equilibrium' });
  expect(exportLosses(molecule, 'ket')).toEqual([]);
  const bracketed = { ...molecule, drawing: { ...molecule.drawing, brackets: [{ id: 'b', x1: 0, y1: 0, x2: 1, y2: 1 }] } };
  expect(exportLosses(bracketed, 'ket').map((loss) => loss.code)).toEqual(['drawing']);
  expect(ketSimplifiesContent(SAMPLE)).toBe(false);
});

it('rejects content it would otherwise misread', () => {
  const bad = (atom: object, type = 1) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [atom, atom], bonds: [{ type, atoms: [0, 1] }] } });
  expect(() => parseKet(bad({ label: 'Zz' }))).toThrow(/not supported/);
  expect(() => parseKet(bad({ label: 'C' }, 11))).toThrow(/bond type/);
  expect(() => parseKet('{"root":{"nodes":[{"$ref":"rg0"}]},"rg0":{"type":"rgroup"}}')).toThrow(/not supported/);
});

it('keeps separate molecules, stereo labels, S-groups, query bonds and other nodes', () => {
  const atom = (x: number, extra = {}) => ({ label: 'C', location: [x, 0, 0], ...extra });
  const file = {
    root: { nodes: [{ $ref: 'mol0' }, { $ref: 'mol1' }, { type: 'plus', location: [1.5, 0, 0], prop: {} }] },
    mol0: {
      type: 'molecule', stereoFlagPosition: { x: 1, y: 2, z: 0 },
      atoms: [atom(0, { stereoLabel: 'or1' }), atom(1)], bonds: [{ type: 5, atoms: [0, 1], topology: 1 }],
      sgroups: [{ type: 'SRU', atoms: [0, 1], connectivity: 'HT', subscript: 'n' }],
    },
    mol1: { type: 'molecule', atoms: [atom(3), atom(4)], bonds: [{ type: 1, atoms: [0, 1], stereo: 4 }] },
  };
  const molecule = parseKet(JSON.stringify(file));
  expect(JSON.parse(writeKet(molecule))).toEqual(file);
  expect(ketSimplifiesContent(JSON.stringify(file))).toBe(true);
  // Deleting an atom drops the S-group that described it.
  const cut = { ...molecule, atoms: molecule.atoms.slice(1), bonds: molecule.bonds.slice(1) };
  expect(JSON.parse(writeKet(cut)).mol0.sgroups).toBeUndefined();
});
