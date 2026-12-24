import { MoleculeDto } from '../store/types';
import type { CanvasState } from '../../../../packages/chematic-contract/src/index';
export type { HitResult } from '../../../../packages/chematic-contract/src/index';

const SNAP_THRESHOLD = 10;

/** ID lookup per atoms array. The store never mutates an array in place. */
const atomIndexCache = new WeakMap<MoleculeDto['atoms'], Map<number, MoleculeDto['atoms'][number]>>();

function atomIndex(atoms: MoleculeDto['atoms']) {
  let index = atomIndexCache.get(atoms);
  if (!index) {
    index = new Map(atoms.map((atom) => [atom.id, atom]));
    atomIndexCache.set(atoms, index);
  }
  return index;
}

/**
 * Pick radius in screen pixels. Atoms drawn larger when zoomed in get a
 * matching, capped target. Fingers cover more than a mouse pointer, but the
 * touch target shrinks when zoomed out so that bonds stay selectable.
 */
export function snapRadius(zoom: number, pointerType?: string): number {
  const mouse = Math.min(SNAP_THRESHOLD * Math.max(1, zoom), 16);
  if (pointerType !== 'touch') return mouse;
  return Math.max(mouse, Math.min(20, 20 * zoom));
}

/**
 * Find the atom nearest to the given screen coordinates, within the radius.
 */
export function hitTestAtom(
  molecule: MoleculeDto,
  screenX: number,
  screenY: number,
  state: Pick<CanvasState, 'offset' | 'zoom'>,
  radius: number = snapRadius(state.zoom)
): number | null {
  // Compare in molecule coordinates, so each atom needs no transform.
  const px = (screenX - state.offset.x) / state.zoom;
  const py = (screenY - state.offset.y) / state.zoom;
  const reach = radius / state.zoom;
  let best = reach * reach;
  let found: number | null = null;
  for (const atom of molecule.atoms) {
    const dx = atom.x - px;
    const dy = atom.y - py;
    const distSq = dx * dx + dy * dy;
    if (distSq < best || (found === null && distSq === best)) {
      best = distSq;
      found = atom.id;
    }
  }
  return found;
}

/**
 * Find the bond nearest to the given screen coordinates, within the radius.
 */
export function hitTestBond(
  molecule: MoleculeDto,
  screenX: number,
  screenY: number,
  state: Pick<CanvasState, 'offset' | 'zoom'>,
  radius: number = snapRadius(state.zoom)
): number | null {
  const atomById = atomIndex(molecule.atoms);
  const px = (screenX - state.offset.x) / state.zoom;
  const py = (screenY - state.offset.y) / state.zoom;
  const reach = radius / state.zoom;
  let best = reach;
  let found: number | null = null;
  for (const bond of molecule.bonds) {
    const from = atomById.get(bond.from);
    const to = atomById.get(bond.to);
    if (!from || !to) continue;
    // Cheap bounding-box rejection before the segment distance.
    if (
      px < Math.min(from.x, to.x) - best || px > Math.max(from.x, to.x) + best ||
      py < Math.min(from.y, to.y) - best || py > Math.max(from.y, to.y) + best
    ) continue;

    const dist = pointToSegmentDistance(px, py, from.x, from.y, to.x, to.y);
    if (dist < best || (found === null && dist === best)) {
      best = dist;
      found = bond.id;
    }
  }
  return found;
}

/**
 * Distance from point (px, py) to line segment (x1, y1)-(x2, y2).
 */
export function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) {
    return Math.hypot(px - x1, py - y1);
  }

  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const nearX = x1 + t * dx;
  const nearY = y1 + t * dy;

  return Math.hypot(px - nearX, py - nearY);
}

/** Even-odd test of a point against a closed freehand outline. */
export function insidePolygon(x: number, y: number, outline: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[j];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
