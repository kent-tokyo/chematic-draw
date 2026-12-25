/**
 * @jest-environment node
 *
 * Accuracy ratchet: opening a structure, saving it and reading it back keeps
 * the molecule RDKit sees. Lower a limit when a fix brings the number down.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseKet, writeKet } from '../renderer/lib/ket';
import type { MoleculeDto } from '../renderer/store/types';

const MOLECULES = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/nci-accuracy/molecules.json'), 'utf8'),
) as [smiles: string, inchi: string, formula: string][];

let wasm: any;

beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../renderer/wasm/pkg-node/chem_wasm');
});

const PATHS: Record<string, (molecule: MoleculeDto) => MoleculeDto> = {
  opened: (molecule) => molecule,
  mol: (molecule) => wasm.parse_any(wasm.to_mol_v2000(molecule)),
  smiles: (molecule) => wasm.parse_any(wasm.to_canonical_smiles(molecule)),
  ket: (molecule) => parseKet(writeKet(molecule)) as MoleculeDto,
};

/** Molecules that may differ from RDKit today. */
const LIMITS: Record<string, number> = { opened: 0, mol: 0, smiles: 0, ket: 0, formula: 0 };

it('keeps the molecule RDKit sees', () => {
  const wrong: Record<string, string[]> = Object.fromEntries(Object.keys(LIMITS).map((key) => [key, []]));
  for (const [smiles, inchi, formula] of MOLECULES) {
    const opened = wasm.parse_any(smiles) as MoleculeDto;
    for (const [name, path] of Object.entries(PATHS)) {
      if (wasm.mol_to_inchi(path(opened)) !== inchi) wrong[name].push(smiles);
    }
    if (wasm.get_properties(opened).formula !== formula) wrong.formula.push(smiles);
  }
  for (const [name, limit] of Object.entries(LIMITS)) {
    expect({ name, wrong: wrong[name].slice(0, 5), count: Math.max(wrong[name].length, limit) })
      .toEqual({ name, wrong: wrong[name].slice(0, limit ? 5 : 0), count: limit });
  }
});

/** Structure to name and back: the name never says a different molecule. */
it('generates names that read back as the structure', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const names = require('../renderer/wasm/names-node');
  const wrong: string[] = [];
  let checked = 0;
  for (const [smiles, inchi] of MOLECULES) {
    const name = names.smiles_to_name(wasm.to_canonical_smiles(wasm.parse_any(smiles)));
    const read = name && names.english_name_to_smiles(name);
    if (!read) continue;
    checked += 1;
    const back = wasm.mol_to_inchi(wasm.parse_any(read)) as string;
    // A name with descriptors must give the same stereo; one without, the same skeleton.
    const stated = /^\([0-9RSEZrs,]+\)-/.test(name);
    const layers = (value: string) => (stated ? value : value.split(/\/[btms]/)[0]);
    if (layers(back) !== layers(inchi)) wrong.push(`${smiles} -> ${name}`);
  }
  expect(wrong).toEqual([]);
  expect(checked).toBeGreaterThanOrEqual(1);
});

/** A fused cage where wedges share atoms; one centre was lost on save (v2.22.0). */
it('keeps every stereocentre of a caged acetal', () => {
  const opened = wasm.parse_any('C[C@@H]1[C@@H](OC(=O)C)O[C@@H]2O[C@@H](OC(=O)C)[C@@H]3CC[C@H]1[C@H]23');
  const expected = 'InChI=1S/C14H20O6/c1-6-9-4-5-10-11(9)14(19-12(6)17-7(2)15)20-13(10)18-8(3)16/h6,9-14H,4-5H2,1-3H3/t6-,9+,10+,11-,12-,13+,14+/m0/s1';
  for (const path of Object.values(PATHS)) expect(wasm.mol_to_inchi(path(opened))).toBe(expected);
});

describe('editing and analysis keep the structure', () => {
  const molecule = (text: string) => wasm.parse_any(text) as MoleculeDto;
  const inchi = (m: MoleculeDto) => wasm.mol_to_inchi(m) as string;

  it('finds a benzene ring drawn with single and double bonds', () => {
    const drawn = molecule('C1=CC=CC=C1CC(=O)O');
    expect(drawn.bonds.some((bond) => bond.order === 4)).toBe(false);
    expect(Array.from(wasm.smarts_search(drawn, 'c1ccccc1'))).toHaveLength(6);
  });

  it('reports matched atoms by id, once each', () => {
    const m = molecule('CCO');
    const moved = { ...m, atoms: m.atoms.map((atom) => ({ ...atom, id: atom.id + 10 })),
      bonds: m.bonds.map((bond) => ({ ...bond, from: bond.from + 10, to: bond.to + 10 })) };
    expect(Array.from(wasm.smarts_search(moved, '[#6]'))).toEqual([10, 11]);
  });

  it.each([
    'CN1CCC[C@H]1c2cccnc2',
    'CCCN1CC[C@@H]2Cc3c(O)cccc3C[C@H]12',
    'N[C@]1(CS[C@H]2[C@@H]([C@@H]12)C(=O)O)C(=O)O',
    'C/C=C/C(=O)O',
  ])('keeps the stereochemistry of %s through Clean Layout', (smiles) => {
    const m = molecule(smiles);
    expect(inchi(wasm.clean_layout(m) as MoleculeDto)).toBe(inchi(m));
  });

  it.each([
    ['[Na+].CC(=O)[O-]', '[Na+].CC(=O)[O-]'],
    ['CCC[N+](=O)[O-]', 'CCC[N+](=O)[O-]'],
    ['CC(=O)[O-]', 'CC(=O)O'],
  ])('standardizes %s without breaking it', (input, expected) => {
    const out = wasm.standardize_molecule(molecule(input)) as MoleculeDto;
    expect(inchi(out)).toBe(inchi(molecule(expected)));
  });
});

