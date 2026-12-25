/**
 * @jest-environment node
 *
 * Accuracy ratchet: opening a structure, saving it and reading it back keeps
 * the molecule RDKit sees. Lower a limit when a fix brings the number down.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseKet, writeKet } from '../renderer/lib/ket';
import { SMIRKS_TEMPLATES } from '../renderer/lib/reactions';
import { MOLECULE_TEMPLATES } from '../renderer/components/sidebar/TemplatesPanel';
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

describe('reactions, standardize and search on drawn structures', () => {
  const molecule = (text: string) => wasm.parse_any(text) as MoleculeDto;
  const inchi = (m: MoleculeDto) => wasm.mol_to_inchi(m) as string;
  const products = (input: string, smirks: string) => {
    const result = wasm.run_reactants(molecule(input), smirks) as { status: string; products?: MoleculeDto[] };
    return (result.products ?? []).map(inchi).sort();
  };
  const same = (smiles: string[]) => smiles.map((s) => inchi(molecule(s))).sort();

  it.each([
    ['carboxylic_acid_to_amide', 'CC(=O)O', ['CC(N)=O']],
    ['ester_to_acid', 'CC(=O)OCC', ['CC(=O)O']],
    ['ester_to_alcohol', 'CC(=O)OCC', ['CC(=O)O', 'CCO']],
    ['alcohol_to_aldehyde', 'CCO', ['CC=O']],
    ['aldehyde_to_carboxylic_acid', 'O=Cc1ccccc1', ['O=C(O)c1ccccc1']],
    ['ketone_to_alcohol', 'CC(=O)CC', ['CC(O)CC']],
  ] as const)('%s gives whole molecules', (name, input, expected) => {
    expect(products(input, SMIRKS_TEMPLATES[name])).toEqual(same([...expected]));
  });

  it('lets hydrogens follow the bonds that a reaction changes', () => {
    expect(products('CC=CC', '[C:1]=[C:2]>>[C:1][C:2]')).toEqual(same(['CCCC']));
    expect(products('CC(O)C', '[CH1:1]([#6:3])([#6:4])[OH:2]>>[C:1]([#6:3])([#6:4])=[O:2]')).toEqual(same(['CC(C)=O']));
  });

  it('leaves a ketone reduction off acids and amides', () => {
    expect(products('CC(=O)O', SMIRKS_TEMPLATES.ketone_to_alcohol)).toEqual([]);
    expect(products('CC(=O)N', SMIRKS_TEMPLATES.ketone_to_alcohol)).toEqual([]);
  });

  it.each([
    'NC1=CC2=C(C=C1)C(=O)C3=C(C=CC=C3)C2=O',
    'NC1=CC=C(C=N1)C(O)=O',
    'N[Co+3](N)(N)(N)(N)N',
  ])('standardizes %s without taking it apart', (smiles) => {
    const m = molecule(smiles);
    expect(inchi(wasm.standardize_molecule(m) as MoleculeDto)).toBe(inchi(m));
  });

  it('searches with the chirality asked for', () => {
    const alanine = molecule('N[C@@H](C)C(=O)O');
    expect(Array.from(wasm.smarts_search(alanine, '[C@H](N)(C)C(=O)'))).not.toHaveLength(0);
    expect(Array.from(wasm.smarts_search(alanine, '[C@@H](N)(C)C(=O)'))).toHaveLength(0);
  });

  it('inserts a TBDMS group for the TBDMS template', () => {
    const tbdms = MOLECULE_TEMPLATES.find((t) => t.name === 'TBDMS ether')!;
    expect(wasm.get_properties(molecule(tbdms.smiles)).formula).toBe('C6H16OSi');
  });

  it('parses every template, and the amino acids are the L forms', () => {
    const names = new Set<string>();
    for (const template of MOLECULE_TEMPLATES) {
      expect(names.has(template.name)).toBe(false);
      names.add(template.name);
      expect(() => molecule(template.smiles)).not.toThrow();
    }
    expect(MOLECULE_TEMPLATES.length).toBeGreaterThan(105);
    // L amino acids are S at the alpha carbon, cysteine R by priority alone.
    for (const template of MOLECULE_TEMPLATES.filter((t) => t.category === 'amino-acid' && t.name !== 'Glycine')) {
      const mol = molecule(template.smiles);
      const element = new Map(mol.atoms.map((atom) => [atom.id, atom.element]));
      const next = (id: number) => mol.bonds.flatMap((b) => (b.from === id ? [b.to] : b.to === id ? [b.from] : []));
      // The alpha carbon carries the amine and the acid carbon.
      const alpha = mol.atoms.find((atom) => atom.element === 'C' && next(atom.id).some((n) => element.get(n) === 'N')
        && next(atom.id).some((c) => element.get(c) === 'C' && next(c).filter((o) => element.get(o) === 'O').length === 2))!;
      const code = (wasm.assign_cip(mol) as Array<{ atom_id: number; code: string }>).find((item) => item.atom_id === alpha.id)?.code;
      expect([template.name, code]).toEqual([template.name, template.name === 'L-Cysteine' ? 'R' : 'S']);
    }
  });
});
