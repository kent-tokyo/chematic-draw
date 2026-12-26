/** @jest-environment node */
import { addMolSru, withMolSru } from '../renderer/lib/sru';
import { writeKet, parseKet } from '../renderer/lib/ket';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- the Node build of the engine
const wasm = require('../renderer/wasm/pkg-node/chem_wasm') as {
  parse_any: (text: string) => MoleculeDto;
  to_mol_v2000: (molecule: MoleculeDto) => string;
  to_mol_v3000: (molecule: MoleculeDto) => string;
};

const long = `a "quoted" value (with = signs) ${'x'.repeat(100)}`;

function ethanol(): MoleculeDto {
  const molecule = wasm.parse_any('CCO');
  const [a, b, c] = molecule.atoms.map((atom) => atom.id);
  return {
    ...molecule,
    sgroups: [
      { id: 'sg-1', type: 'SUP', atoms: [a, b], label: 'Et' },
      { id: 'sg-2', type: 'DAT', atoms: [c], field: 'pKa note', label: long },
    ],
  };
}

describe('superatom and data S-groups', () => {
  it.each(['to_mol_v2000', 'to_mol_v3000'] as const)('keeps them through %s', (writer) => {
    const molecule = ethanol();
    const text = addMolSru(wasm[writer](molecule), molecule);
    expect(withMolSru(text, wasm.parse_any(text)).sgroups).toEqual(molecule.sgroups);
  });

  it('keeps them through KET, with the settings it does not show', () => {
    const molecule = ethanol();
    molecule.sgroups![0].ket = { expanded: false };
    const text = writeKet(molecule);
    expect(text).toContain('"fieldName": "pKa note"');
    expect(parseKet(text).sgroups).toEqual(molecule.sgroups);
  });
});
