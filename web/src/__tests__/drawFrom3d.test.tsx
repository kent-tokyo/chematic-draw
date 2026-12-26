import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Viewer3DPanel } from '../renderer/components/sidebar/Viewer3DPanel';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import { structureFrom3d } from '../renderer/wasm/wasmBridge';
import { connectedTo } from '../renderer/lib/view3d';

jest.unmock('../renderer/store/moleculeStore');
jest.unmock('../renderer/store/uiStore');
jest.mock('../renderer/lib/analysisWorkerClient');
jest.mock('../renderer/wasm/wasmBridge', () => ({
  readStructure3d: () => ({
    format: 'XYZ',
    atoms: [
      { element: 'C', x: 0, y: 0, z: 0, radius: 0.76 },
      { element: 'O', x: 1.4, y: 0, z: 0, radius: 0.66 },
    ],
  }),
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

it('takes only the piece that holds the picked atom', () => {
  expect(connectedTo(3, [[0, 1], [2, 3], [3, 4]])).toEqual([2, 3, 4]);
});
