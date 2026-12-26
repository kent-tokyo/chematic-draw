/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseKet } from '../renderer/lib/ket';
import { addMolSru } from '../renderer/lib/sru';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- the Node build of the engine
const wasm = require('../renderer/wasm/pkg-node/chem_wasm') as {
  parse_any: (text: string) => MoleculeDto;
  to_mol_v2000: (molecule: MoleculeDto) => string;
  mol_to_inchi: (molecule: MoleculeDto) => string;
};

// Ala-Cys-Gly-Cys with a disulfide, built from Ketcher's monomer library.
const text = readFileSync(join(__dirname, 'fixtures/ket/cyclic-peptide.ket'), 'utf8');

describe('KET monomers', () => {
  it('writes the chain out as atoms, with the stereochemistry', () => {
    const molecule = parseKet(text) as MoleculeDto;
    expect(molecule.sgroups?.map((group) => group.label)).toEqual(['A', 'C', 'G', 'C']);
    const expected = wasm.parse_any('C[C@H](N)C(=O)N[C@H]1CSSC[C@@H](C(=O)O)NC(=O)CNC1=O');
    const reread = wasm.parse_any(addMolSru(wasm.to_mol_v2000(molecule), molecule));
    expect(wasm.mol_to_inchi(reread)).toBe(wasm.mol_to_inchi(expected));
  });

  it('refuses what it cannot draw', () => {
    const document = JSON.parse(text) as { root: { connections: Array<{ connectionType: string }> } };
    document.root.connections[0].connectionType = 'hydrogen';
    expect(() => parseKet(JSON.stringify(document))).toThrow('hydrogen connection is not supported');
  });
});
