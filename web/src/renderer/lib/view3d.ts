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
