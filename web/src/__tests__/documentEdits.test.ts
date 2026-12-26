/** @jest-environment node */
/** The same edit from the canvas, as JSON and in the web component gives the same document. */
jest.unmock('../renderer/store/moleculeStore');
jest.mock('../wasm/pkg', () => jest.requireActual('../renderer/wasm/pkg-node/chem_wasm'));

import { addAtom, removeAtom, updateBond, validateMolecule, type DocumentEdit } from '../../../packages/chematic-contract/src/index';
import { applyMoleculeEdit } from '../../../packages/chematic-web/src/editor';
import { applyDocumentEdits, DOCUMENT_EDIT_TYPES } from '../renderer/lib/documentEdits';
import { removeSelected } from '../renderer/lib/drawing';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import type { MoleculeDto } from '../renderer/store/types';
import * as engine from '../renderer/wasm/wasmBridge';

const parse = (smiles: string) => engine.parseMolecule(smiles);
const inchi = (molecule: MoleculeDto) => engine.toInchi(molecule);
const apply = (molecule: MoleculeDto, ...edits: DocumentEdit[]) => applyDocumentEdits(molecule, edits, engine);
const store = () => useMoleculeStore.getState();

describe('edits as data', () => {
  it('build a molecule without giving a coordinate', () => {
    const paracetamol = apply({ atoms: [], bonds: [] },
      { type: 'add-ring', aromatic: true },
      { type: 'grow', atomId: 1, element: 'O' },
      { type: 'grow', atomId: 4 },
      { type: 'set-label', atomId: 8, text: 'NHAc' },
      { type: 'clean-layout' });
    expect(inchi(paracetamol)).toBe(inchi(parse('CC(=O)Nc1ccc(O)cc1')));
  });

  it('cover every operation', () => {
    const start = parse('C[C@H](N)C(=O)O');
    const id = (element: string) => start.atoms.find((atom) => atom.element === element)!.id;
    const centre = start.bonds.find((bond) => bond.to === id('N') || bond.from === id('N'))!;
    const alpha = centre.from === id('N') ? centre.to : centre.from;
    const edits: DocumentEdit[] = [
      { type: 'invert-stereocenter', atomId: alpha },
      { type: 'add-atom', atom: { id: 50, element: 'C', x: 300, y: 0 } },
      { type: 'update-atom', atomId: 50, updates: { element: 'S', isotope: 34 } },
      { type: 'add-bond', bond: { id: 60, from: 50, to: id('N') } },
      { type: 'update-bond', bondId: 60, updates: { order: 2 } },
      { type: 'remove-bond', bondId: 60 },
      { type: 'grow', atomId: 50 },
      { type: 'set-label', atomId: 51, text: 'Cl' },
      { type: 'add-ring', x: 500, y: 0, sides: 5 },
      { type: 'insert', text: 'CCO' },
      { type: 'add-repeat-unit', atoms: [50, 51], label: 'm' },
      { type: 'remove-repeat-unit', id: 'sru-1' },
      { type: 'add-sgroup', atoms: [50], label: 'thio' },
      { type: 'add-sgroup', atoms: [50, 51], label: '9.7', field: 'pKa' },
      { type: 'remove-sgroup', id: 'sg-1' },
      { type: 'add-text', x: 0, y: 100, text: 'heat' },
      { type: 'add-arrow', x1: 0, y1: 100, x2: 80, y2: 100, kind: 'resonance' },
      { type: 'remove-drawing', id: 'text-1' },
      { type: 'remove-atom', atomId: 51 },
      { type: 'clean-layout' },
    ];
    expect(new Set(edits.map((edit) => edit.type))).toEqual(new Set(DOCUMENT_EDIT_TYPES));
    const done = apply(start, ...edits);
    expect(inchi(start)).toContain('/m0'); // L-alanine
    expect(inchi(done)).toMatch(/\/m\.*1\./);
    expect(validateMolecule(done)).toEqual([]);
    expect(done.sgroups).toEqual([{ id: 'sg-2', type: 'DAT', atoms: [50], label: '9.7', field: 'pKa' }]); // 51 is gone
    expect(done.drawing!.arrows).toHaveLength(1);
  });

  it('give what the canvas and the web component give', () => {
    const ethanol = parse('CCO');
    const oxygen = ethanol.atoms.find((atom) => atom.element === 'O')!.id;
    store().setMolecule({ ...ethanol, atoms: ethanol.atoms.map((atom) => ({ ...atom, selected: atom.id === oxygen })) });
    store().edit(removeSelected);
    const edit: DocumentEdit = { type: 'remove-atom', atomId: oxygen };
    const expected = inchi(parse('CC'));
    expect(inchi(store().molecule)).toBe(expected);
    expect(inchi(apply(ethanol, edit))).toBe(expected);
    expect(inchi(applyMoleculeEdit(ethanol, edit))).toBe(expected);
  });

  it('are refused as a whole when one is wrong', () => {
    const start = parse('CC');
    const refused = (edits: unknown) => () => applyDocumentEdits(start, edits, engine);
    expect(refused('x')).toThrow('list');
    expect(refused(Array.from({ length: 257 }, () => ({ type: 'clean-layout' })))).toThrow('256');
    expect(refused([null])).toThrow('Edit 1: Unknown edit');
    expect(refused([{ type: 'clean-layout' }, { type: 'update-atom', atomId: 0, updates: { symbol: 'N' } }])).toThrow('Edit 2: Unknown field: symbol');
    expect(refused([{ type: 'update-atom', atomId: 0, updates: { id: 7 } }])).toThrow('id');
    expect(refused([{ type: 'update-atom', atomId: 0 }])).toThrow('Edit 1');
    expect(refused([{ type: 'update-atom', atomId: 0, updates: { x: 'left' } }])).toThrow('coordinates');
    expect(refused([{ type: 'add-atom', atom: { id: 0, element: 'C', x: 0, y: 0 } }])).toThrow('already exists');
    expect(refused([{ type: 'add-bond', bond: { from: 0, to: 1 } }])).toThrow('already bonded');
    expect(refused([{ type: 'add-bond', bond: { from: 0, to: 9 } }])).toThrow('missing atom');
    expect(refused([{ type: 'grow', atomId: 9 }])).toThrow('does not exist');
    expect(refused([{ type: 'set-label', atomId: 0, text: 'Qq' }])).toThrow('Unknown element');
    expect(refused([{ type: 'add-ring', sides: 2 }])).toThrow('sides');
    expect(refused([{ type: 'add-arrow', x1: 0, y1: 0, x2: 1 }])).toThrow('arrow');
    expect(refused([{ type: 'add-repeat-unit', atoms: [] }])).toThrow('atoms');
    expect(refused([{ type: 'add-sgroup', atoms: [0] }])).toThrow('text');
  });

  it('clear a field with null', () => {
    const labelled = apply(parse('C'), { type: 'update-atom', atomId: 0, updates: { isotope: 13 } });
    expect(labelled.atoms[0].isotope).toBe(13);
    const cleared = applyDocumentEdits(labelled, [{ type: 'update-atom', atomId: 0, updates: { isotope: null } }], engine);
    expect(cleared.atoms[0].isotope).toBeUndefined();
  });
});

describe('undo steps', () => {
  const ethane: MoleculeDto = {
    atoms: [1, 2].map((id) => ({ id, element: 'C', x: id * 40, y: 0, charge: 0, atom_map: 0 })),
    bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 0 }],
  };
  beforeEach(() => { store().clear(); store().setMolecule(ethane); });

  it('an edit that changes nothing or fails leaves no step and keeps redo', () => {
    store().edit((molecule) => updateBond(molecule, 1, { order: 2 }));
    store().undo();
    store().edit((molecule) => updateBond(molecule, 1, { order: 1 }));
    expect(() => store().edit(() => { throw new Error('no layout'); })).toThrow('no layout');
    expect([store().undoStack.length, store().redoStack.length]).toEqual([0, 1]);
    expect(store().molecule).toBe(ethane);
  });

  it('is one update of the store', () => {
    let updates = 0;
    const stop = useMoleculeStore.subscribe(() => { updates += 1; });
    store().edit((molecule) => addAtom(molecule, { element: 'O', x: 0, y: 0 }));
    stop();
    expect(updates).toBe(1);
    expect(store().undoStack).toEqual([ethane]);
  });

  it('a removed atom leaves the groups it was in, so that a reused id does not join them', () => {
    const grouped: MoleculeDto = {
      ...ethane,
      sru: [{ id: 'sru-1', atoms: [2], label: 'n', connect: 'ht' }],
      ket: { molecules: {}, nodes: [], sgroups: [{ node: 0, atoms: [1, 2], data: {} }] },
    };
    const next = addAtom(removeAtom(grouped, 2), { element: 'O', x: 0, y: 0 });
    expect(next.atoms.map((atom) => atom.id)).toEqual([1, 2]);
    expect(next.sru).toEqual([]);
    expect(next.ket!.sgroups[0].atoms).toEqual([1]);
  });
});
