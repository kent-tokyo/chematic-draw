/**
 * Text, arrows and brackets on the page: they are selected and moved with the
 * atoms, and are drawn the same way on the canvas and in figures.
 */
import type { DrawingArrow, DrawingBracket, DrawingText, MoleculeDrawing } from '../../../../packages/chematic-contract/src/index';
import type { MoleculeDto } from '../store/types';
import { bondLengthOf } from './drawing';

type Point = { x: number; y: number };
type Item = DrawingText | DrawingArrow | DrawingBracket;
export interface PagePrimitives {
  lines: [number, number, number, number][];
  polygons: [number, number][][];
  texts: { x: number; y: number; text: string; size: number }[];
}

/** Same size as the atom labels. */
export const PAGE_TEXT_SIZE = 12;
const LINE_HEIGHT = PAGE_TEXT_SIZE * 1.25;

const itemsOf = (drawing: MoleculeDrawing): Item[] => [...drawing.texts, ...drawing.arrows, ...drawing.brackets];

function mapItems(drawing: MoleculeDrawing, map: <T extends Item>(item: T) => T): MoleculeDrawing {
  return { texts: drawing.texts.map(map), arrows: drawing.arrows.map(map), brackets: drawing.brackets.map(map) };
}

export function filterDrawing(drawing: MoleculeDrawing, keep: (item: Item) => boolean): MoleculeDrawing {
  return { texts: drawing.texts.filter(keep), arrows: drawing.arrows.filter(keep), brackets: drawing.brackets.filter(keep) };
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
  const ends = <T extends DrawingArrow | DrawingBracket>(item: T, a: Point, b: Point): T => ({ ...item, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  return {
    ...molecule,
    atoms,
    drawing: {
      texts: drawing.texts.map((item) => (item.selected ? { ...item, ...map(item) } : item)),
      arrows: drawing.arrows.map((item) => (item.selected ? ends(item, map({ x: item.x1, y: item.y1 }), map({ x: item.x2, y: item.y2 })) : item)),
      // A bracket pair stays upright: only its middle follows.
      brackets: drawing.brackets.map((item) => {
        if (!item.selected) return item;
        const middle = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
        const to = map(middle);
        const [dx, dy] = [to.x - middle.x, to.y - middle.y];
        return ends(item, { x: item.x1 + dx, y: item.y1 + dy }, { x: item.x2 + dx, y: item.y2 + dy });
      }),
    },
  };
}

/** Rough width of a line of text: CJK characters are square, the rest narrower. */
export function textWidth(line: string): number {
  return [...line].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 1 : 0.56), 0) * PAGE_TEXT_SIZE;
}

export const ARROW_KINDS: DrawingArrow['kind'][] = ['forward', 'equilibrium', 'retro'];

function arrowPrimitives(item: DrawingArrow, head: number, out: PagePrimitives): void {
  const length = Math.hypot(item.x2 - item.x1, item.y2 - item.y1);
  if (length === 0) return;
  const [ux, uy] = [(item.x2 - item.x1) / length, (item.y2 - item.y1) / length];
  // A point `along` the shaft from the tail and `side` across it.
  const at = (along: number, side: number): [number, number] => [item.x1 + ux * along - uy * side, item.y1 + uy * along + ux * side];
  const line = (a: [number, number], b: [number, number]) => out.lines.push([...a, ...b]);
  const size = Math.min(head, length / 2);
  if (item.kind === 'equilibrium') {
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
  }
}

/** The lines, filled shapes and texts of one item, in molecule coordinates. */
export function itemPrimitives(item: Item, bondLength: number): PagePrimitives {
  const out: PagePrimitives = { lines: [], polygons: [], texts: [] };
  if ('text' in item) {
    item.text.split('\n').forEach((text, row) => out.texts.push({ x: item.x, y: item.y + row * LINE_HEIGHT, text, size: PAGE_TEXT_SIZE }));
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
  return { lines: all.flatMap((p) => p.lines), polygons: all.flatMap((p) => p.polygons), texts: all.flatMap((p) => p.texts) };
}
