import type { BondDto } from '../store/types';

type Point3 = { x: number; y: number; z: number };

const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point3, b: Point3) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point3, b: Point3): Point3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const length = (a: Point3) => Math.hypot(a.x, a.y, a.z);
const degrees = (radians: number) => (radians * 180) / Math.PI;

/** The atoms in the order a chain of bonds visits them, or null if they are not one chain. */
function chain(ids: number[], bonds: readonly BondDto[]): number[] | null {
  const next = (id: number) => ids.filter((other) => bonds.some((bond) => (bond.from === id && bond.to === other) || (bond.to === id && bond.from === other)));
  const ends = ids.filter((id) => next(id).length === 1);
  if (ends.length !== 2 || ids.some((id) => next(id).length > 2)) return null;
  const path = [ends[0]];
  while (path.length < ids.length) {
    const step = next(path[path.length - 1]).find((id) => !path.includes(id));
    if (step === undefined) return null;
    path.push(step);
  }
  return path;
}

/**
 * What the selected atoms measure in 3D: a distance for two, the angle along a
 * chain of three, the dihedral along a chain of four. `points` maps atom id to
 * its position.
 */
export function measure(selected: number[], bonds: readonly BondDto[], points: ReadonlyMap<number, Point3>): { kind: 'distance' | 'angle' | 'dihedral'; value: number } | null {
  if (selected.some((id) => !points.has(id))) return null;
  const at = (id: number) => points.get(id)!;
  if (selected.length === 2) return { kind: 'distance', value: length(sub(at(selected[0]), at(selected[1]))) };
  if (selected.length !== 3 && selected.length !== 4) return null;
  const path = chain(selected, bonds);
  if (!path) return null;
  const [a, b, c, d] = path.map(at);
  if (path.length === 3) {
    const u = sub(a, b);
    const v = sub(c, b);
    return { kind: 'angle', value: degrees(Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (length(u) * length(v)))))) };
  }
  const b1 = sub(b, a);
  const b2 = sub(c, b);
  const b3 = sub(d, c);
  const n1 = cross(b1, b2);
  const n2 = cross(b2, b3);
  return { kind: 'dihedral', value: degrees(Math.atan2(length(b2) * dot(b1, n2), dot(n1, n2))) };
}

/** The atom drawn on top under a point; `drawn` is ordered back to front. */
export function atomAt(drawn: ReadonlyArray<{ id: number; x: number; y: number; radius: number }>, x: number, y: number): number | null {
  for (let i = drawn.length - 1; i >= 0; i--) {
    if (Math.hypot(drawn[i].x - x, drawn[i].y - y) <= drawn[i].radius + 3) return drawn[i].id;
  }
  return null;
}

/** A structure read from a file with its own 3D coordinates. */
export interface Structure3d {
  format: string;
  atoms: Array<Point3 & { element: string; radius: number }>;
  /** The unit cell's edge vectors, for a crystal. */
  cell: [number, number, number][] | null;
}

/** The pairs of atoms that sit within bonding distance (1.25 × their covalent radii). */
export function inferBonds(atoms: ReadonlyArray<Point3 & { radius: number }>): [number, number][] {
  // Sorted along x, an atom only needs comparing with the ones a bond length ahead.
  const order = atoms.map((_, i) => i).sort((a, b) => atoms[a].x - atoms[b].x);
  const reach = 2.5 * atoms.reduce((max, atom) => Math.max(max, atom.radius), 0);
  const bonds: [number, number][] = [];
  for (let i = 0; i < order.length; i++) {
    const a = atoms[order[i]];
    for (let j = i + 1; j < order.length && atoms[order[j]].x - a.x <= reach; j++) {
      const b = atoms[order[j]];
      const distance = length(sub(a, b));
      if (distance > 0.4 && distance <= (a.radius + b.radius) * 1.25) bonds.push([order[i], order[j]]);
    }
  }
  return bonds;
}

/** The twelve edges of a unit cell that starts at the origin. */
export function cellEdges(cell: ReadonlyArray<readonly [number, number, number]>): [Point3, Point3][] {
  const corner = (bits: number): Point3 => {
    const [x, y, z] = [0, 1, 2].map((axis) => cell.reduce((sum, vector, i) => sum + (bits & (1 << i) ? vector[axis] : 0), 0));
    return { x, y, z };
  };
  return [0, 1, 2, 3, 4, 5, 6, 7].flatMap((bits) => [1, 2, 4].filter((edge) => !(bits & edge))
    .map((edge): [Point3, Point3] => [corner(bits), corner(bits | edge)]));
}

/** The atoms joined to `start` by bonds, `start` included, in file order. */
export function connectedTo(start: number, bonds: [number, number][]): number[] {
  const reached = new Set([start]);
  const near = new Map<number, number[]>();
  for (const [a, b] of bonds) {
    near.set(a, [...(near.get(a) ?? []), b]);
    near.set(b, [...(near.get(b) ?? []), a]);
  }
  for (const at of reached) for (const next of near.get(at) ?? []) reached.add(next);
  return [...reached].sort((a, b) => a - b);
}
