import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { StoichiometrySection } from '../renderer/components/sidebar/StoichiometrySection';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import { useMoleculeStore } from '../renderer/store/moleculeStore';

jest.mock('../renderer/lib/analysisWorkerClient', () => ({ runAnalysisInWorker: jest.fn() }));
// The setup file replaces the store; this test needs the real one.
jest.unmock('../renderer/store/moleculeStore');

const pieces = (count: number) => ({
  atoms: Array.from({ length: count }, (_, i) => ({ id: i, element: 'C', x: 400 + i * 200, y: 0, charge: 0, atom_map: 0 })),
  bonds: [],
  drawing: { texts: [], brackets: [], arrows: [{ id: 'a', x1: 80, y1: 0, x2: 280, y2: 0, kind: 'forward' as const }] },
});

describe('reagent table', () => {
  let running = 0;
  let most = 0;
  beforeEach(() => {
    running = 0;
    most = 0;
    (runAnalysisInWorker as jest.Mock).mockReset().mockImplementation(async () => {
      most = Math.max(most, ++running);
      await Promise.resolve();
      running -= 1;
      return { formula: 'CH4', molecular_weight: 16.04 };
    });
  });

  it('asks for one reagent at a time', async () => {
    useMoleculeStore.setState({ molecule: pieces(5) });
    render(<StoichiometrySection />);
    await waitFor(() => expect(screen.getAllByText('CH4')).toHaveLength(5));
    expect(most).toBe(1);
  });

  it('shows why there is no table for very many pieces', () => {
    useMoleculeStore.setState({ molecule: pieces(200) });
    render(<StoichiometrySection />);
    expect(screen.getByRole('status').textContent).toContain('200');
    expect(runAnalysisInWorker).not.toHaveBeenCalled();
  });
});
