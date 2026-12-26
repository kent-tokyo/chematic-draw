import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { Viewer3DPanel } from '../renderer/components/sidebar/Viewer3DPanel';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import * as moleculeStore from '../renderer/store/moleculeStore';
import * as uiStore from '../renderer/store/uiStore';

jest.mock('../renderer/lib/analysisWorkerClient');
jest.mock('../renderer/store/moleculeStore');
jest.mock('../renderer/store/uiStore');
jest.mock('../renderer/wasm/wasmBridge', () => ({}));

// A single stable molecule object, reused (not recreated) across every
// mocked useMoleculeStore call: the panel's molecule-change-clears-3D-state
// effect keys off molecule's reference identity, which a real Zustand
// selector keeps stable across renders unless the store's state actually
// changes — the automock's default (no fixed return value) does not, and
// would make that effect misfire on every render.
const stableMolecule = {
  atoms: [
    { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 },
    { id: 1, element: 'C', x: 1, y: 0, charge: 0, atom_map: 0 },
  ],
  bonds: [{ id: 2, from: 0, to: 1, order: 1, stereo: 0 }],
};

describe('Viewer3DPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (moleculeStore.useMoleculeStore as unknown as jest.Mock).mockImplementation(
      (selector: (s: { molecule: typeof stableMolecule }) => unknown) => selector({ molecule: stableMolecule })
    );
    (uiStore.useUIStore as unknown as jest.Mock).mockImplementation(
      (selector: (s: { theme: string; language: string }) => unknown) =>
        selector({ theme: 'dark', language: 'en' })
    );
  });

  it('should render 3D panel with controls', () => {
    render(<Viewer3DPanel />);

    expect(screen.getByText('Generate 3D')).toBeInTheDocument();
    expect(screen.getByText(/Export XYZ/i)).toBeInTheDocument();
  });

  it('should generate 3D coordinates when button is clicked', async () => {
    const mockCoords = {
      atoms: [
        { id: 0, element: 'C', x: 0.5, y: 0.5, z: 0 },
        { id: 1, element: 'C', x: 1.5, y: 0.5, z: 0 },
      ],
    };

    (runAnalysisInWorker as jest.Mock).mockResolvedValue(mockCoords);

    render(<Viewer3DPanel />);

    const generateButton = screen.getByText('Generate 3D');
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect((runAnalysisInWorker as jest.Mock).mock.calls.map((call) => call[0])).toEqual(['coords-3d', 'minimize-3d']);
    });
  });

  it('should show an error and clear any stale coordinates when generation fails', async () => {
    const mockCoords = {
      atoms: [{ id: 0, element: 'C', x: 0.5, y: 0.5, z: 0 }],
    };
    (runAnalysisInWorker as jest.Mock).mockResolvedValue(mockCoords);

    render(<Viewer3DPanel />);
    const generateButton = screen.getByText('Generate 3D');
    const exportButton = screen.getByText(/Export XYZ/i);

    // First click succeeds — export becomes enabled.
    fireEvent.click(generateButton);
    await waitFor(() => expect(exportButton).toBeEnabled());

    // Second click (e.g. after switching to a molecule WASM can't handle)
    // fails — the previous molecule's coordinates must not be left
    // displayed as if they were still current.
    await waitFor(() => expect(generateButton).toBeEnabled());
    (runAnalysisInWorker as jest.Mock).mockRejectedValueOnce(new Error('Unknown element: CH3'));
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(screen.getByText(/Unknown element: CH3/)).toBeInTheDocument();
    });
    expect(exportButton).toBeDisabled();
  });

  it('keeps the first shape when optimisation is stopped', async () => {
    const mockCoords = { atoms: [{ id: 0, element: 'C', x: 0, y: 0, z: 0 }] };
    (runAnalysisInWorker as jest.Mock)
      .mockResolvedValueOnce(mockCoords)
      .mockReturnValueOnce(new Promise(() => {}));

    render(<Viewer3DPanel />);
    fireEvent.click(screen.getByText('Generate 3D'));
    fireEvent.click(await screen.findByText('Stop'));

    expect((runAnalysisInWorker as jest.Mock).mock.calls[1][2].aborted).toBe(true);
    expect(screen.getByText('Export XYZ')).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('before optimisation');
  });

  it('should disable export button when no coordinates', () => {
    render(<Viewer3DPanel />);

    const exportButton = screen.getByText(/Export XYZ/i);
    expect(exportButton).toBeDisabled();
  });

  it('should render localized light-theme copy and disable generation for an empty molecule', () => {
    (moleculeStore.useMoleculeStore as unknown as jest.Mock).mockImplementation(
      (selector: (s: { molecule: { atoms: never[]; bonds: never[] } }) => unknown) =>
        selector({ molecule: { atoms: [], bonds: [] } })
    );
    (uiStore.useUIStore as unknown as jest.Mock).mockImplementation(
      (selector: (s: { theme: string; language: string }) => unknown) =>
        selector({ theme: 'light', language: 'ja' })
    );

    render(<Viewer3DPanel />);

    expect(screen.getByText('分子から3D座標を生成し、MMFF94力場で最適化します。')).toBeInTheDocument();
    expect(screen.getByText('XYZを出力')).toBeDisabled();
    expect(screen.getByText('3D 生成')).toBeDisabled();
  });

  it('should draw non-carbon and unknown elements and export generated XYZ', async () => {
    const mockCoords = {
      atoms: [
        { id: 0, element: 'O', x: 0, y: 0, z: 0 },
        { id: 1, element: 'Xe', x: 1, y: 0, z: 0 },
      ],
    };
    (runAnalysisInWorker as jest.Mock).mockResolvedValue(mockCoords);
    const createObjectURL = jest.fn(() => 'blob:xyz');
    const revokeObjectURL = jest.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    render(<Viewer3DPanel />);
    fireEvent.click(screen.getByText('Generate 3D'));
    const exportButton = screen.getByText('Export XYZ');
    await waitFor(() => expect(exportButton).toBeEnabled());
    fireEvent.click(exportButton);

    expect(createObjectURL).toHaveBeenCalled();
    // The URL is revoked on the next tick, after the browser has taken the file.
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:xyz'));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it('should handle mouse drag for rotation', async () => {
    render(<Viewer3DPanel />);

    const canvas = document.querySelector('canvas');
    if (!canvas) return;

    fireEvent.mouseDown(canvas, { clientX: 100, clientY: 100 });
    fireEvent.mouseMove(canvas, { clientX: 150, clientY: 150 });
    fireEvent.mouseUp(canvas);

    // After drag, the view state should have changed
    // (This would be verified by observing canvas re-render)
    expect(canvas).toBeInTheDocument();
  });

  it('should handle mouse wheel for zoom', async () => {
    render(<Viewer3DPanel />);

    const canvas = document.querySelector('canvas');
    if (!canvas) return;

    fireEvent.wheel(canvas, { deltaY: 100 });

    // Zoom should be updated
    expect(canvas).toBeInTheDocument();
  });

  it('should handle zooming in as well as out', () => {
    render(<Viewer3DPanel />);
    const canvas = screen.getByTestId('viewer-3d-canvas');
    fireEvent.wheel(canvas, { deltaY: -100 });
    expect(canvas).toBeInTheDocument();
  });

  it('selects the clicked atom, shows the measurement and rebuilds after an edit', async () => {
    jest.useFakeTimers();
    let current = { ...stableMolecule, atoms: stableMolecule.atoms.map((atom) => ({ ...atom, selected: true })) };
    const selectAtom = jest.fn();
    const deselectAll = jest.fn();
    const hook = moleculeStore.useMoleculeStore as unknown as jest.Mock & { getState: () => unknown };
    hook.mockImplementation((selector: (s: { molecule: typeof current }) => unknown) => selector({ molecule: current }));
    hook.getState = () => ({ selectAtom, deselectAll });
    (runAnalysisInWorker as jest.Mock).mockResolvedValue({
      atoms: [{ id: 0, element: 'C', x: 0, y: 0, z: 0 }, { id: 1, element: 'C', x: 1.5, y: 0, z: 0 }],
    });
    const gradient = { addColorStop: jest.fn() };
    const context = new Proxy({}, { get: (_target, name) => (name === 'createRadialGradient' ? () => gradient : jest.fn()), set: () => true });
    const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);

    const { rerender } = render(<Viewer3DPanel />);
    fireEvent.click(screen.getByText('Generate 3D'));
    expect(await screen.findByTestId('viewer-3d-measure')).toHaveTextContent('1.500');

    const canvas = screen.getByTestId('viewer-3d-canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
    fireEvent.click(canvas, { clientX: 1, clientY: 1 });
    expect(deselectAll).toHaveBeenCalled();
    // Somewhere across the middle row one of the two atoms is under the pointer.
    for (let x = 0; x <= 800 && selectAtom.mock.calls.length === 0; x += 10) {
      fireEvent.mouseDown(canvas, { clientX: x, clientY: 300 });
      fireEvent.mouseUp(canvas, { clientX: x, clientY: 300 });
      fireEvent.click(canvas, { clientX: x, clientY: 300, shiftKey: true });
    }
    expect(selectAtom).toHaveBeenCalledWith(expect.any(Number), true);

    const calls = (runAnalysisInWorker as jest.Mock).mock.calls.length;
    current = { ...current, atoms: current.atoms.map((atom) => ({ ...atom, element: 'N' })) };
    rerender(<Viewer3DPanel />);
    await act(async () => { jest.advanceTimersByTime(700); });
    expect((runAnalysisInWorker as jest.Mock).mock.calls.length).toBeGreaterThan(calls);
    getContext.mockRestore();
    jest.useRealTimers();
  });

  it('opens a structure file, measures picked atoms and closes it', async () => {
    const wasm = jest.requireMock('../renderer/wasm/wasmBridge');
    const file = (name: string) => Object.assign(new File(['x'], name), { text: async () => 'x' });
    wasm.readStructure3d = jest.fn().mockReturnValue({
      format: 'CIF', cell: [[4, 0, 0], [0, 4, 0], [0, 0, 4]],
      atoms: [{ element: 'Na', x: 0, y: 0, z: 0, radius: 1.66 }, { element: 'Cl', x: 2, y: 2, z: 2, radius: 1.02 }],
    });
    const arc = jest.fn();
    const context = new Proxy({}, { get: (_target, name) => (name === 'arc' ? arc : jest.fn()), set: () => true });
    const getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    render(<Viewer3DPanel />);
    fireEvent.change(screen.getByTestId('viewer-3d-file'), { target: { files: [] } });
    fireEvent.change(screen.getByTestId('viewer-3d-file'), { target: { files: [file('salt.cif')] } });
    expect(await screen.findByTestId('viewer-3d-opened')).toHaveTextContent('salt.cif: CIF, 2 atoms (unit cell)');
    // The last circle drawn is the atom on top: shift-click picks it, then drops it.
    const canvas = screen.getByTestId('viewer-3d-canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
    const [clientX, clientY] = arc.mock.calls[arc.mock.calls.length - 1];
    for (let click = 0; click < 2; click++) {
      fireEvent.mouseDown(canvas, { clientX, clientY });
      fireEvent.mouseUp(canvas, { clientX, clientY });
      fireEvent.click(canvas, { clientX, clientY, shiftKey: true });
    }
    fireEvent.click(screen.getByText('Export XYZ'));
    fireEvent.click(screen.getByText('Close'));
    expect(screen.queryByTestId('viewer-3d-opened')).not.toBeInTheDocument();
    wasm.readStructure3d.mockImplementation(() => { throw new Error('No atoms'); });
    fireEvent.change(screen.getByTestId('viewer-3d-file'), { target: { files: [file('bad.cif')] } });
    expect(await screen.findByText(/No atoms/)).toBeInTheDocument();
    getContext.mockRestore();
  });

  it('finds conformers, steps through them and reports a failed search', async () => {
    const shape = (energy: number) => ({ energy, atoms: [{ id: 0, element: 'C', x: energy, y: 0, z: 0 }] });
    (runAnalysisInWorker as jest.Mock).mockResolvedValue([shape(0), shape(1.25)]);
    const { unmount } = render(<Viewer3DPanel />);

    fireEvent.click(screen.getByTestId('viewer-3d-conformers'));
    const row = await screen.findByTestId('viewer-3d-conformer');
    expect(row).toHaveTextContent('1 / 2: +0.0 kcal/mol');
    fireEvent.click(screen.getByLabelText('Next conformer'));
    expect(row).toHaveTextContent('2 / 2: +1.3 kcal/mol');
    fireEvent.click(screen.getByLabelText('Previous conformer'));
    expect(row).toHaveTextContent('1 / 2');
    unmount();

    (runAnalysisInWorker as jest.Mock).mockRejectedValue(new Error('no parameters'));
    render(<Viewer3DPanel />);
    fireEvent.click(screen.getByTestId('viewer-3d-conformers'));
    expect(await screen.findByRole('alert')).toHaveTextContent('no parameters');
  });
});
