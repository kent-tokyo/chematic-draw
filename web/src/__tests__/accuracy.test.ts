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
const LIMITS: Record<string, number> = { opened: 1, mol: 1, smiles: 1, ket: 1, formula: 0 };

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
