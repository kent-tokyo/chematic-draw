import { hitTestAtom, hitTestBond, snapRadius } from '../renderer/lib/geometry';
import type { MoleculeDto } from '../renderer/store/types';

const view = { offset: { x: 0, y: 0 }, zoom: 1 };

function molecule(points: Array<[number, number]>, bonds: Array<[number, number]> = []): MoleculeDto {
  return {
    atoms: points.map(([x, y], id) => ({ id, element: 'C', x, y, charge: 0, atom_map: 0 })),
    bonds: bonds.map(([from, to], id) => ({ id, from, to, order: 1, stereo: 0 })),
  };
}

describe('hit testing in crowded structures', () => {
  it('picks the nearest atom whatever the array order (64 cases)', () => {
    let correct = 0;
    let total = 0;
    for (let spacing = 11; spacing <= 18; spacing += 1) {
      for (const reversed of [false, true]) {
        const points: Array<[number, number]> = [[0, 0], [spacing, 0]];
        if (reversed) points.reverse();
        const mol = molecule(points);
        // Click 6 and 8 px from one atom, inside both radii where possible.
        for (const near of [0, spacing]) {
          for (const step of [3, 5]) {
            const x = near === 0 ? step : spacing - step;
            const expected = mol.atoms.find((atom) => atom.x === near)!.id;
            total += 1;
            if (hitTestAtom(mol, x, 0, view) === expected) correct += 1;
          }
        }
      }
    }
    expect([correct, total]).toEqual([64, 64]);
  });

  it('picks the nearest bond', () => {
    const mol = molecule([[0, 0], [60, 0], [0, 8], [60, 8]], [[0, 1], [2, 3]]);
    expect(hitTestBond(mol, 30, 6, view)).toBe(1);
    expect(hitTestBond(mol, 30, 2, view)).toBe(0);
    expect(hitTestBond(mol, 30, 40, view)).toBeNull();
  });

  it('keeps the radius in screen pixels across pan and zoom', () => {
    const mol = molecule([[100, 100]]);
    const zoomed = { offset: { x: 5, y: -5 }, zoom: 0.5 };
    expect(hitTestAtom(mol, 55 + 10, 45, zoomed)).toBe(0);
    expect(hitTestAtom(mol, 55 + 10.5, 45, zoomed)).toBeNull();
  });

  it('gives touch a larger target without covering whole bonds when zoomed out', () => {
    expect(snapRadius(1, 'mouse')).toBe(10);
    expect(snapRadius(1, 'touch')).toBe(20);
    expect(snapRadius(0.5, 'touch')).toBe(10);
    expect(snapRadius(4, 'mouse')).toBe(16);
  });

  it('sees atoms moved by a new atoms array', () => {
    const before = molecule([[0, 0], [60, 0]], [[0, 1]]);
    expect(hitTestBond(before, 30, 0, view)).toBe(0);
    const after = { ...before, atoms: before.atoms.map((atom) => ({ ...atom, y: atom.y + 100 })) };
    expect(hitTestBond(after, 30, 0, view)).toBeNull();
    expect(hitTestBond(after, 30, 100, view)).toBe(0);
  });
});
