import { copyStructure, recallCopy } from '../renderer/lib/structureClipboard';
import { moleculeForClipboard } from '../renderer/lib/clipboard';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';

jest.mock('../renderer/lib/analysisWorkerClient', () => ({ runAnalysisInWorker: jest.fn() }));

const molecule = {
  atoms: [
    { id: 1, element: 'C', x: 12, y: 34, charge: 0, atom_map: 0, selected: true },
    { id: 2, element: 'O', x: 52, y: 34, charge: 0, atom_map: 0, selected: true },
  ],
  bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 0, selected: true }],
  drawing: { texts: [{ id: 't1', x: 0, y: 0, text: 'methanol' }], arrows: [], brackets: [] },
};

describe('structure clipboard', () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  beforeEach(() => {
    window.localStorage.clear();
    Object.assign(navigator, { clipboard: { writeText } });
    (runAnalysisInWorker as jest.Mock).mockResolvedValue('CO');
  });

  it('keeps annotations when everything is selected', () => {
    expect(moleculeForClipboard(molecule).drawing?.texts).toHaveLength(1);
  });

  it('writes SMILES and restores the exact drawing for that text only', async () => {
    await expect(copyStructure(molecule)).resolves.toEqual({ image: false });
    expect(writeText).toHaveBeenCalledWith('CO');
    expect(recallCopy('CO')).toEqual(moleculeForClipboard(molecule));
    expect(recallCopy('CCO')).toBeNull();
  });
});
