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

  it('drops a stored copy that is a day old or not a valid document', async () => {
    const key = 'chematic-draw/last-copy-v1';
    await copyStructure(molecule);
    const stored = JSON.parse(window.localStorage.getItem(key)!);
    window.localStorage.setItem(key, JSON.stringify({ ...stored, molecule: { atoms: [{ id: 'x' }], bonds: [] } }));
    // This tab still remembers its own copy, never the damaged one.
    expect(recallCopy('CO')).toEqual(moleculeForClipboard(molecule));
    expect(window.localStorage.getItem(key)).toBeNull();
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
    window.localStorage.setItem(key, JSON.stringify(stored));
    expect(recallCopy('CO')).toBeNull();
    expect(window.localStorage.getItem(key)).toBeNull();
    now.mockRestore();
  });
});
