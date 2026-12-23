import { bondChanges, describeBondChange } from '../renderer/lib/reactionSchemeUtils';
import type { MechanismStep, MoleculeDto } from '../renderer/store/types';

const atom = (id: number, element: string, map: number) => ({ id, element, x: 0, y: 0, charge: 0, atom_map: map });
const bond = (id: number, from: number, to: number, order: number) => ({ id, from, to, order, stereo: 0 });
const molecule = (atoms: MoleculeDto['atoms'], bonds: MoleculeDto['bonds']): MoleculeDto => ({ atoms, bonds });

it('lists bonds formed, broken and changed between mapped atoms', () => {
  const step = {
    reactants: [
      molecule([atom(0, 'C', 1), atom(1, 'O', 2), atom(2, 'Cl', 3)], [bond(0, 0, 1, 2), bond(1, 0, 2, 1)]),
      molecule([atom(0, 'N', 4), atom(1, 'C', 0)], [bond(0, 0, 1, 1)]),
    ],
    products: [molecule([atom(0, 'C', 1), atom(1, 'O', 2), atom(2, 'N', 4)], [bond(0, 0, 1, 1), bond(1, 0, 2, 1)])],
  } as unknown as MechanismStep;
  // Cl has no partner in the products, so its bond is not reported.
  expect(bondChanges(step).map((change) => describeBondChange(change, 'en'))).toEqual(['C1=O2 → C1–O2', 'C1–N4 formed']);
});

it('is empty without atom maps', () => {
  const step = { reactants: [molecule([atom(0, 'C', 0), atom(1, 'O', 0)], [bond(0, 0, 1, 1)])], products: [] } as unknown as MechanismStep;
  expect(bondChanges(step)).toEqual([]);
});
