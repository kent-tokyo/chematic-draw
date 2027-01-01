/** @jest-environment node */
import * as fs from 'fs';
import * as path from 'path';
import { updateBond } from '../../../packages/chematic-contract/src/index';
import { withCdxmlAppearance } from '../renderer/lib/appearance';
import { atomNotes } from '../renderer/lib/atomNotes';
import { captureRichCdxmlSession, serializeCdxmlForPath } from '../renderer/lib/cdxmlWorkflow';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { validateMoleculeDocument } from '../renderer/lib/documentCommands';
import { clickBond } from '../renderer/lib/drawing';
import { exportLosses } from '../renderer/lib/exportLoss';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
const source = (name: string) => fs.readFileSync(path.join(__dirname, 'fixtures', 'chemdraw-cdxml', `${name}.cdxml`), 'utf8');
const open = (name: string): MoleculeDto => wasm.parse_any(source(name));
const queries = (molecule: MoleculeDto) => molecule.bonds.flatMap((bond) => bond.query ?? []);

it.each([
  ['anybond', ['any'], 'any', 'Any'],
  ['furan_sd', ['single-or-double', 'single-or-double'], '1 2', 'S/D'],
  ['furan_sa', ['single-or-aromatic', 'single-or-aromatic'], '1 1.5', 'S/A'],
  ['furan_da', ['double-or-aromatic', 'double-or-aromatic'], '2 1.5', 'D/A'],
])('%s keeps its query bonds in CDXML, MOL and SDF', (name, expected, order, text) => {
  const molecule = open(name);
  expect(queries(molecule)).toEqual(expected);
  const xml = exportCdxml(molecule);
  expect(xml.match(new RegExp(`Order="${order}"`, 'g'))).toHaveLength(expected.length);
  for (const saved of [xml, wasm.to_mol_v2000(molecule), wasm.to_mol_v3000(molecule), wasm.to_sdf(molecule)]) {
    expect(queries(wasm.parse_any(saved))).toEqual(expected);
  }
  expect(atomNotes(molecule, false, []).map((note) => note.text)).toEqual(expected.map(() => text));
  expect(exportLosses(molecule, 'cdxml')).toEqual([]);
  expect(exportLosses(molecule, 'mrv').map((loss) => loss.message).join()).toContain('query bond');
});

it('counts hydrogens with the order a query bond is drawn with', () => {
  expect(open('furan_da').atoms.map((atom) => atom.hydrogen_count)).toEqual([0, 1, 1, 1, 1]);
  expect(open('furan_sd').atoms.map((atom) => atom.hydrogen_count)).toEqual([0, 2, 2, 2, 2]);
});

it('drops the query when the bond is given an order, and writes that into the source file', () => {
  const molecule = open('anybond');
  const bond = molecule.bonds.find((item) => item.query)!;
  const session = captureRichCdxmlSession(source('anybond'), 'a.cdxml', molecule);
  const edited = updateBond(molecule, bond.id, { order: 2 });
  expect(queries(edited)).toEqual([]);
  expect(queries(updateBond(molecule, bond.id, { color: '#d32f2f' }))).toEqual(['any']);
  expect(queries(clickBond(molecule, bond.id, 'bond_double'))).toEqual([]);
  expect(queries(wasm.parse_any(serializeCdxmlForPath(edited, 'a.cdxml', session)))).toEqual([]);
  // Back to a plain single bond: only the query changes.
  const plain = updateBond(molecule, bond.id, { query: undefined });
  const patched = serializeCdxmlForPath(plain, 'a.cdxml', session);
  expect(patched).not.toContain('Order="any"');
  expect(patched).toContain('CreationProgram="ChemDraw');
});

it('does not lose a colour or line style given to an opened file', () => {
  const molecule = open('anybond');
  const session = captureRichCdxmlSession(source('anybond'), 'a.cdxml', molecule);
  for (const [updates, expected] of [[{ color: '#d32f2f' }, 'color="4"'], [{ style: 'bold' }, 'Display="Bold"']] as const) {
    expect(serializeCdxmlForPath(updateBond(molecule, molecule.bonds[1].id, updates), 'a.cdxml', session)).toContain(expected);
  }
});

it('refuses an unknown query', () => {
  const molecule = open('anybond');
  const wrong = { ...molecule, bonds: molecule.bonds.map((bond) => ({ ...bond, query: 'maybe' })) } as unknown as MoleculeDto;
  expect(validateMoleculeDocument(wrong).join()).toContain('unknown query');
});

it('keeps a bold bond that is not a wedge', () => {
  const text = source('chemdraw_template1');
  const molecule = withCdxmlAppearance(text, wasm.parse_any(text) as MoleculeDto);
  const bold = (mol: MoleculeDto) => mol.bonds.filter((bond) => bond.style === 'bold').length;
  expect(bold(molecule)).toBe(5);
  const xml = exportCdxml(molecule);
  expect(bold(withCdxmlAppearance(xml, wasm.parse_any(xml) as MoleculeDto))).toBe(5);
});

it('states the bond length, which readers scale the drawing by', () => {
  expect(exportCdxml(open('anybond'))).toMatch(/<CDXML BondLength="30">/);
});
