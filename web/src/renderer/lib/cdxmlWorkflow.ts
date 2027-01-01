import type { MoleculeDto } from '../store/types';
import { moleculeStructureKey } from './moleculeKey';
import { aromaticAtomIds, cdxmlBondOrder, cdxmlHydrogenAttributes, cdxmlWildcardAttributes, exportCdxml } from './cdxmlExport';
import { ATOMIC_NUMBERS_BY_ELEMENT } from './chemicalElements';

export interface RichCdxmlSession {
  source: string;
  sourcePath: string;
  moleculeKey: string;
  molecule: MoleculeDto;
}

const SUPPORTED_CDXML_TAGS = new Set(['CDXML', 'page', 'fragment', 'n', 'b', 't', 's', 'graphic', 'arrow']);

/** What a plain CDXML export drops from the opened document, with counts. */
export function cdxmlLossSummary(source: string, language: string): string[] {
  const ja = language === 'ja';
  const count = (pattern: RegExp) => source.match(pattern)?.length ?? 0;
  const items: Array<[number, string, string]> = [
    [count(/<page\b/g) > 1 ? count(/<page\b/g) : 0, 'ページ区切り', 'pages'],
    [count(/<t\b/g), 'ラベルの書式と文字の配置', 'label styling and text layout'],
    [count(/<(?:curve|bracketedgroup)\b/g) + count(/<graphic\b[^>]*GraphicType="(?:Symbol|Bracket)"/g), '曲線、記号、括弧', 'curves, symbols and brackets'],
    [count(/<n\b[^<>]*[^<>/]>\s*(?:<t\b[\s\S]{0,400}?)?<fragment\b/g), '省略表記（Boc など）', 'abbreviations such as Boc'],
    [count(/<b\b[^>]*\bDisplay="(?:Bold|Dash|Hash|Wavy)"/g), '結合の線種', 'bond line styles'],
  ];
  return items.filter(([n]) => n > 0).map(([n, japanese, english]) => (ja ? `${japanese}: ${n} 件` : `${english}: ${n}`));
}

/** Explain presentation data that the molecule-only fallback writer cannot retain. */
export function cdxmlSessionLossWarnings(session: RichCdxmlSession | null): string[] {
  if (!session) return [];
  const warnings: string[] = [];
  const pageStarts = [...session.source.matchAll(/<page\b([^>]*)>/gi)].map((match, index) => ({
    index: match.index ?? 0,
    id: xmlAttr(match[1] ?? '', 'id') || String(index + 1),
  }));
  const unsupportedPaths = new Set<string>();
  for (const match of session.source.matchAll(/<([A-Za-z][A-Za-z0-9_.:-]*)\b([^>]*)>/g)) {
    const tag = match[1];
    const opening = match[0];
    const isContainerGraphic = tag === 'graphic' && !/\/\s*>$/.test(opening);
    if (!tag || (SUPPORTED_CDXML_TAGS.has(tag) && !isContainerGraphic)) continue;
    const page = [...pageStarts].reverse().find((candidate) => candidate.index < (match.index ?? 0));
    const id = xmlAttr(match[2] ?? '', 'id');
    const object = `${tag}${id ? `[id="${id.slice(0, 256)}"]` : ''}`;
    unsupportedPaths.add(`${page ? `page[id="${page.id.slice(0, 256)}"]` : 'document'} / ${object}`);
  }
  for (const path of [...unsupportedPaths].sort()) warnings.push(`The edited molecule-only CDXML fallback will drop unsupported object at ${path}.`);
  const pageCount = [...session.source.matchAll(/<page\b/g)].length;
  if (pageCount > 1) warnings.push('The edited molecule-only CDXML fallback cannot retain multiple page boundaries.');
  if (/<(?:t|arrow)\b/.test(session.source)) warnings.push('The edited molecule-only CDXML fallback cannot retain page text and reaction annotations.');
  return warnings;
}

function cdxmlMoleculeKey(molecule: MoleculeDto): string {
  return JSON.stringify({
    structure: moleculeStructureKey(molecule),
    atoms: molecule.atoms.map((atom) => [atom.id, atom.x, atom.y, atom.display_label, atom.wildcard_label, atom.color]),
    bonds: molecule.bonds.map((bond) => [bond.either, bond.query, bond.style, bond.color]),
    drawing: molecule.drawing,
    sru: molecule.sru,
    sgroups: molecule.sgroups,
  });
}

export function captureRichCdxmlSession(source: string, sourcePath: string, molecule: MoleculeDto): RichCdxmlSession {
  const detachedMolecule = JSON.parse(JSON.stringify(molecule)) as MoleculeDto;
  return { source, sourcePath, moleculeKey: cdxmlMoleculeKey(molecule), molecule: detachedMolecule };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlAttr(tag: string, key: string): string | undefined {
  const match = tag.match(new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
  return match?.[1] ?? match?.[2];
}

function setXmlAttr(tag: string, key: string, value: string): string {
  const escaped = escapeXml(value);
  const pattern = new RegExp(`(\\b${key}\\s*=\\s*)("[^"]*"|'[^']*')`);
  if (pattern.test(tag)) return tag.replace(pattern, `$1"${escaped}"`);
  return tag.replace(/\s*\/>$/, ` ${key}="${escaped}"/>`);
}

function removeXmlAttr(tag: string, key: string): string {
  return tag.replace(new RegExp(`\\s+${key}\\s*=\\s*(?:"[^"]*"|'[^']*')`), '');
}

function updateOptionalXmlAttr(tag: string, key: string, value: string | undefined): string {
  return value === undefined || value === '' ? removeXmlAttr(tag, key) : setXmlAttr(tag, key, value);
}

const ATOMIC_NUMBERS = ATOMIC_NUMBERS_BY_ELEMENT;

function bondKey(from: number, to: number): string {
  return from < to ? `${from}:${to}` : `${to}:${from}`;
}

type Atom = MoleculeDto['atoms'][number];
type Bond = MoleculeDto['bonds'][number];

interface XmlElement {
  name: string;
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
  parent?: XmlElement;
  children: XmlElement[];
}

/** Element offsets of the source text, so that edits leave every other byte alone. */
function scanXml(source: string): XmlElement[] | null {
  const elements: XmlElement[] = [];
  const stack: XmlElement[] = [];
  // A tag holds no "<" and a comment runs to its end or the end of the file, so
  // that a damaged file is scanned once and not once for every "<".
  for (const match of source.matchAll(/<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^<>]*>|<(\/?)([A-Za-z][\w.:-]*)(?:[^<>"']|"[^"]*"|'[^']*')*?(\/?)>/g)) {
    const [tag, closing, name, selfClosing] = match;
    if ((tag.startsWith('<!--') && !tag.endsWith('-->')) || (tag.startsWith('<![CDATA[') && !tag.endsWith(']]>'))) return null;
    if (!name) continue;
    const start = match.index ?? 0;
    const end = start + tag.length;
    if (closing) {
      const open = stack.pop();
      if (!open || open.name !== name) return null;
      open.closeStart = start;
      open.end = end;
      continue;
    }
    const element: XmlElement = { name, start, openEnd: end, closeStart: end, end, parent: stack[stack.length - 1], children: [] };
    element.parent?.children.push(element);
    elements.push(element);
    if (!selfClosing) stack.push(element);
  }
  return stack.length === 0 ? elements : null;
}

function point(value: string | undefined): [number, number] | null {
  const [x, y] = (value ?? '').trim().split(/\s+/).map(Number);
  return Number.isFinite(x) && Number.isFinite(y) ? [x as number, y as number] : null;
}

function shiftNumbers(value: string, dx: number, dy: number): string {
  return value.trim().split(/\s+/).map((part, index) => Math.round((Number(part) + (index % 2 ? dy : dx)) * 10000) / 10000).join(' ');
}

/** Move the label of a node together with the node. */
function shiftLabel(xml: string, dx: number, dy: number): string {
  return xml.replace(/<(?:t|s)\b[^>]*>/g, (tag) => {
    let next = tag;
    for (const key of ['p', 'BoundingBox']) {
      const value = xmlAttr(next, key);
      if (value !== undefined) next = setXmlAttr(next, key, shiftNumbers(value, dx, dy));
    }
    return next;
  });
}

function bondDisplay(bond: Bond): string | undefined {
  if (bond.stereo === 1) return 'WedgeBegin';
  if (bond.stereo === 2 || bond.stereo === 6) return 'WedgedHashBegin';
  return bond.either ? 'Wavy' : undefined;
}

function renderAtomTag(id: number, atom: Atom, hasAromaticBond: boolean): string {
  const attrs = [`id="${id}"`, `p="${atom.x} ${atom.y}"`];
  if (atom.wildcard === true) attrs.push(...cdxmlWildcardAttributes(atom.wildcard_label));
  else attrs.push(`Element="${ATOMIC_NUMBERS[atom.element]}"`);
  if (atom.charge !== 0) attrs.push(`Charge="${atom.charge}"`);
  if (atom.isotope !== undefined) attrs.push(`Isotope="${atom.isotope}"`);
  for (const [key, value] of Object.entries(cdxmlHydrogenAttributes(atom, hasAromaticBond))) attrs.push(`${key}="${value}"`);
  if (atom.atom_map > 0) attrs.push(`Map="${atom.atom_map}"`);
  if (atom.display_label && atom.wildcard !== true) attrs.push(`Label="${escapeXml(atom.display_label)}"`);
  return `<n ${attrs.join(' ')}/>`;
}

function atomIdentity(atom: Atom): string {
  return JSON.stringify([atom.element, atom.charge, atom.isotope, atom.hydrogen_count, atom.radical, atom.atom_map, atom.display_label, atom.wildcard, atom.wildcard_label]);
}

/**
 * Write the edits of the structure into the original CDXML source. Returns null
 * when an edit cannot be placed safely: abbreviations that the editor expanded,
 * changed annotations, or a new component outside every fragment.
 */
function patchRichCdxml(molecule: MoleculeDto, session: RichCdxmlSession): string | null {
  const original = session.molecule;
  if (molecule.atoms.some((atom) => ATOMIC_NUMBERS[atom.element] === undefined && atom.wildcard !== true) || molecule.bonds.some((bond) => ![0, 1, 2, 3, 4].includes(bond.order))) return null;
  if (JSON.stringify(molecule.drawing ?? null) !== JSON.stringify(original.drawing ?? null)) return null;
  // Nor are colours and line styles.
  const looks = ({ atoms, bonds }: MoleculeDto) => new Map([...atoms, ...bonds].map((item) => [item.id, `${item.color ?? ''}:${'style' in item ? item.style ?? '' : ''}`]));
  const looksBefore = looks(original);
  if ([...looks(molecule)].some(([id, look]) => look !== (looksBefore.get(id) ?? ':'))) return null;
  const source = session.source;
  const elements = scanXml(source);
  if (!elements) return null;
  const openTag = (element: XmlElement) => source.slice(element.start, element.openEnd);
  // Fragments inside a node hold the contents of an abbreviation, not the page.
  const fragments = elements.filter((element) => element.name === 'fragment' && element.parent?.name !== 'n');
  const nodes = fragments.flatMap((fragment) => fragment.children.filter((child) => child.name === 'n'));
  if (nodes.length !== original.atoms.length) return null;

  // The editor numbers atoms itself, so nodes are matched by position.
  const positionKey = (x: number, y: number) => `${x.toFixed(2)}:${y.toFixed(2)}`;
  const nodesByPosition = new Map<string, XmlElement[]>();
  for (const node of nodes) {
    const position = point(xmlAttr(openTag(node), 'p'));
    if (!position) return null;
    const key = positionKey(...position);
    nodesByPosition.set(key, [...(nodesByPosition.get(key) ?? []), node]);
  }
  const nodeOf = new Map<number, XmlElement>();
  const sourceIdOf = new Map<number, number>();
  for (const atom of original.atoms) {
    const candidates = nodesByPosition.get(positionKey(atom.x, atom.y)) ?? [];
    // Overlapping nodes: the one with the atom's own id, else file order.
    const index = Math.max(0, candidates.findIndex((node) => Number(xmlAttr(openTag(node), 'id')) === atom.id));
    const [node] = candidates.splice(index, 1);
    const id = node ? Number(xmlAttr(openTag(node), 'id')) : NaN;
    if (!node || !Number.isInteger(id)) return null;
    nodeOf.set(atom.id, node);
    sourceIdOf.set(atom.id, id);
  }
  const bondElements = new Map<string, XmlElement>();
  for (const fragment of fragments) {
    for (const element of fragment.children) {
      if (element.name === 'b') bondElements.set(bondKey(Number(xmlAttr(openTag(element), 'B')), Number(xmlAttr(openTag(element), 'E'))), element);
    }
  }
  const sourceBondKey = (bond: Bond) => bondKey(sourceIdOf.get(bond.from) ?? -1, sourceIdOf.get(bond.to) ?? -1);
  if (bondElements.size !== original.bonds.length || original.bonds.some((bond) => !bondElements.has(sourceBondKey(bond)))) return null;

  // Brackets are not patched into the source document.
  if (JSON.stringify([molecule.sru, molecule.sgroups]) !== JSON.stringify([original.sru, original.sgroups])) return null;

  let nextId = elements.reduce((max, element) => Math.max(max, Number(xmlAttr(openTag(element), 'id')) || 0), 0) + 1;
  const originalAtoms = new Map(original.atoms.map((atom) => [atom.id, atom]));
  const aromaticIds = aromaticAtomIds(molecule);
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const additions = new Map<XmlElement, string[]>();
  const add = (fragment: XmlElement, text: string) => additions.set(fragment, [...(additions.get(fragment) ?? []), text]);

  const atomFragment = new Map<number, XmlElement>();
  for (const atom of molecule.atoms) {
    const node = nodeOf.get(atom.id);
    if (node) atomFragment.set(atom.id, node.parent!);
  }
  // A new atom belongs to the fragment of the atom it is bonded to.
  for (let changed = true; changed;) {
    changed = false;
    for (const bond of molecule.bonds) {
      for (const [from, to] of [[bond.from, bond.to], [bond.to, bond.from]] as const) {
        const fragment = atomFragment.get(from);
        if (fragment && !atomFragment.has(to)) {
          atomFragment.set(to, fragment);
          changed = true;
        }
      }
    }
  }

  const nextAtomIds = new Set(molecule.atoms.map((atom) => atom.id));
  for (const atom of original.atoms) {
    const node = nodeOf.get(atom.id)!;
    if (!nextAtomIds.has(atom.id)) edits.push({ start: node.start, end: node.end, text: '' });
  }
  for (const atom of molecule.atoms) {
    const before = originalAtoms.get(atom.id);
    const node = nodeOf.get(atom.id);
    if (!before || !node) {
      const fragment = atomFragment.get(atom.id);
      if (!fragment) return null;
      sourceIdOf.set(atom.id, nextId);
      add(fragment, renderAtomTag(nextId++, atom, aromaticIds.has(atom.id)));
      continue;
    }
    const moved = before.x !== atom.x || before.y !== atom.y;
    const redefined = atomIdentity(before) !== atomIdentity(atom);
    if (!moved && !redefined) continue;
    let tag = openTag(node);
    if (redefined) {
      // Expanded abbreviations and generic atoms cannot be rewritten in place.
      if (node.children.some((child) => child.name === 'fragment') || before.wildcard === true || atom.wildcard === true) return null;
      if (before.element !== atom.element) tag = setXmlAttr(tag, 'Element', String(ATOMIC_NUMBERS[atom.element]));
      tag = updateOptionalXmlAttr(tag, 'Charge', atom.charge === 0 ? undefined : String(atom.charge));
      tag = updateOptionalXmlAttr(tag, 'Isotope', atom.isotope === undefined ? undefined : String(atom.isotope));
      const hydrogens = cdxmlHydrogenAttributes(atom, aromaticIds.has(atom.id));
      for (const key of ['NumHydrogens', 'Radical', 'AbnormalValence']) tag = updateOptionalXmlAttr(tag, key, hydrogens[key]);
      tag = updateOptionalXmlAttr(tag, 'Map', atom.atom_map > 0 ? String(atom.atom_map) : undefined);
      tag = updateOptionalXmlAttr(tag, 'Label', atom.display_label);
    }
    if (moved) tag = setXmlAttr(tag, 'p', `${atom.x} ${atom.y}`);
    let body = source.slice(node.openEnd, node.end);
    if (redefined) {
      // The old label no longer describes the atom; ChemDraw draws a new one.
      for (const label of node.children.filter((child) => child.name === 't').reverse()) {
        body = body.slice(0, label.start - node.openEnd) + body.slice(label.end - node.openEnd);
      }
    } else if (moved) {
      body = shiftLabel(body, atom.x - before.x, atom.y - before.y);
    }
    edits.push({ start: node.start, end: node.end, text: tag + body });
  }

  const originalBonds = new Map(original.bonds.map((bond) => [bondKey(bond.from, bond.to), bond]));
  const nextBondKeys = new Set(molecule.bonds.map((bond) => bondKey(bond.from, bond.to)));
  for (const bond of original.bonds) {
    if (nextBondKeys.has(bondKey(bond.from, bond.to))) continue;
    const element = bondElements.get(sourceBondKey(bond))!;
    edits.push({ start: element.start, end: element.end, text: '' });
  }
  for (const bond of molecule.bonds) {
    const before = originalBonds.get(bondKey(bond.from, bond.to));
    const fragment = atomFragment.get(bond.from);
    if (!fragment || fragment !== atomFragment.get(bond.to)) return null;
    const from = sourceIdOf.get(bond.from)!;
    const to = sourceIdOf.get(bond.to)!;
    const display = bondDisplay(bond);
    if (!before) {
      add(fragment, `<b id="${nextId++}" B="${from}" E="${to}" Order="${cdxmlBondOrder(bond)}"${display ? ` Display="${display}"` : ''}/>`);
      continue;
    }
    if (before.order === bond.order && before.stereo === bond.stereo && Boolean(before.either) === Boolean(bond.either) && before.query === bond.query && before.from === bond.from) continue;
    const element = bondElements.get(sourceBondKey(before))!;
    let tag = openTag(element);
    tag = setXmlAttr(tag, 'B', String(from));
    tag = setXmlAttr(tag, 'E', String(to));
    tag = setXmlAttr(tag, 'Order', cdxmlBondOrder(bond));
    if (bondDisplay(before) !== display) tag = updateOptionalXmlAttr(tag, 'Display', display);
    edits.push({ start: element.start, end: element.openEnd, text: tag });
  }
  for (const [fragment, added] of additions) {
    if (fragment.closeStart === fragment.end) return null;
    edits.push({ start: fragment.closeStart, end: fragment.closeStart, text: `${added.join('\n')}\n` });
  }

  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((output, edit) => output.slice(0, edit.start) + edit.text + output.slice(edit.end), source);
}

/** Preserve the original document while its chemistry is unchanged or safely patchable. */
export function canPreserveCdxml(molecule: MoleculeDto, filePath: string, session: RichCdxmlSession | null): boolean {
  return Boolean(
    session &&
    filePath.toLowerCase().endsWith('.cdxml') &&
    (cdxmlMoleculeKey(molecule) === session.moleculeKey || patchRichCdxml(molecule, session) !== null),
  );
}

export function serializeCdxmlForPath(molecule: MoleculeDto, filePath: string, session: RichCdxmlSession | null): string {
  if (session && filePath.toLowerCase().endsWith('.cdxml')) {
    if (cdxmlMoleculeKey(molecule) === session.moleculeKey) return session.source;
    const patched = patchRichCdxml(molecule, session);
    if (patched !== null) return patched;
  }
  return exportCdxml(molecule);
}
