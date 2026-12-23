/** @jest-environment node */
import { addMolSru, sruBrackets, withMolSru } from '../renderer/lib/sru';
import { parseKet, writeKet } from '../renderer/lib/ket';
import { withCdxmlSru, parseCdxmlDrawing } from '../renderer/lib/cdxmlDrawing';
import type { MoleculeDto } from '../renderer/store/types';
import { exportCdxml } from '../renderer/lib/cdxmlExport';

/* eslint-disable @typescript-eslint/no-require-imports */
let wasm: any;
// *-CH2-CH2-* with the middle two atoms repeated.
const molecule = (): MoleculeDto => wasm.parse_any('*CC*');
const read = (text: string): MoleculeDto => (text.includes('<CDXML')
  ? withCdxmlSru(text, wasm.parse_any(text) as MoleculeDto)
  : withMolSru(text, wasm.parse_any(text)));
const unit = (ids: number[]) => [{ id: 'sru-1', atoms: ids, label: 'n', connect: 'ht' as const }];

describe('repeating units', () => {
  beforeAll(() => { wasm = require('../renderer/wasm/pkg-node/chem_wasm'); });
  const polymer = () => {
    const base = molecule();
    return { ...base, sru: unit([base.atoms[1].id, base.atoms[2].id]) };
  };
  const members = (m: { atoms: Array<{ id: number }>; sru?: Array<{ atoms: number[] }> }) =>
    m.sru?.map((u) => u.atoms.map((id) => m.atoms.findIndex((a) => a.id === id)));

  it.each(['to_mol_v2000', 'to_mol_v3000', 'to_sdf'])('survives %s and reading again', (write) => {
    const loaded = read(addMolSru(wasm[write](polymer()), polymer()));
    expect(members(loaded)).toEqual([[1, 2]]);
    expect(loaded.sru![0]).toMatchObject({ label: 'n', connect: 'ht' });
  });

  it('writes the crossing bonds and brackets of a V2000 S-group', () => {
    const text = addMolSru(wasm.to_mol_v2000(polymer()), polymer());
    expect(text).toMatch(/M {2}SAL {3}1 {2}2 {3}2 {3}3/);
    expect(text).toMatch(/M {2}SBL {3}1 {2}2 {3}1 {3}3/);
    expect(text.match(/M {2}SDI/g)).toHaveLength(2);
    expect(addMolSru(text, molecule())).toBe(text);
    expect(read(wasm.to_mol_v2000(molecule())).sru).toBeUndefined();
  });

  it('survives KET', () => {
    expect(members(parseKet(writeKet(polymer())))).toEqual([[1, 2]]);
  });

  it('survives CDXML', () => {
    const text = exportCdxml(polymer());
    const loaded = read(text);
    expect(members(loaded)).toEqual([[1, 2]]);
    expect(loaded.sru![0]).toMatchObject({ label: 'n', connect: 'ht' });
    expect(parseCdxmlDrawing(text).brackets).toHaveLength(0);
  });

  it('brackets the two crossing bonds and draws them in figures', () => {
    expect(sruBrackets(polymer(), polymer().sru[0])!.lines).toHaveLength(2);
    for (const figure of [wasm.to_svg, wasm.to_svg_acs]) {
      expect(figure(polymer()).match(/<polyline/g)).toHaveLength(2);
    }
  });
});

describe('repeating units of a ChemDraw file', () => {
  it('reads the SRU bracket and leaves multiple groups alone', () => {
    const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
    const text = require('fs').readFileSync(require('path').join(__dirname, 'fixtures/chemdraw-cdxml/sgroups_and_remove_atoms_5.cdxml'), 'utf8');
    const molecule = withCdxmlSru(text, wasm.parse_any(text) as MoleculeDto);
    expect(molecule.sru).toEqual([{ id: 'sru-1', atoms: expect.any(Array), label: 'n', connect: 'ht' }]);
    expect(molecule.sru![0].atoms).toHaveLength(3);
  });
});
