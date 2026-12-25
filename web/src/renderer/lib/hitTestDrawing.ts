import { MechanismArrow, MoleculeDto } from '../store/types';
import { calculateArrowPath, distanceToCurve } from './arrowGeometry';

export function hitTestDrawing(
  molecule: MoleculeDto,
  x: number,
  y: number,
  state: { offset: { x: number; y: number }; zoom: number }
): string | null {
  const drawing = molecule.drawing;
  if (!drawing) return null;
  const screen = (wx: number, wy: number) => ({ x: wx * state.zoom + state.offset.x, y: wy * state.zoom + state.offset.y });
  for (const item of drawing.texts) {
    const p = screen(item.x, item.y);
    if (Math.hypot(x - p.x, y - p.y) < 18) return item.id;
  }
  for (const item of [...drawing.arrows, ...drawing.brackets]) {
    const a = screen(item.x1, item.y1);
    const b = screen(item.x2, item.y2);
    const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length2));
    if (Math.hypot(x - (a.x + t * (b.x - a.x)), y - (a.y + t * (b.y - a.y))) < 10) return item.id;
  }
  return null;
}

/** The mechanism arrow under the pointer, if any. */
export function findClickedArrow(
  screenX: number,
  screenY: number,
  arrows: MechanismArrow[],
  molecule: MoleculeDto,
  canvasState: { offset: { x: number; y: number }; zoom: number }
): string | null {
  for (const arrow of arrows) {
    const path = calculateArrowPath(molecule, arrow, canvasState);
    if (path && distanceToCurve(screenX, screenY, path) < 10) {
      return arrow.id;
    }
  }
  return null;
}
