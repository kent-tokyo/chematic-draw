import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Viewer3DPanel } from '../renderer/components/sidebar/Viewer3DPanel';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import { readStructure3d, structureFrom3d } from '../renderer/wasm/wasmBridge';
import { useUIStore } from '../renderer/store/uiStore';
import { connectedTo } from '../renderer/lib/view3d';

jest.unmock('../renderer/store/moleculeStore');
jest.unmock('../renderer/store/uiStore');
jest.mock('../renderer/lib/analysisWorkerClient');
jest.mock('../renderer/wasm/wasmBridge', () => ({
  readStructure3d: jest.fn(() => ({
    format: 'XYZ',
    atoms: [
      { element: 'C', x: 0, y: 0, z: 0, radius: 0.76 },
      { element: 'O', x: 1.4, y: 0, z: 0, radius: 0.66 },
    ],
  })),
  structureFrom3d: jest.fn(() => ({
    molecule: {
      atoms: [
        { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 },
        { id: 1, element: 'O', x: 40, y: 0, charge: 0, atom_map: 0 },
      ],
      bonds: [{ id: 0, from: 0, to: 1, order: 1, stereo: 0 }],
    },
    sources: [0, 1],
  })),
}));

it('draws an opened 3D file and can be undone', async () => {
  const before = useMoleculeStore.getState().molecule;
  render(<Viewer3DPanel />);
  const file = new File(['2'], 'methanol.xyz');
  file.text = () => Promise.resolve('2');
  await act(async () => {
    fireEvent.change(screen.getByTestId('viewer-3d-file'), { target: { files: [file] } });
  });
  fireEvent.click(screen.getByTestId('viewer-3d-draw-2d'));

  expect(structureFrom3d).toHaveBeenCalledTimes(1);
  expect(useMoleculeStore.getState().molecule.atoms.map((atom) => atom.element)).toEqual(['C', 'O']);
  act(() => useMoleculeStore.getState().undo());
  expect(useMoleculeStore.getState().molecule).toEqual(before);
});

it('measures picked atoms, draws only their piece and keeps the selection in step', async () => {
  // A bent chain of four atoms and one atom far from it.
  const atom = (element: string, x: number, y: number) => ({ element, x, y, z: 0, radius: 0.7 });
  (readStructure3d as jest.Mock).mockReturnValueOnce({
    format: 'XYZ',
    atoms: [atom('C', 0, 0), atom('C', 1.5, 0), atom('O', 2.2, 1.3), atom('H', 3.1, 1.3), atom('N', -6, -4)],
  });
  (structureFrom3d as jest.Mock).mockImplementation((atoms: { element: string; x: number; y: number }[]) => ({
    molecule: {
      atoms: atoms.map((a, id) => ({ id, element: a.element, x: a.x * 40, y: a.y * 40, charge: 0, atom_map: 0 })),
      bonds: [],
    },
    sources: atoms.map((_, i) => i),
  }));
  const arc = jest.fn();
  const gradient = { addColorStop: jest.fn() };
  const context = new Proxy({}, {
    get: (_target, name) => (name === 'arc' ? arc : name === 'createRadialGradient' ? () => gradient : jest.fn()),
    set: () => true,
  });
  const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);

  render(<Viewer3DPanel />);
  const file = new File(['5'], 'chain.xyz');
  file.text = () => Promise.resolve('5');
  await act(async () => {
    fireEvent.change(screen.getByTestId('viewer-3d-file'), { target: { files: [file] } });
  });
  const canvas = screen.getByTestId('viewer-3d-canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
  // Each atom is two circles, the ball and then its highlight.
  const points = arc.mock.calls.filter((_, i) => i % 2 === 0).map(([x, y]) => [x, y] as [number, number]);
  expect(points).toHaveLength(5);
  const click = ([clientX, clientY]: [number, number], shiftKey = false) => {
    fireEvent.mouseDown(canvas, { clientX, clientY });
    fireEvent.mouseUp(canvas, { clientX, clientY });
    fireEvent.click(canvas, { clientX, clientY, shiftKey });
  };
  // The atom that is leftmost on screen is the lone nitrogen.
  const [lone, ...chain] = [...points].sort((a, b) => a[0] - b[0]);
  click(chain[0]);
  click(chain[1], true);
  click(chain[2], true);
  expect(screen.getByTestId('viewer-3d-measure')).toHaveTextContent('Angle');
  click(chain[3], true);
  expect(screen.getByTestId('viewer-3d-measure')).toHaveTextContent('Dihedral');

  fireEvent.click(screen.getByTestId('viewer-3d-draw-2d'));
  const drawn = () => useMoleculeStore.getState().molecule.atoms;
  expect(drawn().map((a) => a.element)).toEqual(['C', 'C', 'O', 'H']);
  expect(useUIStore.getState().statusMessage).toBe('Drawn from the 3D structure (check the charges)');

  click(chain[0]);
  expect(drawn().filter((a) => a.selected)).toHaveLength(1);
  click(chain[1], true);
  expect(drawn().filter((a) => a.selected)).toHaveLength(2);
  click(lone, true); // not part of the drawing
  expect(drawn().filter((a) => a.selected)).toHaveLength(2);
  click([1, 1]);
  expect(drawn().filter((a) => a.selected)).toHaveLength(0);

  (structureFrom3d as jest.Mock).mockImplementationOnce(() => { throw new Error('A drawing takes 1 to 500 atoms'); });
  fireEvent.click(screen.getByTestId('viewer-3d-draw-2d'));
  expect(screen.getByText(/A drawing takes 1 to 500 atoms/)).toBeInTheDocument();
  getContext.mockRestore();
});

it('takes only the piece that holds the picked atom', () => {
  expect(connectedTo(3, [[0, 1], [2, 3], [3, 4]])).toEqual([2, 3, 4]);
});
