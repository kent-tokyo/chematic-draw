/**
 * The editing operations against their Lean model (formal/lean), which proves
 * that they keep the molecule well formed, that undo and redo are inverses and
 * that rotating and flipping keep the drawn stereochemistry. The fixture holds
 * the model's answers; `formal/lean/run.sh` rewrites and checks it.
 */
jest.unmock('../renderer/store/moleculeStore');

import { flipSelectedAtoms, rotateSelectedAtoms } from '../renderer/lib/selectionTransforms';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import { addAtom, addBond, removeAtom, removeBond } from '../../../packages/chematic-contract/src/index';
import cases from './fixtures/editorModel.json';

type Op = (string | number)[];
interface State { atoms: number[][]; bonds: number[][]; undo: number; redo: number }

function apply([name, ...args]: Op): void {
  const store = useMoleculeStore.getState();
  const [a, b, c] = args as number[];
  if (name === 'undo') { store.undo(); return; }
  if (name === 'redo') { store.redo(); return; }
  if (name === 'select') { store.selectAtom(a, true); return; }
  // The model counts every operation as a step, also one that changes nothing.
  store.pushUndo();
  const { molecule } = store;
  if (name === 'addAtom') store.setMolecule(addAtom(molecule, { element: 'C', x: a, y: b }));
  else if (name === 'addBond') store.setMolecule(addBond(molecule, { from: a, to: b, stereo: c }));
  else if (name === 'removeAtom') store.setMolecule(removeAtom(molecule, a));
  else if (name === 'removeBond') store.setMolecule(removeBond(molecule, a));
  else if (name === 'rotate') store.setMolecule(rotateSelectedAtoms(molecule));
  else if (name === 'flip') store.setMolecule(flipSelectedAtoms(molecule, a === 1 ? 'horizontal' : 'vertical'));
  else throw new Error(`unknown operation ${name}`);
}

function state(): State {
  const { molecule, undoStack, redoStack } = useMoleculeStore.getState();
  return {
    // `+ 0` turns the -0 of a mirrored zero into 0.
    atoms: molecule.atoms.map((atom) => [atom.id, atom.x + 0, atom.y + 0, atom.selected ? 1 : 0]),
    bonds: molecule.bonds.map((bond) => [bond.id, bond.from, bond.to, bond.stereo]),
    undo: undoStack.length,
    redo: redoStack.length,
  };
}

describe('editing operations match the Lean model', () => {
  it.each((cases as unknown as { ops: Op[]; states: [number, State][] }[]).map((c, index) => [index, c] as const))('sequence %i', (_, { ops, states }) => {
    useMoleculeStore.getState().clear();
    const expected = new Map(states);
    ops.forEach((op, index) => {
      apply(op);
      const want = expected.get(index + 1);
      if (want) expect(state()).toEqual(want);
    });
  });
});
