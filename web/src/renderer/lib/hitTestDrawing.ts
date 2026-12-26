import { PAGE_TEXT_SIZE, textWidth } from './pageObjects';
import { shapePaths } from './shapes';
import { bondLengthOf } from './drawing';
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
  // A text is hit anywhere over its words; its anchor is the start of the first baseline.
  for (const item of drawing.texts) {
    const p = screen(item.x, item.y);
    const lines = item.text.split('\n');
    const width = Math.max(...lines.map(textWidth)) * state.zoom;
    const size = PAGE_TEXT_SIZE * state.zoom;
    if (x >= p.x - 6 && x <= p.x + width + 6 && y >= p.y - size - 4 && y <= p.y + (lines.length - 1) * size * 1.25 + 6) return item.id;
  }
  for (const item of [...drawing.arrows, ...drawing.brackets]) {
    const a = screen(item.x1, item.y1);
    const b = screen(item.x2, item.y2);
    const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length2));
    if (Math.hypot(x - (a.x + t * (b.x - a.x)), y - (a.y + t * (b.y - a.y))) < 10) return item.id;
  }
  // A shape is hit on its outline, so that what lies inside it stays clickable.
  const length = bondLengthOf(molecule);
  for (const item of drawing.shapes ?? []) {
    const hit = shapePaths(item, length).some((path) => {
      const points = path.points.map(([px, py]) => screen(px, py));
      const count = path.closed ? points.length : points.length - 1;
      return Array.from({ length: count }, (_, i) => [points[i], points[(i + 1) % points.length]]).some(([a, b]) => {
        const length2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / length2));
        return Math.hypot(x - (a.x + t * (b.x - a.x)), y - (a.y + t * (b.y - a.y))) < 8;
      });
    });
    if (hit) return item.id;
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
