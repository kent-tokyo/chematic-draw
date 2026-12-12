import { confirmBrowserExport } from '../lib/confirmExport';
import type { MoleculeDto } from '../renderer/store/types';

test.each(['mol', 'sdf'] as const)('%s rejects a structure that exceeds the V2000 atom or bond limit', (format) => {
  const alert = jest.spyOn(window, 'alert').mockImplementation(() => {});
  const atom = { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 };
  const bond = { id: 0, from: 0, to: 1, order: 1, stereo: 0 };
  const tooManyAtoms: MoleculeDto = { atoms: Array.from({ length: 1000 }, (_, id) => ({ ...atom, id })), bonds: [] };
  const tooManyBonds: MoleculeDto = { atoms: [atom], bonds: Array.from({ length: 1000 }, (_, id) => ({ ...bond, id })) };
  expect(confirmBrowserExport(tooManyAtoms, format, 'en')).toBe(false);
  expect(confirmBrowserExport(tooManyBonds, format, 'en')).toBe(false);
  expect(alert).toHaveBeenCalledTimes(2);
  expect(alert).toHaveBeenCalledWith(expect.stringContaining('MOL V3000'));
  alert.mockRestore();
});
