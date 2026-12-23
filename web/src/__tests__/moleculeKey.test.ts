import { moleculeFingerprint, moleculeStructureKey } from '../renderer/lib/moleculeKey';
import type { MoleculeDto } from '../renderer/store/types';

const molecule = {
  atoms: [{ id: 1, element: 'C', x: 10, y: 20, charge: 0, atom_map: 7, hydrogen_count: 3, wildcard: false, selected: false }],
  bonds: [],
};

describe('moleculeStructureKey', () => {
  it('ignores coordinate and selection-only changes', () => {
    expect(moleculeStructureKey(molecule)).toBe(moleculeStructureKey({
      ...molecule,
      atoms: [{ ...molecule.atoms[0], x: 999, y: -999, selected: true }],
    }));
  });

  it('invalidates derived results for query-relevant atom and bond changes', () => {
    const base = moleculeStructureKey({
      ...molecule,
      atoms: [{ ...molecule.atoms[0], isotope: 13 }],
      bonds: [{ id: 1, from: 1, to: 1, order: 1, stereo: 0 }],
    });
    expect(moleculeStructureKey({
      ...molecule,
      atoms: [{ ...molecule.atoms[0], isotope: 14 }],
      bonds: [{ id: 1, from: 1, to: 1, order: 1, stereo: 1 }],
    })).not.toBe(base);
  });
});

const saved = {
  atoms: [
    { id: 1, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0, selected: true },
    { id: 2, element: 'O', x: 1.5, y: 0, charge: -1, atom_map: 0, display_label: 'O⁻' },
  ],
  bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 0, selected: false }],
  name: 'a "quoted" name',
  extra: undefined,
} as unknown as MoleculeDto;

const unselected = ({ selected: _selected, ...item }: { selected?: boolean }) => item;

describe('molecule serialization', () => {
  it('matches JSON of the molecule without its selection', () => {
    const expected = JSON.stringify({ ...saved, atoms: saved.atoms.map(unselected), bonds: saved.bonds.map(unselected) });
    expect(moleculeFingerprint(saved)).toBe(expected);
    // A second call reads the cache.
    expect(moleculeFingerprint(saved)).toBe(expected);
  });

  it('follows a moved atom in the fingerprint and not in the structure key', () => {
    const fingerprint = moleculeFingerprint(saved);
    const key = moleculeStructureKey(saved);
    const moved = { ...saved, atoms: [{ ...saved.atoms[0], x: 2 }, saved.atoms[1]] };
    expect(moleculeFingerprint(moved)).not.toBe(fingerprint);
    expect(moleculeStructureKey(moved)).toBe(key);
    const changed = { ...saved, atoms: [{ ...saved.atoms[0], element: 'N' }, saved.atoms[1]] };
    expect(moleculeStructureKey(changed)).not.toBe(key);
  });
});
