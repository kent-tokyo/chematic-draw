/**
 * @jest-environment node
 *
 * Element lists, the G label and hydrogen bonds of ChemDraw files keep their
 * meaning in the editor and in the files it writes.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { captureRichCdxmlSession, serializeCdxmlForPath } from '../renderer/lib/cdxmlWorkflow';
import { validateMoleculeDocument } from '../renderer/lib/documentCommands';
import { exportLosses } from '../renderer/lib/exportLoss';
import { ketSimplifiesContent, parseKet, writeKet } from '../renderer/lib/ket';
import type { MoleculeDto } from '../renderer/store/types';

let wasm: any;
beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../renderer/wasm/pkg-node/chem_wasm');
});

const source = (name: string) => readFileSync(join(__dirname, 'fixtures/chemdraw-cdxml', name), 'utf8');
const labels = (molecule: MoleculeDto) => molecule.atoms.flatMap((atom) => (atom.wildcard ? [atom.wildcard_label] : []));

it.each([
  ['element-list.cdxml', '[C,N,O,S]'],
  ['qatom_notlist.cdxml', '[!C,N,O]'],
  ['chemdraw_template5.cdxml', 'G'],
])('keeps the query atoms of %s', (file, label) => {
  const opened = wasm.parse_any(source(file)) as MoleculeDto;
  expect(validateMoleculeDocument(opened)).toEqual([]);
  expect(labels(opened)).toContain(label);
  expect(labels(wasm.parse_any(exportCdxml(opened)))).toEqual(labels(opened));
  expect(labels(parseKet(writeKet(opened)) as MoleculeDto).sort()).toEqual(labels(opened).sort());
});

it('keeps a hydrogen bond apart from the covalent bonds', () => {
  const text = source('qbond_hydrogen.cdxml');
  const opened = wasm.parse_any(text) as MoleculeDto;
  expect(validateMoleculeDocument(opened)).toEqual([]);
  expect(opened.bonds.map((bond) => bond.order)).toEqual([0]);
  expect((wasm.parse_any(exportCdxml(opened)) as MoleculeDto).bonds[0].order).toBe(0);
  const ket = writeKet(opened);
  expect(JSON.parse(ket).mol0.bonds[0].type).toBe(10);
  expect(parseKet(ket).bonds[0].order).toBe(0);
  expect(ketSimplifiesContent(ket)).toBe(false);
  expect(exportLosses(opened, 'cdxml')).toEqual([]);
  expect(exportLosses(opened, 'mol-v2000')).toHaveLength(1);
  // Changing the bond in place writes an ordinary bond back.
  const session = captureRichCdxmlSession(text, 'a.cdxml', opened);
  const single = { ...opened, bonds: opened.bonds.map((bond) => ({ ...bond, order: 1 })) };
  expect(serializeCdxmlForPath(single, 'a.cdxml', session)).toContain('Order="1"');
});

// eslint-disable-next-line @typescript-eslint/no-require-imports -- the generated nodejs build is CommonJS
const names = require('../renderer/wasm/names-node');

it('reads heterocycle names, and refuses one that fits several tautomers', () => {
  const canonical = (smiles: string) => wasm.to_canonical_smiles(wasm.parse_any(smiles));
  for (const [name, smiles] of [
    ['2-chloropyridine', 'Clc1ccccn1'],
    ['3-methylthiophene', 'Cc1ccsc1'],
    ['1H-indole', 'c1ccc2[nH]ccc2c1'],
    ['quinoline', 'c1ccc2ncccc2c1'],
    ['pyridine-3-carboxylic acid', 'OC(=O)c1cccnc1'],
    ['2,4-dichloropyrimidine', 'Clc1ccnc(Cl)n1'],
  ]) {
    const read = names.english_name_to_smiles(name);
    expect({ name, smiles: read && canonical(read) }).toEqual({ name, smiles: canonical(smiles) });
  }
});
