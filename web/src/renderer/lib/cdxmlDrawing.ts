/**
 * Page annotations (text, arrows, square-bracket pairs and shapes) of a CDXML
 * file, as the editor's drawing layer. Reads ChemDraw's own forms.
 */
import { fileColors, isColor } from './appearance';
import { sruBrackets } from './sru';
import { ORBITAL_TYPES } from '../../../../packages/chematic-contract/src/index';
import type { DrawingShape, DrawingTextRun, SruUnit } from '../../../../packages/chematic-contract/src/index';
import { arrowArc } from './pageObjects';
import type { MoleculeDrawing, DrawingArrow } from '../../../../packages/chematic-contract/src/index';

type Shape = {
  atoms: Array<{ id: number; x: number; y: number }>;
  bonds: Array<{ id: number; from: number; to: number }>;
};
type Kind = DrawingArrow['kind'];
type Orbital = NonNullable<DrawingShape['orbital']>;

const LINE_TYPE: Record<string, NonNullable<DrawingShape['line']>> = { Bold: 'bold', Dashed: 'dashed', Wavy: 'wavy' };
const LINE_NAME = { bold: 'Bold', dashed: 'Dashed', wavy: 'Wavy' } as const;

/** `LineType`, `RectangleType` and `OvalType` are lists of words. */
function looks(words: string): Pick<DrawingShape, 'line' | 'fill' | 'shadow'> {
  const list = words.split(/\s+/);
  const line = list.map((word) => LINE_TYPE[word]).find(Boolean);
  const fill = list.includes('Filled') ? 'filled' as const : list.includes('Shaded') ? 'shaded' as const : undefined;
  return { ...(line && { line }), ...(fill && { fill }), ...(list.some((word) => /^Shadow/.test(word)) && { shadow: true }) };
}

/** `sFilled`, `lobeShaded` and so on: the shape and how it is painted. */
function orbitalOf(type: string): { orbital: Orbital; fill?: 'filled' | 'shaded' } | null {
  const paint = /(Filled|Shaded)$/.exec(type)?.[1];
  const name = paint ? type.slice(0, -paint.length) : type;
  const orbital = ORBITAL_TYPES.find((item) => item === name);
  return orbital ? { orbital, ...(paint && { fill: paint === 'Filled' ? 'filled' as const : 'shaded' as const }) } : null;
}

function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (entity, token: string) => {
    const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
    const lower = token.toLowerCase();
    if (named[lower]) return named[lower];
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of tag.matchAll(/([A-Za-z][A-Za-z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    result[match[1]] = decodeXml(match[2] ?? match[3] ?? '');
  }
  return result;
}

function numbers(value: string | undefined, count: number): number[] | null {
  const parts = (value ?? '').trim().split(/\s+/).map(Number);
  return parts.length >= count && parts.slice(0, count).every(Number.isFinite) ? parts : null;
}

/** Drop chemistry and object tags, whose text is not a page annotation. */
function pageLevel(xml: string): string {
  let body = xml.replace(/<objecttag\b[^<>]*?(?:\/>|>(?:(?!<objecttag\b)[\s\S])*?<\/objecttag\s*>)/g, '');
  // Fragments nest (abbreviations), so remove the innermost ones first.
  // Abbreviations nest a few deep; the limit bounds the work for a damaged file.
  const innermost = /<fragment\b[^<>]*?(?:\/>|>(?:(?!<fragment\b)[\s\S])*?<\/fragment\s*>)/g;
  for (let previous = '', depth = 0; previous !== body && depth < 64; depth += 1) {
    previous = body;
    body = body.replace(innermost, '');
  }
  return body;
}

const REPEAT: Record<string, SruUnit['connect']> = { HeadToTail: 'ht', HeadToHead: 'hh', EitherUnknown: 'eu' };
const SRU_GROUP = /<bracketedgroup\b([^<>]*\bBracketUsage\s*=\s*["']SRU["'][^<>]*?)(?:\/>|>((?:(?!<bracketedgroup\b)[\s\S])*?)<\/bracketedgroup\s*>)/g;

/**
 * Repeating units of a CDXML document. Their members are node ids; atoms are
 * found again by position, which the core copies from the file.
 */
export function withCdxmlSru<M extends { atoms: Array<{ id: number; x: number; y: number }> }>(xml: string, molecule: M): M & { sru?: SruUnit[] } {
  const places = new Map<number, number[]>();
  for (const match of xml.matchAll(/<n\b([^<>]*?)\/?>/g)) {
    const a = attributes(match[1]);
    const p = numbers(a.p, 2);
    if (p) places.set(Number(a.id), p);
  }
  const sru = [...xml.matchAll(SRU_GROUP)].flatMap((match, i) => {
    const a = attributes(match[1]);
    const atoms = (a.BracketedObjectIDs ?? '').trim().split(/\s+/).flatMap((id) => {
      const p = places.get(Number(id));
      const atom = p && molecule.atoms.find((item) => Math.abs(item.x - p[0]) < 0.01 && Math.abs(item.y - p[1]) < 0.01);
      return atom ? [atom.id] : [];
    });
    return atoms.length ? [{ id: `sru-${i + 1}`, atoms, label: a.SRULabel ?? 'n', connect: REPEAT[a.RepeatPattern ?? 'HeadToTail'] ?? 'eu' }] : [];
  });
  return sru.length ? { ...molecule, sru } : molecule;
}

export function parseCdxmlDrawing(xml: string): MoleculeDrawing {
  const body = pageLevel(xml);
  const drawing: MoleculeDrawing = { texts: [], arrows: [], brackets: [] };
  const colors = fileColors(xml);
  const colorOf = (value: string | undefined) => {
    const color = colors.get(Number(value ?? NaN));
    return color === undefined || color === '#000000' ? undefined : color;
  };
  const addShape = (shape: Omit<DrawingShape, 'id'>, color: string | undefined) => {
    const shapes = (drawing.shapes ??= []);
    shapes.push({ id: `cdxml-shape-${shapes.length + 1}`, ...shape, ...(colorOf(color) && { color: colorOf(color) }) });
  };
  const addArrow = (tail: number[], head: number[], kind: Kind, extra?: Partial<DrawingArrow>) =>
    drawing.arrows.push({ id: `cdxml-arrow-${drawing.arrows.length + 1}`, x1: tail[0], y1: tail[1], x2: head[0], y2: head[1], kind, ...extra });

  for (const match of body.matchAll(/<t\b([^<>]*?)(?<!\/)>((?:(?!<t\b)[\s\S])*?)<\/t\s*>/g)) {
    const position = numbers(attributes(match[1]).p, 2);
    const runs: DrawingTextRun[] = [...match[2].matchAll(/<s\b([^<>]*)>((?:(?!<s\b)[\s\S])*?)<\/s\s*>/g)].map((run) => {
      const a = attributes(run[1]);
      const [face, size] = [Number(a.face), Number(a.size)];
      const color = colorOf(a.color);
      return { text: decodeXml(run[2]), ...(face > 0 && { face }), ...(size > 0 && { size }), ...(color && { color }) };
    });
    const text = runs.map((run) => run.text).join('');
    if (!position || !text.trim()) continue;
    const formatted = runs.some((run) => run.face !== undefined || run.size !== undefined || run.color !== undefined);
    drawing.texts.push({ id: `cdxml-text-${drawing.texts.length + 1}`, x: position[0], y: position[1], text, ...(formatted && { runs }) });
  }

  for (const match of body.matchAll(/<arrow\b([^<>]*)>/g)) {
    const a = attributes(match[1]);
    const head = numbers(a.Head3D ?? a.End, 2);
    const tail = numbers(a.Tail3D ?? a.Begin, 2);
    if (!head || !tail) continue;
    // ChemDraw counts its angle the other way round.
    const angle = Number(a.AngularSize);
    // Without a head at either end it is a line or an arc.
    const bare = (value: string | undefined) => value === undefined || value === 'Unspecified' || value === 'None';
    if (bare(a.ArrowheadHead) && bare(a.ArrowheadTail) && !a.NoGo && !a.ArrowShaftSpacing) {
      addShape({ kind: angle ? 'arc' : 'line', x1: tail[0], y1: tail[1], x2: head[0], y2: head[1], ...(angle && { sweep: -angle }), ...looks(a.LineType ?? '') }, a.color);
      continue;
    }
    const halved = /^Half/.test(a.ArrowheadHead ?? '');
    const kind: Kind = a.NoGo ? 'failed'
      : a.ArrowShaftSpacing ? (a.ArrowheadTail ? 'equilibrium' : 'retro')
        : a.ArrowheadTail === 'Full' ? 'resonance' : a.ArrowheadTail ? 'equilibrium' : halved ? 'fishhook' : 'forward';
    addArrow(tail, head, kind, {
      ...(angle && (kind === 'forward' || kind === 'fishhook') ? { sweep: -angle } : {}),
      ...(kind === 'fishhook' ? { half: a.ArrowheadHead === 'HalfRight' ? 'right' as const : 'left' as const } : {}),
    });
  }

  // A repeating unit's brackets are drawn from its atoms.
  const unitGraphics = new Set([...xml.matchAll(SRU_GROUP)].flatMap((match) =>
    [...(match[2] ?? '').matchAll(/\bGraphicID\s*=\s*["'](\d+)["']/g)].map((graphic) => graphic[1])));

  for (const match of body.matchAll(/<graphic\b([^<>]*)>/g)) {
    const a = attributes(match[1]);
    if (unitGraphics.has(a.id)) continue;
    const box = numbers(a.BoundingBox, 4);
    // A superseded graphic is the old form of an <arrow> read above.
    if (!box || a.SupersededBy) continue;
    if (a.GraphicType === 'Line' && (!a.ArrowType || a.ArrowType === 'NoHead')) {
      addShape({ kind: 'line', x1: box[2], y1: box[3], x2: box[0], y2: box[1], ...looks(a.LineType ?? '') }, a.color);
    } else if (a.GraphicType === 'Arc' && (!a.ArrowType || a.ArrowType === 'NoHead')) {
      const angle = Number(a.AngularSize);
      addShape({ kind: 'arc', x1: box[2], y1: box[3], x2: box[0], y2: box[1], ...(angle && { sweep: -angle }), ...looks(a.LineType ?? '') }, a.color);
    } else if (a.GraphicType === 'Rectangle') {
      addShape({ kind: 'rectangle', x1: Math.min(box[0], box[2]), y1: Math.min(box[1], box[3]), x2: Math.max(box[0], box[2]), y2: Math.max(box[1], box[3]), ...looks(a.RectangleType ?? '') }, a.color);
    } else if (a.GraphicType === 'Oval') {
      // Its centre and the ends of its axes; the box is only "end centre".
      const centre = numbers(a.Center3D, 2);
      const [major, minor] = [numbers(a.MajorAxisEnd3D, 2), numbers(a.MinorAxisEnd3D, 2)];
      const half = centre && major && minor
        ? [Math.max(Math.abs(major[0] - centre[0]), Math.abs(minor[0] - centre[0])), Math.max(Math.abs(major[1] - centre[1]), Math.abs(minor[1] - centre[1]))]
        : null;
      const [x1, y1, x2, y2] = centre && half
        ? [centre[0] - half[0], centre[1] - half[1], centre[0] + half[0], centre[1] + half[1]]
        : [Math.min(box[0], box[2]), Math.min(box[1], box[3]), Math.max(box[0], box[2]), Math.max(box[1], box[3])];
      addShape({ kind: 'ellipse', x1, y1, x2, y2, ...looks(a.OvalType ?? '') }, a.color);
    } else if (a.GraphicType === 'Orbital') {
      const shape = orbitalOf(a.OrbitalType ?? '');
      if (shape) addShape({ kind: 'orbital', x1: box[2], y1: box[3], x2: box[0], y2: box[1], ...shape }, a.color);
    } else if (a.GraphicType === 'Line' && a.ArrowType) {
      // Line BoundingBox is "head tail".
      addArrow(box.slice(2), box.slice(0, 2), a.ArrowType === 'Equilibrium' ? 'equilibrium' : a.ArrowType === 'RetroSynthetic' ? 'retro' : 'forward');
    } else if (a.GraphicType === 'Bracket' && a.BracketType === 'SquarePair') {
      drawing.brackets.push({ id: `cdxml-bracket-${drawing.brackets.length + 1}`, x1: box[0], y1: box[1], x2: box[2], y2: box[3] });
    }
  }
  return drawing;
}

/** `<bracketedgroup>` elements and their bracket graphics for the repeating units. */
export function renderCdxmlSru(
  molecule: Shape & { sru?: SruUnit[] },
  nodeIds: Map<number, number>,
  bondIds: Map<number, number>,
  nextId: () => number,
): string[] {
  const pattern = { ht: 'HeadToTail', hh: 'HeadToHead', eu: 'EitherUnknown' };
  return (molecule.sru ?? []).flatMap((unit) => {
    const members = unit.atoms.filter((id) => nodeIds.has(id));
    const brackets = sruBrackets(molecule, unit);
    if (!members.length || !brackets) return [];
    const crossing = molecule.bonds.filter((bond) => members.includes(bond.from) !== members.includes(bond.to));
    const graphics: string[] = [];
    const attachments = crossing.length === 2 ? crossing.map((bond, i) => {
      const graphic = nextId();
      const [, a, b] = brackets.lines[i];
      graphics.push(`<graphic id="${graphic}" GraphicType="Bracket" BracketType="Square" BoundingBox="${a[0]} ${a[1]} ${b[0]} ${b[1]}"/>`);
      const inner = members.includes(bond.from) ? bond.from : bond.to;
      return `<bracketattachment id="${nextId()}" GraphicID="${graphic}"><crossingbond id="${nextId()}" BondID="${bondIds.get(bond.id)}" InnerAtomID="${nodeIds.get(inner)}"/></bracketattachment>`;
    }) : [];
    return [...graphics, `<bracketedgroup id="${nextId()}" BracketedObjectIDs="${members.map((id) => nodeIds.get(id)).join(' ')}" BracketUsage="SRU" SRULabel="${escapeXml(unit.label)}" RepeatPattern="${pattern[unit.connect]}">${attachments.join('')}</bracketedgroup>`];
  });
}

/** Page-level CDXML elements for the drawing layer. */
export function renderCdxmlDrawing(drawing: MoleculeDrawing | undefined, nextId: () => number, numberOf: (color: string | undefined) => number | null = () => null): string[] {
  if (!drawing) return [];
  const colorAttribute = (color: string | undefined) => (isColor(color) && numberOf(color) !== null ? ` color="${numberOf(color)}"` : '');
  const run = (item: DrawingTextRun) => `<s${item.face ? ` face="${item.face}"` : ''}${item.size ? ` size="${item.size}"` : ''}${colorAttribute(item.color)}>${escapeXml(item.text)}</s>`;
  const texts = drawing.texts.map((item) => `<t id="${nextId()}" p="${item.x} ${item.y}">${(item.runs ?? [{ text: item.text }]).map(run).join('')}</t>`);
  const arrows = drawing.arrows.map((item) => {
    const attrs = [
      `id="${nextId()}"`, `Begin="${item.x1} ${item.y1}"`, `End="${item.x2} ${item.y2}"`,
      `Head3D="${item.x2} ${item.y2} 0"`, `Tail3D="${item.x1} ${item.y1} 0"`,
      `BoundingBox="${item.x1} ${item.y1} ${item.x2} ${item.y2}"`, 'ArrowheadType="Solid"',
      `ArrowheadHead="${item.kind === 'fishhook' ? (item.half === 'right' ? 'HalfRight' : 'HalfLeft') : 'Full'}"`,
    ];
    if (item.kind === 'resonance') attrs.push('ArrowheadTail="Full"');
    if (item.kind === 'failed') attrs.push('NoGo="Cross"');
    const arc = arrowArc(item);
    if (arc) {
      attrs.push(`AngularSize="${-item.sweep!}"`, `Center3D="${arc.x} ${arc.y} 0"`,
        `MajorAxisEnd3D="${arc.x + arc.radius} ${arc.y} 0"`, `MinorAxisEnd3D="${arc.x} ${arc.y + arc.radius} 0"`);
    }
    if (item.kind === 'equilibrium') attrs.push('ArrowheadTail="Full"', 'ArrowShaftSpacing="300"');
    if (item.kind === 'retro') attrs.push('ArrowShaftSpacing="300"');
    return `<arrow ${attrs.join(' ')}/>`;
  });
  const brackets = drawing.brackets.map((item) =>
    `<graphic id="${nextId()}" GraphicType="Bracket" BracketType="SquarePair" BoundingBox="${item.x1} ${item.y1} ${item.x2} ${item.y2}"/>`);
  const shapes = (drawing.shapes ?? []).map((item) => {
    const color = colorAttribute(item.color);
    const paint = item.fill === 'filled' ? 'Filled' : item.fill === 'shaded' ? 'Shaded' : '';
    const words = [item.line && LINE_NAME[item.line], paint, item.shadow && 'Shadow'].filter(Boolean).join(' ');
    // Lines and arcs are arrows without heads.
    if (item.kind === 'line' || item.kind === 'arc') {
      const arc = item.kind === 'arc' ? arrowArc({ ...item, kind: 'forward', sweep: item.sweep ?? 90 }) : null;
      return `<arrow id="${nextId()}" Begin="${item.x1} ${item.y1}" End="${item.x2} ${item.y2}" Head3D="${item.x2} ${item.y2} 0" Tail3D="${item.x1} ${item.y1} 0" BoundingBox="${item.x1} ${item.y1} ${item.x2} ${item.y2}"${
        arc ? ` AngularSize="${-(item.sweep ?? 90)}" Center3D="${arc.x} ${arc.y} 0" MajorAxisEnd3D="${arc.x + arc.radius} ${arc.y} 0" MinorAxisEnd3D="${arc.x} ${arc.y + arc.radius} 0"` : ''
      }${item.line ? ` LineType="${LINE_NAME[item.line]}"` : ''}${color}/>`;
    }
    const open = `<graphic id="${nextId()}"${color}`;
    if (item.kind === 'orbital') return `${open} GraphicType="Orbital" OrbitalType="${item.orbital ?? 's'}${paint}" BoundingBox="${item.x2} ${item.y2} ${item.x1} ${item.y1}" Center3D="${item.x1} ${item.y1} 0" MajorAxisEnd3D="${item.x2} ${item.y2} 0"/>`;
    if (item.kind === 'rectangle') return `${open} GraphicType="Rectangle"${words ? ` RectangleType="${words}"` : ''} BoundingBox="${item.x2} ${item.y2} ${item.x1} ${item.y1}"/>`;
    const [x, y] = [(item.x1 + item.x2) / 2, (item.y1 + item.y2) / 2];
    const [major, minor] = [Math.abs(item.x2 - item.x1) / 2, Math.abs(item.y2 - item.y1) / 2];
    return `${open} GraphicType="Oval"${words ? ` OvalType="${words}"` : ''} BoundingBox="${x + major} ${y} ${x} ${y}" Center3D="${x} ${y} 0" MajorAxisEnd3D="${x + major} ${y} 0" MinorAxisEnd3D="${x} ${y + minor} 0"/>`;
  });
  return [...shapes, ...texts, ...arrows, ...brackets];
}
