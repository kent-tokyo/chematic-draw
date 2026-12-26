import { act, renderHook } from '@testing-library/react';
import { useReactionStepEditing } from '../renderer/hooks/useReactionStepEditing';
import { useReactionSchemeStore } from '../renderer/store/reactionSchemeStore';
import type { MechanismStep, MoleculeDto } from '../renderer/store/types';

jest.mock('../renderer/lib/analysisWorkerClient', () => ({
  // The engine's copy drops editor fields, as here.
  runAnalysisInWorker: async (_operation: string, _m: unknown, _s: unknown, _c: unknown, text: string) => {
    const sides = JSON.parse(text) as { reactants: MoleculeDto[]; products: MoleculeDto[] };
    const number = (molecules: MoleculeDto[]) => molecules.map((m) => ({ bonds: m.bonds, atoms: m.atoms.map((a, i) => ({ id: a.id, atom_map: i + 1 })) }));
    return { reactants: number(sides.reactants), products: number(sides.products) };
  },
}));

it('writes only the map numbers onto the drawn molecules', async () => {
  const molecule = { atoms: [{ id: 5, element: 'C', x: 1, y: 2, charge: 0, atom_map: 0 }], bonds: [] } as MoleculeDto;
  const step = { id: 's1', reactants: [molecule], products: [molecule] } as unknown as MechanismStep;
  const updateStep = jest.fn();
  useReactionSchemeStore.setState({ updateStep });
  const setStatus = jest.fn();
  const { result } = renderHook(() => useReactionStepEditing({ scheme: null, isJapanese: false, setStatus, agentDrafts: {}, setAgentDrafts: jest.fn(), setCoefficientDrafts: jest.fn(), setComponentIdDrafts: jest.fn() }));
  await act(async () => result.current.mapAtoms(step));
  expect(updateStep).toHaveBeenCalledWith('s1', {
    reactants: [{ ...molecule, atoms: [{ ...molecule.atoms[0], atom_map: 1 }] }],
    products: [{ ...molecule, atoms: [{ ...molecule.atoms[0], atom_map: 1 }] }],
  });
  expect(setStatus).toHaveBeenCalledWith('Atoms mapped (0 without a partner). Check the bond changes.');
});
