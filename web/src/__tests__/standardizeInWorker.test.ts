jest.unmock('../renderer/store/moleculeStore');
jest.unmock('../renderer/store/uiStore');
import { standardizeInWorker } from '../renderer/lib/standardizeInWorker';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import type { MoleculeDto } from '../renderer/store/types';

jest.mock('../renderer/lib/analysisWorkerClient');

const molecule = (element: string) => ({ atoms: [{ id: 1, element, x: 0, y: 0, charge: 0, atom_map: 0 }], bonds: [] }) as MoleculeDto;

describe('standardizeInWorker', () => {
  it('applies the result to the drawing it was made from', async () => {
    const source = molecule('C');
    useMoleculeStore.getState().setMolecule(source);
    (runAnalysisInWorker as jest.Mock).mockResolvedValue(molecule('N'));
    await standardizeInWorker(useMoleculeStore.getState().molecule);
    expect(useMoleculeStore.getState().molecule.atoms[0].element).toBe('N');
  });

  it('drops the result when the drawing was edited meanwhile', async () => {
    useMoleculeStore.getState().setMolecule(molecule('C'));
    (runAnalysisInWorker as jest.Mock).mockImplementation(async () => {
      useMoleculeStore.getState().setMolecule(molecule('O'));
      return molecule('N');
    });
    await standardizeInWorker(useMoleculeStore.getState().molecule);
    expect(useMoleculeStore.getState().molecule.atoms[0].element).toBe('O');
  });
});
