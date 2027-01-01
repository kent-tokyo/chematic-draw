/**
 * Highlight colours and bond line styles: what they may be, and how CDXML
 * states them (a colour table and the `color`, `Display` and `Order` attributes).
 */
import type { MoleculeDto } from '../store/types';

export const BOND_STYLES = ['bold', 'dashed', 'wavy', 'dative'] as const;
export type BondStyle = (typeof BOND_STYLES)[number];

export const HIGHLIGHT_COLORS = ['#d32f2f', '#1a4fd6', '#2e7d32', '#b45309', '#7b1fa2', '#00838f'] as const;

export const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

// Colour 0 and 1 of CDXML are black and white, 2 and 3 the page's two, and the table starts at 4.
const TABLE_START = 4;

/** The `<colortable>` of a drawing and the `color` number of each colour. */
export function colorTable(molecule: MoleculeDto): { xml: string; numberOf: (color: string | undefined) => number | null } {
  const drawing = (molecule as MoleculeDto).drawing;
  const items: Array<{ color?: string }> = [...molecule.atoms, ...molecule.bonds, ...(drawing?.shapes ?? []), ...(drawing?.texts.flatMap((text) => text.runs ?? []) ?? [])];
  const colors = [...new Set(items.flatMap((item) => (isColor(item.color) ? [item.color.toLowerCase()] : [])))];
  if (colors.length === 0) return { xml: '', numberOf: () => null };
  const entry = (color: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => (parseInt(color.slice(at, at + 2), 16) / 255).toFixed(4));
    return `<color r="${r}" g="${g}" b="${b}"/>`;
  };
  return {
    xml: `<colortable>\n${['#ffffff', '#000000', ...colors].map(entry).join('\n')}\n</colortable>\n`,
    numberOf: (color) => (isColor(color) ? colors.indexOf(color.toLowerCase()) + TABLE_START : null),
  };
}

/**
 * The core reads `Display="Bold"` as a solid wedge where one end can be a
 * stereocentre, which is how some chemists use it, so a ChemDraw file keeps
 * that reading. Any other bold bond is a line style. This attribute marks a
 * bold bond that was saved here as a line style.
 */
export const BOLD_MARK = 'ChematicStyle="bold"';
const CDXML_DISPLAY: Record<string, BondStyle> = { Dash: 'dashed', Wavy: 'wavy' };

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];
}

/** Colours of the file's table by their `color` number. */
export function fileColors(xml: string): Map<number, string> {
  const table = /<colortable\b[^>]*>([\s\S]*?)<\/colortable\s*>/.exec(xml)?.[1] ?? '';
  const colors = new Map<number, string>();
  [...table.matchAll(/<color\b([^<>]*?)\/?>/g)].forEach((match, i) => {
    const channels = ['r', 'g', 'b'].map((name) => Number(attribute(match[1], name)));
    if (!channels.every((value) => Number.isFinite(value) && value >= 0 && value <= 1)) return;
    // Entries 0 and 1 of the table are numbers 2 and 3 of an element.
    colors.set(i + 2, `#${channels.map((value) => Math.round(value * 255).toString(16).padStart(2, '0')).join('')}`);
  });
  return colors;
}

/**
 * Colours and styles of a CDXML document. Atoms are found by position, which
 * the core copies from the file, and bonds by their end atoms.
 */
export function withCdxmlAppearance<M extends Pick<MoleculeDto, 'atoms' | 'bonds'>>(xml: string, molecule: M): M {
  if (!/\s(?:color|Display|Order)\s*=\s*["'](?:\d|Bold|Dash|Wavy|dative)/.test(xml)) return molecule;
  const colors = fileColors(xml);
  const black = (color: string | undefined) => color === undefined || color === '#000000';
  const colorOf = (tag: string) => {
    const color = colors.get(Number(attribute(tag, 'color') ?? NaN));
    return black(color) ? undefined : color;
  };
  const atomByNode = new Map<string, number>();
  const atomColors = new Map<number, string>();
  const byPlace = new Map(molecule.atoms.map((atom) => [`${atom.x.toFixed(2)},${atom.y.toFixed(2)}`, atom.id]));
  for (const match of xml.matchAll(/<n\b([^<>]*?)\/?>/g)) {
    const [x, y] = (attribute(match[1], 'p') ?? '').trim().split(/\s+/).map(Number);
    const atom = byPlace.get(`${x?.toFixed(2)},${y?.toFixed(2)}`);
    const node = attribute(match[1], 'id');
    if (atom === undefined || node === undefined) continue;
    atomByNode.set(node, atom);
    const color = colorOf(match[1]);
    if (color) atomColors.set(atom, color);
  }
  const looks = new Map<string, { color?: string; style?: BondStyle; plainBold?: boolean }>();
  for (const match of xml.matchAll(/<b\b([^<>]*?)\/?>/g)) {
    const from = atomByNode.get(attribute(match[1], 'B') ?? '');
    const to = atomByNode.get(attribute(match[1], 'E') ?? '');
    if (from === undefined || to === undefined) continue;
    const style = attribute(match[1], 'Order') === 'dative' ? 'dative'
      : attribute(match[1], 'ChematicStyle') === 'bold' ? 'bold'
      : CDXML_DISPLAY[attribute(match[1], 'Display') ?? ''];
    const plainBold = !style && attribute(match[1], 'Display') === 'Bold';
    const color = colorOf(match[1]);
    if (style || color || plainBold) looks.set(`${from},${to}`, { ...(color && { color }), ...(style && { style }), plainBold });
  }
  if (atomColors.size === 0 && looks.size === 0) return molecule;
  return {
    ...molecule,
    atoms: molecule.atoms.map((atom) => (atomColors.has(atom.id) ? { ...atom, color: atomColors.get(atom.id) } : atom)),
    bonds: molecule.bonds.map((bond) => {
      // A wavy double bond says its geometry is open, not that the line is wavy.
      const look = looks.get(`${bond.from},${bond.to}`) ?? looks.get(`${bond.to},${bond.from}`);
      if (!look) return bond;
      const { plainBold, style = plainBold && bond.stereo === 0 ? 'bold' : undefined, ...rest } = look;
      // A dashed or bold line is not a wedge, though the core takes it for one.
      const unwedged = style === 'dashed' || style === 'bold' ? { stereo: 0 } : {};
      return { ...bond, ...rest, ...unwedged, ...(style && bond.order === 1 && { style }) };
    }),
  };
}
