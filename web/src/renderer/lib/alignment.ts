/** Guides shown while an atom is dragged in line with another one. */
type Point = { x: number; y: number };

export interface Guides { x?: number; y?: number; }

/**
 * Moves `point` onto the column and row of the nearest other atom within
 * `reach`, and says which lines it is now on.
 */
export function snapToGuides(point: Point, others: readonly Point[], reach: number): { point: Point; guides: Guides } {
  const nearest = (value: number, of: (other: Point) => number) => others.reduce<number | undefined>((best, other) => {
    const distance = Math.abs(of(other) - value);
    return distance <= reach && (best === undefined || distance < Math.abs(best - value)) ? of(other) : best;
  }, undefined);
  const x = nearest(point.x, (other) => other.x);
  const y = nearest(point.y, (other) => other.y);
  return { point: { x: x ?? point.x, y: y ?? point.y }, guides: { ...(x !== undefined && { x }), ...(y !== undefined && { y }) } };
}
