import { MoleculeDto } from '../store/types';
import type { QueryBondKind, CdxmlDocument as ContractCdxmlDocument, CdxmlLoss as ContractCdxmlLoss } from '../../../../packages/chematic-contract/src/index';
import { BOLD_MARK, colorTable } from './appearance';
import { renderCdxmlDrawing, renderCdxmlSru } from './cdxmlDrawing';
import { bondLengthOf } from './drawing';
import { derivableMarks } from './wedges';
import { ATOMIC_NUMBERS_BY_ELEMENT, IMPLICIT_HYDROGEN_ELEMENTS } from './chemicalElements';
export type { CdxmlDocument, CdxmlPage, CdxmlText, CdxmlTextRun, CdxmlGraphic, CdxmlGraphicChild, CdxmlTransform, CdxmlContentOrderEntry, CdxmlArrow, CdxmlRawObject } from '../../../../packages/chematic-contract/src/index';
export type { CdxmlLoss, CdxmlLossCode } from '../../../../packages/chematic-contract/src/index';

const ELEMENT_ATOMIC_NUMBERS = ATOMIC_NUMBERS_BY_ELEMENT;

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isXmlAttributeName(value: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(value);
}

type CdxmlDocument = ContractCdxmlDocument;
type CdxmlLoss = ContractCdxmlLoss;

/** Report representational gaps before the supported-subset writer runs. */
export function cdxmlDocumentLosses(document: CdxmlDocument): CdxmlLoss[] {
  const losses: CdxmlLoss[] = [];
  if (!document || !Array.isArray(document.pages) || document.pages.length === 0) return [{ code: 'invalid-page', path: 'pages', message: 'CDXML document must contain at least one page' }];
  for (const [pageIndex, page] of document.pages.entries()) {
    const path = `pages.${pageIndex}`;
    if (!page.id || (page.width !== undefined && (!Number.isFinite(page.width) || page.width <= 0)) || (page.height !== undefined && (!Number.isFinite(page.height) || page.height <= 0))) losses.push({ code: 'invalid-page', path, message: 'Page id and dimensions must be valid' });
    for (const [atomIndex, atom] of page.molecule.atoms.entries()) {
      if (ELEMENT_ATOMIC_NUMBERS[atom.element] === undefined && atom.wildcard !== true) losses.push({ code: 'unsupported-element', path: `${path}.molecule.atoms.${atomIndex}`, message: `CDXML does not support element: ${atom.element}` });
    }
    for (const [bondIndex, bond] of page.molecule.bonds.entries()) if (![0, 1, 2, 3, 4].includes(bond.order)) losses.push({ code: 'unsupported-bond', path: `${path}.molecule.bonds.${bondIndex}`, message: `CDXML does not support bond order: ${bond.order}` });
  }
  return losses;
}

const CDXML_WILDCARD_LABEL = /^(?:\*|G|A|AH|Q|QH|X|XH|M|MH|R|R[1-9][0-9]{0,3})$/;

/** The GenericNickname for a wildcard atom; unknown labels fall back to `*`. */
export function cdxmlWildcardLabel(label: string | null | undefined): string {
  return label && CDXML_WILDCARD_LABEL.test(label) ? label : '*';
}

/** The `<n>` attributes of a wildcard atom: an element list or a nickname. */
export function cdxmlWildcardAttributes(label: string | null | undefined): string[] {
  const list = /^\[(!?)([A-Za-z,]+)\]$/.exec(label ?? '');
  const numbers = list?.[2].split(',').map((symbol) => (Object.hasOwn(ELEMENT_ATOMIC_NUMBERS, symbol) ? ELEMENT_ATOMIC_NUMBERS[symbol] : undefined));
  if (list && numbers?.every((number) => number !== undefined)) {
    return ['NodeType="ElementList"', `ElementList="${list[1] ? 'NOT ' : ''}${numbers.join(' ')}"`];
  }
  return ['NodeType="GenericNickname"', `GenericNickname="${escapeXml(cdxmlWildcardLabel(label))}"`];
}

/** Aromatic bonds are "1.5" and hydrogen bonds "hydrogen" in CDXML. */
export function cdxmlOrder(order: number): string {
  return order === 4 ? '1.5' : order === 0 ? 'hydrogen' : String(order);
}

const CDXML_QUERY_ORDERS: Record<QueryBondKind, string> = {
  any: 'any', 'single-or-double': '1 2', 'single-or-aromatic': '1 1.5', 'double-or-aromatic': '2 1.5',
};

/** The `Order` of a bond, with what a plain order cannot say: a query, a dative arrow. */
export function cdxmlBondOrder(bond: MoleculeDto['bonds'][number]): string {
  if (bond.query && bond.stereo === 0) return CDXML_QUERY_ORDERS[bond.query];
  return bond.style === 'dative' && bond.order === 1 && bond.stereo === 0 ? 'dative' : cdxmlOrder(bond.order);
}

/**
 * `NumHydrogens` and `Radical` for atoms whose hydrogens a reader would
 * otherwise get wrong. Other atoms return nothing, so ChemDraw keeps
 * adjusting their hydrogens during later edits.
 */
export function cdxmlHydrogenAttributes(atom: MoleculeDto['atoms'][number], hasAromaticBond: boolean): Record<string, string> {
  if (atom.wildcard === true || atom.hydrogen_count === undefined || atom.hydrogen_count === null) return {};
  const attributes = { NumHydrogens: String(atom.hydrogen_count) };
  if (atom.radical) {
    // Two unpaired electrons may be a singlet or a triplet. The engine does
    // not say which, so write the open valence without claiming a spin state.
    return atom.radical === 1 ? { ...attributes, Radical: 'Doublet' } : { ...attributes, AbnormalValence: 'yes' };
  }
  const inferred = IMPLICIT_HYDROGEN_ELEMENTS.has(atom.element) && !(hasAromaticBond && atom.element !== 'C');
  return !inferred && atom.hydrogen_count > 0 ? attributes : {};
}

export function aromaticAtomIds(molecule: MoleculeDto): Set<number> {
  return new Set(molecule.bonds.filter((bond) => bond.order === 4).flatMap((bond) => [bond.from, bond.to]));
}

/** The smallest positive id not in `used`; reserves it. */
function reserveId(used: Set<number>): number {
  let id = 1;
  while (used.has(id)) id += 1;
  used.add(id);
  return id;
}

/**
 * CDXML ids must be positive and unique across the fragment and its atoms:
 * RDKit refuses a file whose fragment shares an id with an atom, or whose
 * atom id is 0. Atoms keep their own id where that is allowed.
 */
function writeFragment(
  molecule: MoleculeDto,
  usedIds = new Set(molecule.atoms.map((atom) => atom.id)),
  // Filled with the ids written, for elements that refer to atoms and bonds.
  written: { nodes?: Map<number, number>; bonds?: Map<number, number> } = {},
  table = colorTable(molecule),
): string {
  const fragmentId = reserveId(usedIds);
  const idByAtomId = new Map(molecule.atoms.map((atom) => [atom.id, atom.id > 0 ? atom.id : reserveId(usedIds)]));
  for (const [atomId, id] of idByAtomId) written.nodes?.set(atomId, id);
  const aromaticIds = aromaticAtomIds(molecule);
  const nodes = molecule.atoms.map((atom) => {
    const atomicNumber = ELEMENT_ATOMIC_NUMBERS[atom.element];
    if (atomicNumber === undefined && atom.wildcard !== true) throw new Error(`CDXML does not support element: ${atom.element}`);
    const attrs = [`id="${idByAtomId.get(atom.id)}"`, `p="${atom.x} ${atom.y}"`];
    // Wildcards keep their ChemDraw generic label (A, Q, X, M, R1, ...) so a
    // CDXML round trip does not turn them into carbon.
    if (atom.wildcard === true) attrs.push(...cdxmlWildcardAttributes(atom.wildcard_label));
    else attrs.push(`Element="${atomicNumber}"`);
    if (atom.charge !== 0) attrs.push(`Charge="${atom.charge}"`);
    if (atom.isotope !== undefined) attrs.push(`Isotope="${atom.isotope}"`);
    for (const [key, value] of Object.entries(cdxmlHydrogenAttributes(atom, aromaticIds.has(atom.id)))) attrs.push(`${key}="${value}"`);
    if (atom.atom_map > 0) attrs.push(`Map="${atom.atom_map}"`);
    const color = table.numberOf(atom.color);
    if (color !== null) attrs.push(`color="${color}"`);
    if (atom.display_label && atom.wildcard !== true) attrs.push(`Label="${escapeXml(atom.display_label)}"`);
    return `<n ${attrs.join(' ')}/>`;
  });
  // Double-bond geometry is read back from the coordinates; a mark written
  // beside it would show as a wedge in other software.
  const marks = derivableMarks(molecule);
  const bonds = molecule.bonds.map((bond) => {
    const begin = idByAtomId.get(bond.from);
    const end = idByAtomId.get(bond.to);
    if (begin === undefined || end === undefined) throw new Error(`CDXML bond ${bond.id} references a missing atom`);
    // CDXML writes aromatic bonds as Order="1.5" and hashed wedges as
    // WedgedHashBegin; "4" and "DashBegin" are read back as other bonds.
    const style = bond.order === 1 && bond.stereo === 0 ? bond.style : undefined;
    const attrs = [`B="${begin}"`, `E="${end}"`, `Order="${cdxmlBondOrder(bond)}"`];
    if (style === 'bold') attrs.push('Display="Bold"', BOLD_MARK);
    if (style === 'dashed') attrs.push('Display="Dash"');
    if (style === 'wavy') attrs.push('Display="Wavy"');
    const color = table.numberOf(bond.color);
    if (color !== null) attrs.push(`color="${color}"`);
    if (molecule.sru?.length) {
      const id = reserveId(usedIds);
      written.bonds?.set(bond.id, id);
      attrs.unshift(`id="${id}"`);
    }
    if (bond.stereo === 1 && !marks.has(bond.id)) attrs.push('Display="WedgeBegin"');
    if ((bond.stereo === 2 || bond.stereo === 6) && !marks.has(bond.id)) attrs.push('Display="WedgedHashBegin"');
    if (bond.order === 2 && bond.either) attrs.push('Display="Wavy"');
    return `<b ${attrs.join(' ')}/>`;
  });
  return `<fragment id="${fragmentId}" Name="${escapeXml('chematic-draw')}">\n${nodes.join('\n')}\n${bonds.join('\n')}\n</fragment>`;
}

function renderTextRuns(runs: NonNullable<ContractCdxmlDocument['pages'][number]['text']>[number]['runs']): string {
  return (runs ?? []).map((run) => {
    const attributes = Object.entries(run.attributes ?? {}).map(([key, value]) => {
      if (!isXmlAttributeName(key) || ['id', 'p', 'Label'].includes(key)) throw new Error(`CDXML text run contains an invalid or reserved attribute name: ${key}`);
      return `${key}="${escapeXml(value)}"`;
    });
    return `<s${attributes.length ? ` ${attributes.join(' ')}` : ''}>${escapeXml(run.value)}</s>`;
  }).join('');
}

function renderTextTag(text: NonNullable<ContractCdxmlDocument['pages'][number]['text']>[number]): string {
  const customAttributes = Object.entries(text.attributes ?? {}).map(([key, value]) => {
    if (!isXmlAttributeName(key) || ['id', 'p', 'Label'].includes(key)) throw new Error(`CDXML text contains an invalid or reserved attribute name: ${key}`);
    return `${key}="${escapeXml(value)}"`;
  });
  const prefix = `<t id="${escapeXml(text.id)}" p="${text.x} ${text.y}"${customAttributes.length ? ` ${customAttributes.join(' ')}` : ''}`;
  if (!text.runs?.length) return `${prefix} Label="${escapeXml(text.value)}"/>`;
  return `${prefix}>${renderTextRuns(text.runs)}</t>`;
}

function renderGraphic(graphic: NonNullable<ContractCdxmlDocument['pages'][number]['graphics']>[number]): string {
  const customAttributes = Object.entries(graphic.attributes ?? {}).map(([key, value]) => {
    if (!isXmlAttributeName(key) || ['id', 'Matrix'].includes(key)) throw new Error(`CDXML graphic contains an invalid or reserved attribute name: ${key}`);
    return `${key}="${escapeXml(value)}"`;
  });
  if (graphic.transform) customAttributes.push(`Matrix="${[graphic.transform.a, graphic.transform.b, graphic.transform.c, graphic.transform.d, graphic.transform.tx, graphic.transform.ty].join(' ')}"`);
  const children = (graphic.children ?? []).map((child) => {
    if (!/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(child.name) || child.name === 'graphic') throw new Error(`CDXML graphic contains an invalid child tag: ${child.name}`);
    if (child.content !== undefined && child.content.includes('<')) throw new Error(`CDXML graphic child contains invalid XML content: ${child.name}`);
    const attributes = Object.entries(child.attributes ?? {}).map(([key, value]) => {
      if (!isXmlAttributeName(key)) throw new Error(`CDXML graphic child contains an invalid attribute name: ${key}`);
      return `${key}="${escapeXml(value)}"`;
    });
    const content = child.content === undefined ? '' : escapeXml(child.content);
    return content ? `<${child.name}${attributes.length ? ` ${attributes.join(' ')}` : ''}>${content}</${child.name}>` : `<${child.name}${attributes.length ? ` ${attributes.join(' ')}` : ''}/>`;
  }).join('');
  return children
    ? `<graphic id="${escapeXml(graphic.id)}"${customAttributes.length ? ` ${customAttributes.join(' ')}` : ''}>${children}</graphic>`
    : `<graphic id="${escapeXml(graphic.id)}"${customAttributes.length ? ` ${customAttributes.join(' ')}` : ''}/>`;
}

/** Write pages/fragments and the supported publication annotations. */
export function exportCdxmlDocument(document: CdxmlDocument): string {
  if (!document.pages.length) throw new Error('CDXML document must contain at least one page');
  const pages = document.pages.map((page) => {
    const customAttributes = Object.entries(page.attributes ?? {}).map(([key, value]) => {
    if (!isXmlAttributeName(key) || ['id', 'Width', 'Height', 'Matrix'].includes(key)) throw new Error(`CDXML page contains an invalid or reserved attribute name: ${key}`);
      return `${key}="${escapeXml(value)}"`;
    });
    const attrs = [`id="${escapeXml(page.id)}"`, ...customAttributes];
    if (page.width !== undefined) attrs.push(`Width="${page.width}"`);
    if (page.height !== undefined) attrs.push(`Height="${page.height}"`);
    if (page.transform) attrs.push(`Matrix="${[page.transform.a, page.transform.b, page.transform.c, page.transform.d, page.transform.tx, page.transform.ty].join(' ')}"`);
    const titleKey = `${page.id}-title`;
    const blocks = new Map<string, string>();
    if (page.title) blocks.set(`title:${titleKey}`, renderTextTag({ id: titleKey, x: 0, y: 0, value: page.title, runs: page.titleRuns }));
    for (const item of page.text ?? []) blocks.set(`text:${item.id}`, renderTextTag(item));
    for (const graphic of page.graphics ?? []) blocks.set(`graphic:${graphic.id}`, renderGraphic(graphic));
    for (const arrow of page.arrows ?? []) blocks.set(`arrow:${arrow.id}`, `<arrow id="${escapeXml(arrow.id)}" Begin="${arrow.x1} ${arrow.y1}" End="${arrow.x2} ${arrow.y2}"${arrow.label ? ` Label="${escapeXml(arrow.label)}"` : ''}/>`);
    for (const object of page.objects ?? []) {
      if (!/^[A-Za-z][A-Za-z0-9_.:-]*$/.test(object.tag) || object.tag === 'CDXML' || object.tag === 'page') throw new Error(`CDXML raw object contains an invalid tag: ${object.tag}`);
      if (!new RegExp(`^<${object.tag}(?:\\s|>)`).test(object.rawXml.trim())) throw new Error(`CDXML raw object does not match its tag: ${object.id}`);
      blocks.set(`object:${object.id}`, object.rawXml);
    }
    const fragment = writeFragment(page.molecule);
    const ordered: string[] = [];
    let fragmentWritten = false;
    for (const entry of page.contentOrder ?? []) {
      if (entry.kind === 'fragment') {
        if (!fragmentWritten) { ordered.push(fragment); fragmentWritten = true; }
        continue;
      }
      const block = blocks.get(`${entry.kind}:${entry.id}`);
      if (block) { ordered.push(block); blocks.delete(`${entry.kind}:${entry.id}`); }
    }
    for (const block of blocks.values()) ordered.push(block);
    if (!fragmentWritten) ordered.push(fragment);
    return `<page ${attrs.join(' ')}>\n${ordered.join('\n')}\n</page>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<CDXML>\n${pages}\n</CDXML>`;
}

/** Write the documented, parser-compatible CDXML molecule subset. */
export function exportCdxml(molecule: MoleculeDto): string {
  const usedIds = new Set(molecule.atoms.map((atom) => atom.id));
  const written = { nodes: new Map<number, number>(), bonds: new Map<number, number>() };
  const fragment = writeFragment(molecule, usedIds, written);
  // Readers other than this editor skip fragments that are not on a page.
  const pageId = reserveId(usedIds);
  const content = [
    fragment,
    ...renderCdxmlSru(molecule, written.nodes, written.bonds, () => reserveId(usedIds)),
    ...renderCdxmlDrawing(molecule.drawing, () => reserveId(usedIds), colorTable(molecule).numberOf),
  ].join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<CDXML BondLength="${Math.round(bondLengthOf(molecule) * 100) / 100}">\n${colorTable(molecule).xml}<page id="${pageId}">\n${content}\n</page>\n</CDXML>`;
}
