/**
 * Page annotations (text, arrows, square-bracket pairs) of a CDXML file, as
 * the editor's drawing layer. Reads ChemDraw's own forms; styling is not kept.
 */
import { sruBrackets } from './sru';
import type { SruUnit } from '../../../../packages/chematic-contract/src/index';
import { arrowArc } from './pageObjects';
import type { MoleculeDrawing, DrawingArrow } from '../../../../packages/chematic-contract/src/index';

type Shape = {
  atoms: Array<{ id: number; x: number; y: number }>;
  bonds: Array<{ id: number; from: number; to: number }>;
};
type Kind = DrawingArrow['kind'];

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
  const addArrow = (tail: number[], head: number[], kind: Kind, extra?: Partial<DrawingArrow>) =>
    drawing.arrows.push({ id: `cdxml-arrow-${drawing.arrows.length + 1}`, x1: tail[0], y1: tail[1], x2: head[0], y2: head[1], kind, ...extra });

  for (const match of body.matchAll(/<t\b([^<>]*?)(?<!\/)>((?:(?!<t\b)[\s\S])*?)<\/t\s*>/g)) {
    const position = numbers(attributes(match[1]).p, 2);
    const text = [...match[2].matchAll(/<s\b[^<>]*>((?:(?!<s\b)[\s\S])*?)<\/s\s*>/g)].map((run) => decodeXml(run[1])).join('');
    if (position && text.trim()) drawing.texts.push({ id: `cdxml-text-${drawing.texts.length + 1}`, x: position[0], y: position[1], text });
  }

  for (const match of body.matchAll(/<arrow\b([^<>]*)>/g)) {
    const a = attributes(match[1]);
    const head = numbers(a.Head3D ?? a.End, 2);
    const tail = numbers(a.Tail3D ?? a.Begin, 2);
    if (!head || !tail) continue;
    const halved = /^Half/.test(a.ArrowheadHead ?? '');
    const kind: Kind = a.NoGo ? 'failed'
      : a.ArrowShaftSpacing ? (a.ArrowheadTail ? 'equilibrium' : 'retro')
        : a.ArrowheadTail === 'Full' ? 'resonance' : a.ArrowheadTail ? 'equilibrium' : halved ? 'fishhook' : 'forward';
    // ChemDraw counts its angle the other way round.
    const angle = Number(a.AngularSize);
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
    if (a.GraphicType === 'Line' && a.ArrowType && a.ArrowType !== 'NoHead') {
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
export function renderCdxmlDrawing(drawing: MoleculeDrawing | undefined, nextId: () => number): string[] {
  if (!drawing) return [];
  const texts = drawing.texts.map((item) => `<t id="${nextId()}" p="${item.x} ${item.y}"><s>${escapeXml(item.text)}</s></t>`);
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
  return [...texts, ...arrows, ...brackets];
}
