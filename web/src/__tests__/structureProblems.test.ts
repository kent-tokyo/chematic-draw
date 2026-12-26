/**
 * @jest-environment node
 *
 * Every planted mistake is marked, and correct structures are left alone.
 */
import * as fs from 'fs';
import * as path from 'path';
import { gunzipSync } from 'zlib';
import { drawingProblems, forValidation, valenceProblems } from '../renderer/lib/structureProblems';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));

const problems = (molecule: MoleculeDto) => [
  ...valenceProblems(molecule, wasm.validate_molecule(forValidation(molecule)).errors),
  ...drawingProblems(molecule),
];
const open = (smiles: string) => wasm.parse_any(smiles) as MoleculeDto;
const marked = (molecule: MoleculeDto) => [...new Set(problems(molecule).map((problem) => `${problem.kind} ${problem.atomId}`))];

describe('mistakes on the canvas', () => {
  // The SMILES reader refuses impossible valences, so bonds are added as a user would draw them.
  it.each([
    ['carbon with five bonds', 'CC(C)(C)C', 1],
    ['oxygen with three bonds', 'COC', 1],
    ['fluorine with two bonds', 'CF', 1],
    ['neutral nitrogen with four bonds', 'CN(C)C', 1],
  ])('marks %s', (_name, smiles, at) => {
    const molecule = open(smiles);
    const center = molecule.atoms[at];
    const drawn: MoleculeDto = {
      ...molecule,
      atoms: [...molecule.atoms.map((atom) => (atom.id === center.id ? { ...atom, hydrogen_count: undefined } : atom)), { ...molecule.atoms[0], id: 90, x: center.x, y: center.y - 40 }],
      bonds: [...molecule.bonds, { id: 91, from: center.id, to: 90, order: 1, stereo: 0 }],
    };
    expect(marked(drawn)).toContain(`valence ${center.id}`);
  });

  it('marks atoms drawn on top of each other', () => {
    const molecule = open('CCO');
    const stacked = { ...molecule, atoms: molecule.atoms.map((atom, i) => (i === 2 ? { ...atom, x: molecule.atoms[0].x + 1, y: molecule.atoms[0].y } : atom)) };
    expect(marked(stacked)).toEqual([`overlap ${molecule.atoms[2].id}`]);
  });

  it('marks a wedge on a double bond and one at an atom with two neighbours', () => {
    const molecule = open('CC(C)=CCC');
    const wedged = (index: number) => ({ ...molecule, bonds: molecule.bonds.map((bond, i) => (i === index ? { ...bond, stereo: 1 } : bond)) });
    const double = molecule.bonds.findIndex((bond) => bond.order === 2);
    expect(marked(wedged(double))).toEqual([`wedge ${molecule.bonds[double].from}`]);
    const chain = molecule.bonds.length - 1;
    expect(marked(wedged(chain))).toEqual([`wedge ${molecule.bonds[chain].from}`]);
  });

  it('marks under 1% of the 4,990 NCI structures', () => {
    const { nci } = JSON.parse(
      gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures/nci-accuracy/molfiles.json.gz'))).toString(),
    ) as { nci: [string, string][] };
    const found = nci.flatMap(([molfile, inchi]) => {
      const list = problems(wasm.parse_any(molfile) as MoleculeDto);
      return list.length > 0 ? [[list[0].kind, inchi]] : [];
    });
    console.log(`marked ${found.length}/${nci.length}`, found.slice(0, 12));
    expect(found.length / nci.length).toBeLessThan(0.01);
  }, 300_000);
});
