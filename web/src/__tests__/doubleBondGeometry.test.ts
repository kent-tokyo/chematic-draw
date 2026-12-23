/**
 * @jest-environment node
 *
 * E/Z drawn in a file reaches SMILES export, and follows atoms that move.
 */
import { readFileSync } from 'fs';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { parseKet, writeKet } from '../renderer/lib/ket';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
const canonical = (molecule: MoleculeDto): string => wasm.to_canonical_smiles(molecule);
const of = (smiles: string): string => canonical(wasm.parse_any(smiles));

const CASES = [
  'C/C=C/C', 'C/C=C\\C', 'C/C=C/C(=O)O', 'C/C=C\\C(=O)O', 'CC/C(C)=C/CO', 'CC/C(C)=C\\CO',
  'C[C@H](O)/C=C\\[C@@H](C)O', 'C/C=C/C=C/C', 'C/C=C\\C=C/C', 'C/C=C/C=C\\C', 'C/C=C(/C)\\C=C\\Cl', 'F/C=N/O', 'F/C=N\\O',
  'OC(=O)/C=C\\C(=O)O', 'OC/C=C/C1CCCCC1', 'N[C@@H](C/C=C\\C)C(=O)O', 'C[C@H](O)/C=C/[C@@H](C)O',
];

describe.each(['to_mol_v2000', 'to_mol_v3000', 'to_sdf', 'to_cml'])('%s', (writer) => {
  it.each(CASES)('keeps the geometry of %s', (smiles) => {
    const reopened = wasm.parse_any(wasm[writer](wasm.parse_any(smiles))) as MoleculeDto;
    expect(canonical(reopened)).toBe(of(smiles));
  });
});

it.each(CASES)('keeps the geometry of %s through CDXML', (smiles) => {
  const cdxml = exportCdxml(wasm.parse_any(smiles) as MoleculeDto);
  expect(canonical(wasm.parse_any(cdxml) as MoleculeDto)).toBe(of(smiles));
});

it('writes no wedge beside a double bond to CDXML', () => {
  expect(exportCdxml(wasm.parse_any('C/C=C/C') as MoleculeDto)).not.toContain('Display=');
});

it('keeps geometry stated next to a stereocentre in SMILES input', () => {
  for (const smiles of ['N[C@@H](C/C=C\\C)C(=O)O', 'C[C@H](O)/C=C/[C@@H](C)O', 'C[C@H](O)/C=C\\[C@@H](C)O']) expect(of(smiles)).toMatch(/[/\\]/);
  expect(of('C[C@H](O)/C=C/[C@@H](C)O').match(/@+/g)).toHaveLength(2);
  expect(of('C[C@H](O)/C=C/[C@@H](C)O')).not.toBe(of('C[C@H](O)/C=C\\[C@@H](C)O'));
});

it('gives every bond of a multi-fragment CDXML file its own id', () => {
  const file = readFileSync(`${__dirname}/fixtures/chemdraw-cdxml/chemdraw_template4.cdxml`, 'utf8');
  const ids = (wasm.parse_any(file) as MoleculeDto).bonds.map((bond) => bond.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it('follows a substituent dragged across the double bond', () => {
  const molecule = wasm.parse_any('C/C=C/C') as MoleculeDto;
  const [, , c, d] = molecule.atoms;
  d.x = c.x;
  d.y = c.y - 40;
  expect(canonical(molecule)).toBe(of('C/C=C\\C'));
});

it('adds no geometry to a ring or to a terminal alkene', () => {
  for (const smiles of ['C1=CCCCC1', 'CC=C', 'c1ccccc1C=C']) {
    const reopened = wasm.parse_any(wasm.to_mol_v2000(wasm.parse_any(smiles))) as MoleculeDto;
    expect(canonical(reopened)).not.toMatch(/[/\\]/);
  }
});

// Writing no direction mark states nothing: a layout must not become E or Z.
const OPEN = ['CC=CC', 'FC=CF', 'CC=CC(=O)O', 'CC=CC=CC', 'C1=CCCCC1', 'CC=C', 'CC(C)=CC', 'CC=NO'];

describe.each(['to_mol_v2000', 'to_mol_v3000', 'to_sdf', 'to_cml', 'cdxml', 'ket'])('%s', (writer) => {
  const save = (molecule: MoleculeDto): string => {
    if (writer === 'cdxml') return exportCdxml(molecule);
    if (writer === 'ket') return writeKet(molecule);
    return wasm[writer](molecule);
  };
  const open = (text: string): MoleculeDto => (writer === 'ket' ? parseKet(text) as MoleculeDto : wasm.parse_any(text));

  it.each(OPEN)('adds no geometry to %s', (smiles) => {
    const reopened = open(save(wasm.parse_any(smiles)));
    expect(canonical(reopened)).not.toMatch(/[/\\]/);
    expect(canonical(open(save(reopened)))).not.toMatch(/[/\\]/);
  });
});
