/**
 * Lines, boxes, ellipses, arcs and orbitals as paths, so that the canvas and
 * every figure draw them from the same points.
 */
import type { DrawingShape } from '../../../../packages/chematic-contract/src/index';

export interface PagePath {
  points: [number, number][];
  closed?: boolean;
  color?: string;
  /** Painted inside, at this opacity; no outline is left out by it. */
  fill?: number;
  dashed?: boolean;
  bold?: boolean;
}

type Point = [number, number];

/** A point of the shape's own frame: `u` along the axis from (x1, y1), `v` across. */
function frame(item: DrawingShape): { at: (u: number, v: number) => Point; length: number } {
  const length = Math.hypot(item.x2 - item.x1, item.y2 - item.y1);
  const [ux, uy] = length ? [(item.x2 - item.x1) / length, (item.y2 - item.y1) / length] : [1, 0];
  return { length, at: (u, v) => [item.x1 + ux * u - uy * v, item.y1 + uy * u + ux * v] };
}

const around = (steps: number, point: (angle: number) => Point): Point[] =>
  Array.from({ length: steps }, (_, i) => point((i / steps) * 2 * Math.PI));

/** A wave laid along a path. */
function waved(points: Point[], size: number): Point[] {
  const out: Point[] = [points[0]];
  let phase = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.round(length / (size / 8)));
    for (let step = 1; step <= steps; step++) {
      phase += length / steps / size;
      const off = Math.sin(phase * 2 * Math.PI) * size * 0.3;
      const t = step / steps;
      const [nx, ny] = length ? [-(b[1] - a[1]) / length, (b[0] - a[0]) / length] : [0, 0];
      out.push([a[0] + (b[0] - a[0]) * t + nx * off, a[1] + (b[1] - a[1]) * t + ny * off]);
    }
  }
  return out;
}

/** One lobe from the centre towards `direction` (radians in the shape's frame). */
function lobe(item: DrawingShape, direction: number, reach: number, width: number): Point[] {
  const { at, length } = frame(item);
  const [cos, sin] = [Math.cos(direction), Math.sin(direction)];
  return around(48, (angle) => {
    // A teardrop with its point at the centre.
    const t = angle / (2 * Math.PI);
    const u = Math.sin(t * Math.PI) * reach * length;
    const v = Math.sin(t * 2 * Math.PI) * Math.sin(t * Math.PI) * width * length * 0.65;
    return at(u * cos - v * sin, u * sin + v * cos);
  });
}

function orbital(item: DrawingShape): PagePath[] {
  const { at, length } = frame(item);
  const type = item.orbital ?? 's';
  const base = { closed: true, color: item.color } as const;
  const tint = item.fill === 'filled' ? 1 : item.fill === 'shaded' ? 0.35 : undefined;
  const path = (points: Point[], fill: number | undefined = tint): PagePath => ({ ...base, points, fill });
  // The two phases of an orbital are told apart by one of them being painted.
  const painted = tint ?? 0.35;
  const circle = (radius: number) => around(48, (a) => at(radius * Math.cos(a), radius * Math.sin(a)));
  switch (type) {
    case 's': return [path(circle(length))];
    case 'oval': return [path(around(48, (a) => at((length / 2) * (1 + Math.cos(a)), (length / 4) * Math.sin(a))))];
    case 'lobe': return [path(lobe(item, 0, 1, 0.8))];
    case 'p': return [path(lobe(item, 0, 1, 0.8), painted), path(lobe(item, Math.PI, 1, 0.8), undefined)];
    case 'hybridPlus':
    case 'hybridMinus': return [path(lobe(item, 0, 1, 0.9), type === 'hybridPlus' ? painted : undefined), path(lobe(item, Math.PI, 0.4, 0.5), type === 'hybridPlus' ? undefined : painted)];
    case 'dz2Plus':
    case 'dz2Minus': return [
      path(lobe(item, 0, 1, 0.6), type === 'dz2Plus' ? painted : undefined),
      path(lobe(item, Math.PI, 1, 0.6), type === 'dz2Plus' ? painted : undefined),
      path(around(48, (a) => at((length / 4) * Math.cos(a), (length / 2) * Math.sin(a))), type === 'dz2Plus' ? undefined : painted),
    ];
    case 'dxy': return [0, 1, 2, 3].map((i) => path(lobe(item, (i * Math.PI) / 2, 1, 0.6), i % 2 === 0 ? painted : undefined));
  }
}

/** The arc of an `arc` shape as points; a straight line when it does not bend. */
function arcPoints(item: DrawingShape): Point[] {
  const chord = Math.hypot(item.x2 - item.x1, item.y2 - item.y1);
  const sweep = ((item.sweep ?? 90) * Math.PI) / 180;
  if (chord === 0 || Math.abs(sweep) < 0.01 || Math.abs(sweep) >= 2 * Math.PI) return [[item.x1, item.y1], [item.x2, item.y2]];
  const height = ((chord / 2) * Math.cos(sweep / 2)) / Math.sin(sweep / 2);
  const x = (item.x1 + item.x2) / 2 - ((item.y2 - item.y1) / chord) * height;
  const y = (item.y1 + item.y2) / 2 + ((item.x2 - item.x1) / chord) * height;
  const radius = Math.hypot(item.x1 - x, item.y1 - y);
  const from = Math.atan2(item.y1 - y, item.x1 - x);
  const steps = Math.max(8, Math.ceil(Math.abs(sweep) * 12));
  return Array.from({ length: steps + 1 }, (_, i) => [x + radius * Math.cos(from + (sweep * i) / steps), y + radius * Math.sin(from + (sweep * i) / steps)]);
}

export function shapePaths(item: DrawingShape, bondLength: number): PagePath[] {
  if (item.kind === 'orbital') return orbital(item);
  const [left, right] = [Math.min(item.x1, item.x2), Math.max(item.x1, item.x2)];
  const [top, bottom] = [Math.min(item.y1, item.y2), Math.max(item.y1, item.y2)];
  const closed = item.kind === 'rectangle' || item.kind === 'ellipse';
  const outline: Point[] = item.kind === 'line' ? [[item.x1, item.y1], [item.x2, item.y2]]
    : item.kind === 'arc' ? arcPoints(item)
      : item.kind === 'rectangle' ? [[left, top], [right, top], [right, bottom], [left, bottom]]
        : around(64, (a) => [(left + right) / 2 + ((right - left) / 2) * Math.cos(a), (top + bottom) / 2 + ((bottom - top) / 2) * Math.sin(a)]);
  const points = item.line === 'wavy' ? waved(closed ? [...outline, outline[0]] : outline, bondLength * 0.2) : outline;
  const path: PagePath = {
    points,
    closed,
    color: item.color,
    fill: closed && item.fill ? (item.fill === 'filled' ? 1 : 0.35) : undefined,
    dashed: item.line === 'dashed',
    bold: item.line === 'bold',
  };
  if (!item.shadow || !closed) return [path];
  const drop = bondLength * 0.1;
  return [{ points: outline.map(([x, y]) => [x + drop, y + drop]), closed, color: '#999999', bold: true }, path];
}
