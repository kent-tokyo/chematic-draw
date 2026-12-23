/**
 * @jest-environment node
 *
 * The drawing gestures, checked against the real engine: what a user draws
 * with bonds, rings and element keys must read back as the intended molecule.
 */
import { Tool } from '../renderer/store/types';
import type { MoleculeDto } from '../renderer/store/types';
import {
  bondLengthOf, clickBond, dragBond, freeBond, pasteInto, placeRing, sproutBond,
} from '../renderer/lib/drawing';
import { withDerivedLabels } from '../renderer/lib/atomLabel';

let wasm: any;
beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the generated nodejs build is CommonJS
  wasm = require('../renderer/wasm/pkg-node');
});

const EMPTY: MoleculeDto = { atoms: [], bonds: [] };
const single = { order: 1, stereo: 0 };
const double = { order: 2, stereo: 0 };
const origin = { point: { x: 0, y: 0 } };
const benzene = () => placeRing(EMPTY, origin, { sides: 6, aromatic: true });
const smiles = (molecule: MoleculeDto): string => wasm.to_canonical_smiles(molecule);
const reference = (text: string): string => wasm.to_canonical_smiles(wasm.parse_any(text));

/** A new atom on `from`, of the given element. */
function grow(molecule: MoleculeDto, from: number, element = 'C', order = 1) {
  return sproutBond(molecule, from, { order, stereo: 0 }, element);
}

function chain(length: number): MoleculeDto {
  let molecule = freeBond(EMPTY, { x: 0, y: 0 }, single);
  for (let i = 2; i < length; i++) molecule = grow(molecule, i).molecule;
  return molecule;
}

function aspirin(): MoleculeDto {
  let mol = benzene();
  const acid = grow(mol, 1);
  mol = grow(acid.molecule, acid.atomId, 'O', 2).molecule;
  mol = grow(mol, acid.atomId, 'O').molecule;
  const ester = grow(mol, 2, 'O');
  const carbonyl = grow(ester.molecule, ester.atomId);
  mol = grow(carbonyl.molecule, carbonyl.atomId, 'O', 2).molecule;
  return grow(mol, carbonyl.atomId).molecule;
}

describe('drawing ten molecules', () => {
  const cases: Array<[string, string, () => MoleculeDto]> = [
    ['ethane', 'CC', () => freeBond(EMPTY, { x: 0, y: 0 }, single)],
    ['butane', 'CCCC', () => chain(4)],
    ['ethanol', 'CCO', () => grow(chain(2), 2, 'O').molecule],
    ['acetic acid', 'CC(=O)O', () => grow(grow(chain(2), 2, 'O', 2).molecule, 2, 'O').molecule],
    ['toluene', 'Cc1ccccc1', () => grow(benzene(), 1).molecule],
    ['aniline', 'Nc1ccccc1', () => grow(benzene(), 4, 'N').molecule],
    ['naphthalene', 'c1ccc2ccccc2c1', () => {
      const mol = benzene();
      return placeRing(mol, { bondId: mol.bonds[0].id }, { sides: 6, aromatic: true });
    }],
    ['phenanthrene', 'c1ccc2c(c1)ccc1ccccc12', () => {
      let mol = benzene();
      mol = placeRing(mol, { bondId: mol.bonds[0].id }, { sides: 6, aromatic: true });
      // The bond of the second ring that makes an angular third ring.
      for (const bond of mol.bonds.slice(6)) {
        const next = placeRing(mol, { bondId: bond.id }, { sides: 6, aromatic: true });
        if (next.atoms.length === 14 && smiles(next) === reference('c1ccc2c(c1)ccc1ccccc12')) return next;
      }
      return mol;
    }],
    ['biphenyl', 'c1ccc(cc1)-c1ccccc1', () => {
      const bond = grow(benzene(), 1);
      return placeRing(bond.molecule, { atomId: bond.atomId }, { sides: 6, aromatic: true });
    }],
    ['aspirin', 'CC(=O)Oc1ccccc1C(=O)O', aspirin],
  ];

  it.each(cases)('%s', (_name, expected, draw) => {
    expect(smiles(draw())).toBe(reference(expected));
  });
});

describe('bond gestures', () => {
  it('draws a zigzag chain without overlapping atoms', () => {
    const mol = chain(6);
    const heights = mol.atoms.map((atom) => Math.round(atom.y));
    expect(new Set(heights).size).toBe(2);
    expect(new Set(mol.atoms.map((atom) => Math.round(atom.x))).size).toBe(6);
  });

  it('cycles the order with the single bond tool and sets it with the others', () => {
    let mol = freeBond(EMPTY, { x: 0, y: 0 }, single);
    const id = mol.bonds[0].id;
    mol = clickBond(mol, id, Tool.Bond_Single);
    expect(mol.bonds[0].order).toBe(2);
    mol = clickBond(mol, id, Tool.Bond_Single);
    expect(mol.bonds[0].order).toBe(3);
    mol = clickBond(mol, id, Tool.Bond_Single);
    expect(mol.bonds[0].order).toBe(1);
    expect(clickBond(mol, id, Tool.Bond_Triple).bonds[0].order).toBe(3);
  });

  it('turns a wedge around on a second click', () => {
    let mol = freeBond(EMPTY, { x: 0, y: 0 }, single);
    const { id, from, to } = mol.bonds[0];
    mol = clickBond(mol, id, Tool.Bond_Wedge);
    expect(mol.bonds[0]).toMatchObject({ from, to, stereo: 1 });
    mol = clickBond(mol, id, Tool.Bond_Wedge);
    expect(mol.bonds[0]).toMatchObject({ from: to, to: from, stereo: 1 });
    expect(clickBond(mol, id, Tool.Bond_Single).bonds[0]).toMatchObject({ order: 1, stereo: 0 });
  });

  it('drags to a new atom at a fixed length and angle, or joins one that is there', () => {
    const mol = chain(2);
    const dragged = dragBond(mol, 2, { x: 500, y: 3 }, double);
    const added = dragged.atoms[2];
    const from = dragged.atoms[1];
    expect(Math.hypot(added.x - from.x, added.y - from.y)).toBeCloseTo(bondLengthOf(mol));
    expect(added.y).toBeCloseTo(from.y);
    expect(dragged.bonds[1].order).toBe(2);
    expect(dragBond(dragged, 2, { x: added.x + 1, y: added.y }, single)).toBe(dragged);
  });
});

describe('rings', () => {
  it('fuses on the empty side of a bond and reuses atoms', () => {
    const mol = benzene();
    const fused = placeRing(mol, { bondId: mol.bonds[0].id }, { sides: 5, aromatic: false });
    expect(fused.atoms).toHaveLength(9);
    expect(fused.bonds).toHaveLength(10);
    const spots = new Set(fused.atoms.map((atom) => `${Math.round(atom.x)},${Math.round(atom.y)}`));
    expect(spots.size).toBe(9);
  });

  it('shares the clicked atom', () => {
    const ring = placeRing(chain(2), { atomId: 2 }, { sides: 6, aromatic: false });
    expect(smiles(ring)).toBe(reference('CC1CCCCC1'));
  });
});

describe('pasting', () => {
  it('adds to the drawing beside it, selected, with new ids', () => {
    const mol = chain(3);
    const pasted = pasteInto(mol, wasm.parse_any('c1ccccc1'));
    expect(pasted.atoms).toHaveLength(9);
    expect(new Set(pasted.atoms.map((atom) => atom.id)).size).toBe(9);
    const right = Math.max(...mol.atoms.map((atom) => atom.x));
    expect(pasted.atoms.filter((atom) => atom.selected).every((atom) => atom.x > right)).toBe(true);
    expect(reference(smiles(pasted))).toBe(reference(smiles(wasm.parse_any('CCC.c1ccccc1'))));
  });

  it('keeps the pasted document as it is on an empty canvas', () => {
    const pasted = wasm.parse_any('CCO');
    expect(pasteInto(EMPTY, pasted)).toBe(pasted);
  });

  it('keeps arrows, text and repeating units of both sides', () => {
    const drawing = { texts: [{ id: 't', x: 0, y: 0, text: 'a' }], arrows: [], brackets: [] };
    const base = { ...chain(2), drawing, sru: [{ id: 'sru-1', atoms: [1], label: 'n', connect: 'ht' as const }] };
    const pasted = pasteInto(base, { ...chain(2), drawing, sru: [{ id: 'sru-1', atoms: [2], label: 'm', connect: 'ht' as const }] });
    expect(pasted.drawing!.texts).toHaveLength(2);
    expect(new Set(pasted.drawing!.texts.map((item) => item.id)).size).toBe(2);
    expect(pasted.sru!.map((unit) => unit.id)).toEqual(['sru-1', 'sru-2']);
    expect(pasted.atoms.find((atom) => atom.id === pasted.sru![1].atoms[0])!.selected).toBe(true);
  });
});

describe('labels of drawn atoms', () => {
  const labels = (molecule: MoleculeDto) => withDerivedLabels(molecule).map((atom) => atom.display_label);

  it('hides bonded carbons and writes the hydrogens of other atoms', () => {
    expect(labels(grow(chain(2), 2, 'O').molecule)).toEqual(['', '', 'OH']);
    expect(labels(grow(chain(2), 2, 'N', 2).molecule)).toEqual(['', '', 'NH']);
    expect(labels({ atoms: [{ id: 1, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 }], bonds: [] })).toEqual(['CH4']);
  });

  it('drops the label of an opened file when the atom changes', () => {
    const ethanol: MoleculeDto = wasm.parse_any('CCO');
    const oxygen = ethanol.atoms.find((atom) => atom.element === 'O')!;
    expect(oxygen.display_label).toBe('OH');
    const ether = sproutBond(ethanol, oxygen.id, single).molecule;
    expect(labels(ether).filter((label) => label === 'O')).toHaveLength(1);
  });
});
