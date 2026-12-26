// test-setup.ts globally mocks this module (a narrow selector-only stub, no
// getState/selectAll) so component tests can render without a real
// store — opt back into the real implementation, since this test exercises
// the store's own logic, not a component that merely reads from it.
jest.unmock('../renderer/store/moleculeStore');
import { useMoleculeStore } from '../renderer/store/moleculeStore';

function draw(points: [number, number][], bonds: [number, number][] = []) {
  useMoleculeStore.setState({ molecule: {
    atoms: points.map(([x, y], index) => ({ id: index + 1, element: 'C', x, y, charge: 0, atom_map: 0 })),
    bonds: bonds.map(([from, to], index) => ({ id: index + 1, from, to, order: 1, stereo: 0 })),
  }, undoStack: [], redoStack: [] });
}

// Regression test for Ctrl+A: useKeyboard.ts used to preventDefault() and
// then do nothing (`// TODO: selectAll()`), so it silently swallowed the
// browser's native "select all" in every text input on the page while
// never actually selecting anything on the canvas. moleculeStore had no
// selectAll action at all — only per-atom/per-bond selectAtom/selectBond
// and a deselectAll that this mirrors.

describe('moleculeStore.selectAll', () => {
  it('marks every atom and bond as selected', () => {
    draw([[0, 0], [10, 0]], [[1, 2]]);

    useMoleculeStore.getState().selectAll();

    const state = useMoleculeStore.getState();
    expect(state.molecule.atoms.every((a) => a.selected)).toBe(true);
    expect(state.molecule.bonds.every((b) => b.selected)).toBe(true);
  });

  it('deselectAll clears a prior selectAll', () => {
    draw([[0, 0]]);
    useMoleculeStore.getState().selectAll();
    useMoleculeStore.getState().deselectAll();

    const state = useMoleculeStore.getState();
    expect(state.molecule.atoms.every((a) => !a.selected)).toBe(true);
  });

  it('selectRegion selects enclosed atoms and only their internal bonds', () => {
    useMoleculeStore.setState({ molecule: { atoms: [], bonds: [] }, undoStack: [], redoStack: [] });
    draw([[10, 10], [30, 10], [80, 10]], [[1, 2], [2, 3]]);
    const [first, second] = [1, 2];

    useMoleculeStore.getState().selectRegion(
      { left: 0, top: 0, right: 50, bottom: 50 },
      { offset: { x: 0, y: 0 }, zoom: 1 },
      false,
    );

    const state = useMoleculeStore.getState();
    expect(state.molecule.atoms.filter((atom) => atom.selected).map((atom) => atom.id)).toEqual([first, second]);
    expect(state.molecule.bonds.filter((bond) => bond.selected).map((bond) => [bond.from, bond.to])).toEqual([[first, second]]);
  });

  it('moves several atoms in one store update', () => {
    useMoleculeStore.setState({ molecule: { atoms: [
      { id: 1, element: 'C', x: 1, y: 2, charge: 0, atom_map: 0 },
      { id: 2, element: 'O', x: 10, y: 20, charge: 0, atom_map: 0 },
      { id: 3, element: 'N', x: 5, y: 5, charge: 0, atom_map: 0 },
    ], bonds: [] } });
    let updates = 0;
    const unsubscribe = useMoleculeStore.subscribe(() => { updates += 1; });
    useMoleculeStore.getState().moveAtoms([{ id: 1, x: 3, y: 4 }, { id: 3, x: 7, y: 8 }]);
    unsubscribe();
    expect(updates).toBe(1);
    expect(useMoleculeStore.getState().molecule.atoms.map(({ x, y }) => [x, y])).toEqual([[3, 4], [10, 20], [7, 8]]);
  });
});
