import { atomAt, measure } from '../renderer/lib/view3d';

const bond = (id: number, from: number, to: number) => ({ id, from, to, order: 1, stereo: 0 });
// A chain 7-8-9-10 with a right angle at 8 and a 90 degree twist about 8-9.
const points = new Map([[7, { x: 1, y: 0, z: 0 }], [8, { x: 0, y: 0, z: 0 }], [9, { x: 0, y: 1, z: 0 }], [10, { x: 0, y: 1, z: 1 }]]);
const bonds = [bond(1, 7, 8), bond(2, 9, 8), bond(3, 9, 10)];

describe('measure', () => {
  it('gives distance, angle and dihedral along the chain, in any selection order', () => {
    expect(measure([10, 8], bonds, points)).toEqual({ kind: 'distance', value: Math.SQRT2 });
    expect(measure([9, 7, 8], bonds, points)?.value).toBeCloseTo(90);
    expect(Math.abs(measure([10, 8, 7, 9], bonds, points)!.value)).toBeCloseTo(90);
  });

  it('gives nothing for atoms that are not a chain', () => {
    expect(measure([7, 9, 10], bonds, points)).toBeNull();
    expect(measure([7], bonds, points)).toBeNull();
    expect(measure([7, 99], bonds, points)).toBeNull();
  });

  it('picks the atom drawn on top', () => {
    expect(atomAt([{ id: 1, x: 0, y: 0, radius: 5 }, { id: 2, x: 1, y: 0, radius: 5 }], 0, 0)).toBe(2);
    expect(atomAt([{ id: 1, x: 0, y: 0, radius: 5 }], 20, 0)).toBeNull();
  });
});
