/**
 * Text, arrows and brackets on the page: they are selected and moved with the
 * atoms, and are drawn the same way on the canvas and in figures.
 */
import { SHAPE_KINDS } from '../../../../packages/chematic-contract/src/index';
import type { DrawingArrow, DrawingBracket, DrawingShape, DrawingText, DrawingTextRun, MoleculeDrawing } from '../../../../packages/chematic-contract/src/index';
import type { MoleculeDto } from '../store/types';
import { bondLengthOf } from './drawing';
import { shapePaths, type PagePath } from './shapes';

type Point = { x: number; y: number };
type Item = DrawingText | DrawingArrow | DrawingBracket | DrawingShape;
export interface PagePrimitives {
  lines: [number, number, number, number][];
  polygons: [number, number][][];
  /** A line of text; `spans` when its parts differ. */
  texts: { x: number; y: number; text: string; size: number; spans?: DrawingTextRun[] }[];
  paths: PagePath[];
}

export const isShape = (item: Item): item is DrawingShape => 'kind' in item && (SHAPE_KINDS as readonly string[]).includes(item.kind);

/** Same size as the atom labels. */
export const PAGE_TEXT_SIZE = 12;
const LINE_HEIGHT = PAGE_TEXT_SIZE * 1.25;

export const itemsOf = (drawing: MoleculeDrawing): Item[] => [...drawing.texts, ...drawing.arrows, ...drawing.brackets, ...(drawing.shapes ?? [])];

function mapItems(drawing: MoleculeDrawing, map: <T extends Item>(item: T) => T): MoleculeDrawing {
  return { texts: drawing.texts.map(map), arrows: drawing.arrows.map(map), brackets: drawing.brackets.map(map), ...(drawing.shapes && { shapes: drawing.shapes.map(map) }) };
}

export function filterDrawing(drawing: MoleculeDrawing, keep: (item: Item) => boolean): MoleculeDrawing {
  return { texts: drawing.texts.filter(keep), arrows: drawing.arrows.filter(keep), brackets: drawing.brackets.filter(keep), ...(drawing.shapes && { shapes: drawing.shapes.filter(keep) }) };
}

export function selectedItems(molecule: MoleculeDto): Item[] {
  return molecule.drawing ? itemsOf(molecule.drawing).filter((item) => item.selected) : [];
}

/** Selects exactly the items `selected` says; the rest of the molecule is untouched. */
export function selectDrawing(molecule: MoleculeDto, selected: (item: Item) => boolean): MoleculeDto {
  if (!molecule.drawing) return molecule;
  return { ...molecule, drawing: mapItems(molecule.drawing, (item) => (!!item.selected === selected(item) ? item : { ...item, selected: selected(item) })) };
}

/** The points that stand for an item: a text's anchor, or the two ends. */
export function itemPoints(item: Item): Point[] {
  return 'x' in item ? [{ x: item.x, y: item.y }] : [{ x: item.x1, y: item.y1 }, { x: item.x2, y: item.y2 }];
}

export function selectedPoints(molecule: MoleculeDto): Point[] {
  return [...molecule.atoms.filter((atom) => atom.selected), ...selectedItems(molecule).flatMap(itemPoints)];
}

/** Moves everything selected, atoms and page objects, by one point mapping. */
export function mapSelected(molecule: MoleculeDto, map: (point: Point) => Point): MoleculeDto {
  const atoms = molecule.atoms.map((atom) => (atom.selected ? { ...atom, ...map(atom) } : atom));
  if (!molecule.drawing || selectedItems(molecule).length === 0) return { ...molecule, atoms };
  const drawing = molecule.drawing;
  const ends = <T extends DrawingArrow | DrawingBracket | DrawingShape>(item: T, a: Point, b: Point): T => ({ ...item, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  const byEnds = <T extends DrawingArrow | DrawingShape>(item: T): T => ends(item, map({ x: item.x1, y: item.y1 }), map({ x: item.x2, y: item.y2 }));
  // An upright pair or box stays upright: only its middle follows.
  const byMiddle = <T extends DrawingBracket | DrawingShape>(item: T): T => {
    const middle = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    const to = map(middle);
    const [dx, dy] = [to.x - middle.x, to.y - middle.y];
    return ends(item, { x: item.x1 + dx, y: item.y1 + dy }, { x: item.x2 + dx, y: item.y2 + dy });
  };
  return {
    ...molecule,
    atoms,
    drawing: {
      texts: drawing.texts.map((item) => (item.selected ? { ...item, ...map(item) } : item)),
      arrows: drawing.arrows.map((item) => (item.selected ? byEnds(item) : item)),
      brackets: drawing.brackets.map((item) => (item.selected ? byMiddle(item) : item)),
      ...(drawing.shapes && { shapes: drawing.shapes.map((item) => (!item.selected ? item : item.kind === 'rectangle' || item.kind === 'ellipse' ? byMiddle(item) : byEnds(item))) }),
    },
  };
}

/** Rough width of a line of text: CJK characters are square, the rest narrower. */
export function textWidth(line: string): number {
  return [...line].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 1 : 0.56), 0) * PAGE_TEXT_SIZE;
}

export const ARROW_KINDS: DrawingArrow['kind'][] = ['forward', 'equilibrium', 'retro', 'resonance', 'failed', 'fishhook'];
/** Bends a double-click with Alt goes through. */
export const ARROW_SWEEPS = [0, 90, -90, 180, -180];
/** Kinds whose shaft can bend. */
export const canBend = (kind: DrawingArrow['kind']) => kind === 'forward' || kind === 'fishhook';

/** The circle a bent arrow runs on, and where on it. Angles in radians. */
export function arrowArc(item: DrawingArrow): { x: number; y: number; radius: number; from: number; sweep: number } | null {
  const chord = Math.hypot(item.x2 - item.x1, item.y2 - item.y1);
  const sweep = ((item.sweep ?? 0) * Math.PI) / 180;
  if (!canBend(item.kind) || chord === 0 || Math.abs(sweep) < 0.01 || Math.abs(sweep) >= 2 * Math.PI) return null;
  const height = ((chord / 2) * Math.cos(sweep / 2)) / Math.sin(sweep / 2);
  const x = (item.x1 + item.x2) / 2 - ((item.y2 - item.y1) / chord) * height;
  const y = (item.y1 + item.y2) / 2 + ((item.x2 - item.x1) / chord) * height;
  return { x, y, radius: Math.hypot(item.x1 - x, item.y1 - y), from: Math.atan2(item.y1 - y, item.x1 - x), sweep };
}

/** A head at `tip` for a shaft arriving along (ux, uy); `side` -1 or 1 keeps one half. */
function headAt(tip: { x: number; y: number }, ux: number, uy: number, size: number, side?: -1 | 1): [number, number][] {
  const back = (across: number): [number, number] => [tip.x - ux * size - uy * across, tip.y - uy * size + ux * across];
  return [[tip.x, tip.y], back(side === 1 ? 0 : -size * 0.4), back(side === -1 ? 0 : size * 0.4)];
}

function bentPrimitives(item: DrawingArrow, arc: NonNullable<ReturnType<typeof arrowArc>>, head: number, out: PagePrimitives): void {
  const length = Math.abs(arc.sweep) * arc.radius;
  const size = Math.min(head, length / 2);
  const point = (t: number) => ({ x: arc.x + arc.radius * Math.cos(arc.from + arc.sweep * t), y: arc.y + arc.radius * Math.sin(arc.from + arc.sweep * t) });
  // A full head hides the end of the shaft; half a head leaves it showing.
  const end = item.kind === 'fishhook' ? 1 : 1 - (size * 0.8) / length;
  const steps = Math.max(6, Math.ceil(Math.abs(arc.sweep) * 8));
  for (let i = 0; i < steps; i++) {
    const [a, b] = [point((end * i) / steps), point((end * (i + 1)) / steps)];
    out.lines.push([a.x, a.y, b.x, b.y]);
  }
  // The head points along the last stretch of the arc, as long as itself.
  const tip = point(1);
  const base = point(1 - size / length);
  const along = Math.hypot(tip.x - base.x, tip.y - base.y) || 1;
  out.polygons.push(headAt(tip, (tip.x - base.x) / along, (tip.y - base.y) / along, size, item.kind === 'fishhook' ? (item.half === 'right' ? 1 : -1) : undefined));
}

function arrowPrimitives(item: DrawingArrow, head: number, out: PagePrimitives): void {
  const length = Math.hypot(item.x2 - item.x1, item.y2 - item.y1);
  if (length === 0) return;
  const [ux, uy] = [(item.x2 - item.x1) / length, (item.y2 - item.y1) / length];
  // A point `along` the shaft from the tail and `side` across it.
  const at = (along: number, side: number): [number, number] => [item.x1 + ux * along - uy * side, item.y1 + uy * along + ux * side];
  const line = (a: [number, number], b: [number, number]) => out.lines.push([...a, ...b]);
  const size = Math.min(head, length / 2);
  const arc = arrowArc(item);
  if (arc) return bentPrimitives(item, arc, head, out);
  if (item.kind === 'resonance') {
    line(at(size * 0.8, 0), at(length - size * 0.8, 0));
    out.polygons.push([at(length, 0), at(length - size, -size * 0.4), at(length - size, size * 0.4)]);
    out.polygons.push([at(0, 0), at(size, size * 0.4), at(size, -size * 0.4)]);
  } else if (item.kind === 'fishhook') {
    const side = item.half === 'right' ? 1 : -1;
    line(at(0, 0), at(length, 0));
    out.polygons.push([at(length, 0), at(length - size, side * size * 0.45), at(length - size, 0)]);
  } else if (item.kind === 'equilibrium') {
    // Two half arrows, one each way.
    const gap = size * 0.35;
    line(at(0, -gap), at(length, -gap));
    out.polygons.push([at(length, -gap), at(length - size, -gap - size * 0.55), at(length - size, -gap)]);
    line(at(length, gap), at(0, gap));
    out.polygons.push([at(0, gap), at(size, gap + size * 0.55), at(size, gap)]);
  } else if (item.kind === 'retro') {
    const gap = size * 0.3;
    line(at(0, -gap), at(length - gap, -gap));
    line(at(0, gap), at(length - gap, gap));
    line(at(length - size, -size * 0.8), at(length, 0));
    line(at(length - size, size * 0.8), at(length, 0));
  } else {
    line(at(0, 0), at(length - size * 0.8, 0));
    out.polygons.push([at(length, 0), at(length - size, -size * 0.4), at(length - size, size * 0.4)]);
    if (item.kind === 'failed') {
      const arm = size * 0.45;
      line(at(length / 2 - arm, -arm), at(length / 2 + arm, arm));
      line(at(length / 2 - arm, arm), at(length / 2 + arm, -arm));
    }
  }
}

const FORMULA_FACE = 96;

/** The lines of a text, each with the parts it is made of. */
function textRows(item: DrawingText): { text: string; spans?: DrawingTextRun[] }[] {
  if (!item.runs?.length) return item.text.split('\n').map((text) => ({ text: formulaText(text) }));
  const rows: DrawingTextRun[][] = [[]];
  for (const run of item.runs) {
    run.text.split('\n').forEach((part, i) => {
      if (i > 0) rows.push([]);
      const formula = ((run.face ?? 0) & FORMULA_FACE) === FORMULA_FACE;
      if (part) rows[rows.length - 1].push({ ...run, text: formula ? formulaText(part) : part });
    });
  }
  return rows.map((spans) => ({ text: spans.map((span) => span.text).join(''), spans }));
}

const ELEMENT = '(?:H|He|Li|Be|B|C|N|O|F|Ne|Na|Mg|Al|Si|P|S|Cl|Ar|K|Ca|Ti|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|As|Se|Br|Kr|Rb|Sr|Zr|Mo|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Te|I|Xe|Cs|Ba|La|Ce|W|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Me|Et|Ph|Ac|Bu|Pr|Tf|Ts|Ms|Bn|Boc)';
const FORMULA = new RegExp(`^\\d*(?:(?:${ELEMENT}|[()\\[\\]·])\\d*)+[+-]?$`);
// Names that look like a formula and are not one.
const NOT_FORMULA = /^(SN[12]|S[0-9]|T[12]|E[12]|B12)$/;

/** A line of page text as it is shown: the counts in a formula set low. */
export function formulaText(line: string): string {
  return line.split(/([\s,;:/=→]+)/).map((word) =>
    /[A-Za-z)\]]\d/.test(word) && FORMULA.test(word) && !NOT_FORMULA.test(word)
      ? word.replace(/(?<=[A-Za-z)\]])\d+/g, (digits) => [...digits].map((digit) => String.fromCharCode(0x2080 + Number(digit))).join(''))
      : word).join('');
}

/** The lines, filled shapes and texts of one item, in molecule coordinates. */
export function itemPrimitives(item: Item, bondLength: number): PagePrimitives {
  const out: PagePrimitives = { lines: [], polygons: [], texts: [], paths: [] };
  if ('text' in item) {
    let y = item.y;
    textRows(item).forEach((row, i) => {
      const size = Math.max(...(row.spans ?? []).map((span) => span.size ?? PAGE_TEXT_SIZE), 0) || PAGE_TEXT_SIZE;
      if (i > 0) y += size * (LINE_HEIGHT / PAGE_TEXT_SIZE);
      out.texts.push({ x: item.x, y, text: row.text, size, ...(row.spans && { spans: row.spans }) });
    });
  } else if (isShape(item)) {
    out.paths.push(...shapePaths(item, bondLength));
  } else if ('kind' in item) {
    arrowPrimitives(item, bondLength * 0.25, out);
  } else {
    const [left, right] = [Math.min(item.x1, item.x2), Math.max(item.x1, item.x2)];
    const [top, bottom] = [Math.min(item.y1, item.y2), Math.max(item.y1, item.y2)];
    const tick = Math.min(bondLength * 0.2, (right - left) / 2);
    for (const [x, inward] of [[left, tick], [right, -tick]]) {
      out.lines.push([x + inward, top, x, top], [x, top, x, bottom], [x, bottom, x + inward, bottom]);
    }
  }
  return out;
}

/** Everything on the page, for a figure. */
export function pagePrimitives(molecule: MoleculeDto): PagePrimitives | null {
  if (!molecule.drawing) return null;
  const items = itemsOf(molecule.drawing);
  if (items.length === 0) return null;
  const length = bondLengthOf(molecule);
  const all = items.map((item) => itemPrimitives(item, length));
  return { lines: all.flatMap((p) => p.lines), polygons: all.flatMap((p) => p.polygons), texts: all.flatMap((p) => p.texts), paths: all.flatMap((p) => p.paths) };
}
