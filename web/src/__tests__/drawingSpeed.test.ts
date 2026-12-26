/**
 * @jest-environment node
 *
 * One-key groups, chair and boat, alignment guides, compound numbers and saved
 * templates.
 */
import * as path from 'path';
import { snapToGuides } from '../renderer/lib/alignment';
import { numberCompounds } from '../renderer/lib/compoundNumbers';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { parseCdxmlDrawing } from '../renderer/lib/cdxmlDrawing';
import { HOVER_ELEMENT_KEYS, HOVER_GROUP_KEYS } from '../renderer/lib/drawing';
import { attachGroup, GROUPS } from '../renderer/lib/groups';
import { BOAT_RING, CHAIR_RING } from '../renderer/lib/ringShapes';
import { loadUserTemplates, saveUserTemplates, templateFrom } from '../renderer/lib/userTemplates';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));
const parse = (smiles: string) => wasm.parse_any(smiles) as MoleculeDto;
const smiles = (molecule: MoleculeDto) => wasm.mol_to_inchi(molecule) as string;
const inchi = (text: string) => smiles(parse(text));

describe('one key over an atom', () => {
  it('has a group behind every key and no element key', () => {
    for (const [key, group] of Object.entries(HOVER_GROUP_KEYS)) {
      expect(GROUPS[group]).toBeDefined();
      expect(HOVER_ELEMENT_KEYS[key]).toBeUndefined();
    }
  });

  it.each([
    ['m', 'Cc1ccccc1'], ['y', 'COc1ccccc1'], ['a', 'CC(=O)c1ccccc1'], ['d', 'OC(=O)c1ccccc1'], ['t', 'CC(C)(C)c1ccccc1'],
    ['r', 'c1ccc(cc1)-c1ccccc1'], ['u', 'O=[N+]([O-])c1ccccc1'], ['x', 'FC(F)(F)c1ccccc1'],
  ])('%s on a ring atom hangs the group from it', (key, expected) => {
    const ring = parse('c1ccccc1');
    const drawn = attachGroup(ring, ring.atoms[0].id, HOVER_GROUP_KEYS[key], parse)!;
    expect(smiles(drawn)).toBe(inchi(expected));
  });

  it('takes the place of the atom at the end of a chain', () => {
    const ethane = parse('CC');
    const drawn = attachGroup(ethane, ethane.atoms[1].id, 'Ph', parse)!;
    expect(smiles(drawn)).toBe(inchi('Cc1ccccc1'));
  });
});

describe('chair and boat', () => {
  it.each([['chair', CHAIR_RING], ['boat', BOAT_RING]])('%s is cyclohexane', (_name, ring) => {
    expect(smiles(ring)).toBe(inchi('C1CCCCC1'));
  });
});

describe('alignment guides', () => {
  it('lines an atom up with the nearest atom in reach', () => {
    const others = [{ x: 0, y: 0 }, { x: 40, y: 23 }];
    expect(snapToGuides({ x: 3, y: 100 }, others, 5)).toEqual({ point: { x: 0, y: 100 }, guides: { x: 0 } });
    expect(snapToGuides({ x: 100, y: 21 }, others, 5)).toEqual({ point: { x: 100, y: 23 }, guides: { y: 23 } });
    expect(snapToGuides({ x: 100, y: 100 }, others, 5).guides).toEqual({});
  });
});

describe('compound numbers', () => {
  const two = (): MoleculeDto => {
    const ethane = parse('CC');
    const shift = (molecule: MoleculeDto, by: number, ids: number) => ({
      atoms: molecule.atoms.map((atom) => ({ ...atom, id: atom.id + ids, x: atom.x + by })),
      bonds: molecule.bonds.map((bond) => ({ ...bond, id: bond.id + ids, from: bond.from + ids, to: bond.to + ids })),
    });
    const [right, left] = [shift(ethane, 300, 0), shift(ethane, 0, 100)];
    return { atoms: [...right.atoms, ...left.atoms], bonds: [...right.bonds, ...left.bonds] };
  };

  it('numbers structures from the left, again each time, also after CDXML', () => {
    const once = numberCompounds(two());
    expect(once.drawing!.texts.map((text) => text.text)).toEqual(['1', '2']);
    expect(once.drawing!.texts[0].x).toBeLessThan(once.drawing!.texts[1].x);
    expect(numberCompounds(once).drawing!.texts).toHaveLength(2);
    const reopened = { ...once, drawing: parseCdxmlDrawing(exportCdxml(once)) };
    expect(numberCompounds(reopened).drawing!.texts).toHaveLength(2);
  });
});

describe('saved templates', () => {
  it('keep the selected atoms and their bonds', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) } as Storage;
    const propane = parse('CCO');
    const chosen = { ...propane, atoms: propane.atoms.map((atom, i) => ({ ...atom, selected: i < 2 })) };
    const molecule = templateFrom(chosen)!;
    expect([molecule.atoms.length, molecule.bonds.length]).toEqual([2, 1]);
    expect(saveUserTemplates([{ name: 'ethyl', molecule }], storage)).toBe(true);
    expect(loadUserTemplates(storage)).toEqual([{ name: 'ethyl', molecule }]);
    store.set('chematic-draw/templates', 'not json');
    expect(loadUserTemplates(storage)).toEqual([]);
  });
});
