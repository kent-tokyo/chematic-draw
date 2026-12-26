/**
 * @jest-environment node
 *
 * Radicals and other hydrogen counts that valence rules cannot infer must
 * survive saving to CDXML, and editing an opened structure must not invent
 * radicals out of out-of-date hydrogen counts.
 */
// test-setup.ts mocks this module globally; these tests need the real store.
jest.unmock('../renderer/store/moleculeStore');
import { addAtom, addBond, nextAtomId, removeAtom, removeBond, updateAtom, updateBond } from '../../../packages/chematic-contract/src/index';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { canPreserveCdxml, captureRichCdxmlSession, serializeCdxmlForPath } from '../renderer/lib/cdxmlWorkflow';
import { parseSessionBundle, serializeSessionBundle } from '../renderer/lib/sessionBundle';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm') as {
  parse_any: (text: string) => MoleculeDto;
  to_canonical_smiles: (mol: MoleculeDto) => string;
};

const canonical = (mol: MoleculeDto) => wasm.to_canonical_smiles(mol);
const store = () => useMoleculeStore.getState();
const open = (text: string) => { store().clear(); store().setMolecule(wasm.parse_any(text)); return store().molecule; };
const smiles = (text: string) => canonical(wasm.parse_any(text));
const bondBetween = (a: number, b: number) => store().molecule.bonds.find((bond) => [bond.from, bond.to].sort().join() === [a, b].sort().join())!;

const RADICALS = [
  '[CH3]', 'C[CH2]', 'C[CH]C', 'C[C](C)C', 'C=C[CH2]', '[CH2]c1ccccc1', 'C1=CC=C[C]=C1', '[c]1ccccc1',
  '[OH]', 'C[O]', 'CO[O]', 'CC(=O)[O]', 'C[NH]', 'CN(C)[O]', 'CC1(C)CCCC(C)(C)N1[O]', 'C[S]',
  'O=C([O-])[CH2]', 'C[CH][NH3+]', '[13CH3]',
];
const CARBENES = ['[CH2]', 'C[CH]', 'Cl[C]Cl', 'C[N]'];
const HYDRIDES = ['[SiH4]', 'C[SiH2]C', 'C[SiH](C)O', 'c1cc[nH]c1', 'c1ccc2[nH]ccc2c1'];

describe('CDXML radical round trip', () => {
  it.each([...RADICALS, ...CARBENES, ...HYDRIDES])('keeps %s', (source) => {
    const molecule = wasm.parse_any(source);
    expect(canonical(wasm.parse_any(exportCdxml(molecule)))).toBe(canonical(molecule));
  });

  it('marks doublets as ChemDraw radicals and does not guess a carbene spin', () => {
    expect(exportCdxml(wasm.parse_any('C[CH2]'))).toMatch(/NumHydrogens="2" Radical="Doublet"/);
    const carbene = exportCdxml(wasm.parse_any('C[CH]'));
    expect(carbene).toMatch(/NumHydrogens="1" AbnormalValence="yes"/);
    expect(carbene).not.toContain('Radical=');
  });

  it('leaves ordinary atoms without hydrogen attributes', () => {
    for (const source of ['CCO', 'CC(=O)[O-]', 'C[N+](=O)[O-]', 'CS(C)(=O)=O', 'c1ccncc1', '[NH4+]', '[Na+].[Cl-]']) {
      expect(exportCdxml(wasm.parse_any(source))).not.toMatch(/NumHydrogens|Radical|AbnormalValence/);
    }
  });

  it('keeps radicals in a session bundle', () => {
    const molecule = wasm.parse_any('C[CH2]');
    expect(parseSessionBundle(serializeSessionBundle(molecule, null)).document.molecule).toEqual(molecule);
  });
});

describe('editing an opened structure', () => {
  it('does not turn a deleted atom or bond into a radical', () => {
    open('CCO');
    store().edit((m) => removeAtom(m, 2));
    expect(canonical(store().molecule)).toBe(smiles('CC'));
    expect(exportCdxml(store().molecule)).not.toContain('Radical');
    open('CCO');
    store().edit((m) => removeBond(m, bondBetween(1, 2).id));
    expect(canonical(store().molecule)).toBe(smiles('CC.O'));
  });

  it('updates hydrogens after bond, element and charge changes', () => {
    open('CCO');
    store().edit((m) => updateBond(m, bondBetween(1, 2).id, { order: 2 }));
    expect(canonical(store().molecule)).toBe(smiles('CC=O'));
    store().edit((m) => updateAtom(m, 2, { element: 'N' }));
    expect(canonical(store().molecule)).toBe(smiles('CC=N'));
    open('CCO');
    store().edit((m) => updateAtom(m, 2, { charge: -1 }));
    expect(canonical(store().molecule)).toBe(smiles('CC[O-]'));
    open('CCO');
    const added = nextAtomId(store().molecule);
    store().edit((m) => addAtom(m, { element: 'C', x: 0, y: 50 }));
    store().edit((m) => addBond(m, { from: 0, to: added }));
    expect(canonical(store().molecule)).toBe(smiles('CCCO'));
  });

  it('keeps a radical elsewhere, and pairs it when a bond is drawn to it', () => {
    open('OCC[CH]C');
    store().edit((m) => removeAtom(m, 0));
    expect(canonical(store().molecule)).toBe(smiles('CC[CH]C'));
    store().edit((m) => removeAtom(m, 4));
    expect(canonical(store().molecule)).toBe(smiles('CC[CH2]'));
    const added = nextAtomId(store().molecule);
    store().edit((m) => addAtom(m, { element: 'C', x: 0, y: 50 }));
    store().edit((m) => addBond(m, { from: 3, to: added }));
    expect(canonical(store().molecule)).toBe(smiles('CCCC'));
    expect(exportCdxml(store().molecule)).not.toContain('Radical');
  });

  it('leaves hydrogens alone when only position or stereo changes', () => {
    const before = open('C[CH]C').atoms;
    store().edit((m) => updateAtom(m, 1, { x: 5 }));
    store().edit((m) => updateBond(m, bondBetween(0, 1).id, { stereo: 1 }));
    expect(store().molecule.atoms.map((atom) => atom.hydrogen_count)).toEqual(before.map((atom) => atom.hydrogen_count));
  });
});

describe('patching the original CDXML', () => {
  const source = '<CDXML><page id="1"><fragment id="2"><n id="0" p="0 0" Element="6" Radical="Doublet"/><n id="1" p="40 0" Element="6"/><b id="5" B="0" E="1" Order="1"/></fragment></page></CDXML>';

  it('keeps the radical of an untouched atom and clears a paired one', () => {
    const molecule = open(source);
    expect(molecule.atoms.map((atom) => atom.radical ?? 0)).toEqual([1, 0]);
    const session = captureRichCdxmlSession(source, 'a.cdxml', molecule);
    store().edit((m) => updateAtom(m, 1, { x: 45 }));
    expect(canPreserveCdxml(store().molecule, 'a.cdxml', session)).toBe(true);
    expect(serializeCdxmlForPath(store().molecule, 'a.cdxml', session)).toContain('Radical="Doublet"');
    store().edit((m) => updateBond(m, bondBetween(0, 1).id, { order: 2 }));
    const patched = serializeCdxmlForPath(store().molecule, 'a.cdxml', session);
    expect(patched).not.toContain('Radical');
    expect(canonical(wasm.parse_any(patched))).toBe(smiles('C=C'));
  });
});
