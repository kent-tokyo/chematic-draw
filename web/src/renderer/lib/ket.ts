/**
 * Ketcher's KET format: molecules, reaction arrows and plain text. KET has a
 * bond length of 1 and y pointing up; the editor uses 40 units and y down.
 */
import { expandKetMonomers } from './ketMonomers';
import type { DrawingArrow } from '../../../../packages/chematic-contract/src/index';
import type { KetExtras, Molecule, MoleculeAtom, MoleculeBond, MoleculeDrawing } from '../../../../packages/chematic-contract/src/index';
import { ATOMIC_NUMBERS_BY_ELEMENT, IMPLICIT_HYDROGEN_ELEMENTS } from './chemicalElements';
import { directionMarks } from './wedges';
import { validateMoleculeDocument } from './documentCommands';

const BOND_LENGTH = 40;
const WILDCARDS = new Set(['*', 'A', 'AH', 'Q', 'QH', 'M', 'MH', 'X', 'XH', 'R',
  // Ketcher's generic groups (any group, acyclic, cyclic, alkyl and so on).
  'G', 'GH', 'G*', 'GH*', 'ACY', 'ACH', 'ABC', 'ABH', 'AYL', 'AYH', 'ALK', 'ALH', 'AEL', 'AEH', 'AHC', 'AHH', 'AOX', 'AOH',
  'CYC', 'CYH', 'CAL', 'CAH', 'CBC', 'CBH', 'CEL', 'CEH', 'CHC', 'CHH', 'CXX', 'CXH', 'HAR', 'HAH', 'ARY', 'ARH',
  // Ketcher's special atoms.
  'H+', 'Pol', 'Mod']);
/** KET stereo codes for a wedge and a hash; `from` is the narrow end in both formats. */
/** Elements outside the core's implicit-hydrogen set that KET readers still fill. */
const OTHER_VALENCES: Readonly<Record<string, number>> = { Si: 4, Ge: 4, As: 3, Se: 2 };
const RADICAL_VALENCES: Readonly<Record<string, number>> = { ...OTHER_VALENCES, B: 3, C: 4, N: 3, O: 2, P: 3, S: 2, F: 1, Cl: 1, Br: 1, I: 1 };
const KET_UP = 1;
const KET_DOWN = 6;
/** A double bond whose cis/trans is left open. */
const KET_EITHER_DOUBLE = 3;
const KET_HYDROGEN = 10;

interface KetAtom { label?: string; type?: string; location?: number[]; charge?: number; isotope?: number; radical?: number; mapping?: number; implicitHCount?: number; [key: string]: unknown }
interface KetBond { type?: number; atoms: number[]; stereo?: number; [key: string]: unknown }
interface KetSgroup { atoms?: number[]; [key: string]: unknown }
interface KetMolecule { type?: string; atoms?: KetAtom[]; bonds?: KetBond[]; sgroups?: KetSgroup[]; [key: string]: unknown }
interface KetPoint { x: number; y: number }
interface KetNode { $ref?: string; type?: string; data?: { pos?: KetPoint[]; content?: string; position?: KetPoint; mode?: string } }

/** Atom keys the editor reads itself; every other key is kept as it is. */
const ATOM_KEYS = new Set(['label', 'location', 'charge', 'isotope', 'radical', 'mapping', 'implicitHCount', 'selected']);
const BOND_KEYS = new Set(['type', 'atoms', 'stereo', 'selected']);
/** KET query and special bond types, and the order the editor draws them with. */
const BOND_ORDERS: Readonly<Record<number, number>> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 1, 6: 1, 7: 2, 8: 1, 9: 1, 10: 0 };

const others = (source: object, known: ReadonlySet<string>) => Object.fromEntries(Object.entries(source).filter(([key]) => !known.has(key)));

/** `[C,N,O]`, or `[!C,N,O]` for the elements an atom may not be; undefined when an entry is not an element. */
function elementListLabel(elements: unknown, not: boolean): string | undefined {
  if (!Array.isArray(elements) || !elements.length || !elements.every((symbol) => typeof symbol === 'string' && Object.hasOwn(ATOMIC_NUMBERS_BY_ELEMENT, symbol))) return undefined;
  return `[${not ? '!' : ''}${elements.join(',')}]`;
}

function ketElementList(label: string | null | undefined): KetAtom | undefined {
  const list = /^\[(!?)([A-Za-z,]+)\]$/.exec(label ?? '');
  return list ? { type: 'atom-list', elements: list[2].split(','), ...(list[1] ? { notList: true } : {}) } : undefined;
}

function arrowKind(mode: unknown): DrawingArrow['kind'] {
  const name = typeof mode === 'string' ? mode : '';
  return name.includes('equilibrium') ? 'equilibrium' : name === 'retrosynthetic' ? 'retro'
    : name === 'failed' ? 'failed' : name.startsWith('both-ends') ? 'resonance' : name.endsWith('half-angle') ? 'fishhook' : 'forward';
}

const KET_ARROW_MODES: Record<DrawingArrow['kind'], string> = {
  forward: 'open-angle', equilibrium: 'equilibrium-filled-half-bow', retro: 'retrosynthetic',
  resonance: 'both-ends-filled-triangle', failed: 'failed', fishhook: 'elliptical-arc-arrow-open-half-angle',
};

function plainText(content: string): string {
  const parsed = JSON.parse(content) as { blocks?: Array<{ text?: string }> };
  return (parsed.blocks ?? []).map((block) => block.text ?? '').join('\n');
}

export function isKet(text: string): boolean {
  return /^\s*\{/.test(text) && /"root"\s*:/.test(text) && /"nodes"\s*:/.test(text);
}

export function parseKet(text: string): Molecule {
  const document = expandKetMonomers(JSON.parse(text) as { root?: { nodes?: KetNode[] } } & Record<string, unknown>);
  const nodes = document.root?.nodes;
  if (!Array.isArray(nodes)) throw new Error('KET file has no root node list');
  const atoms: MoleculeAtom[] = [];
  const bonds: MoleculeBond[] = [];
  const drawing: MoleculeDrawing = { texts: [], arrows: [], brackets: [] };
  const toX = (x: number) => x * BOND_LENGTH;
  const toY = (y: number) => (y === 0 ? 0 : -y * BOND_LENGTH);
  const extras: KetExtras = { molecules: {}, sgroups: [], nodes: [] };
  let molecules = 0;
  const sru: NonNullable<Molecule['sru']> = [];
  const superatoms: NonNullable<Molecule['sgroups']> = [];

  for (const node of nodes) {
    if (node.$ref !== undefined) {
      const molecule = document[node.$ref] as KetMolecule | undefined;
      if (molecule?.type !== 'molecule') throw new Error(`KET ${molecule?.type ?? 'object'} is not supported`);
      const ketNode = molecules++;
      const settings = others(molecule, new Set(['type', 'atoms', 'bonds', 'sgroups']));
      if (Object.keys(settings).length) extras.molecules[ketNode] = settings;
      const offset = atoms.length;
      const count = molecule.atoms?.length ?? 0;
      for (const atom of molecule.atoms ?? []) {
        // An atom list or R-group label has a type and no element.
        const typed = atom.type === 'atom-list' || atom.type === 'rg-label';
        const list = atom.type === 'atom-list' ? elementListLabel(atom.elements, atom.notList === true) : undefined;
        const written = atom.label ?? list ?? (typed ? (atom.type === 'rg-label' ? 'R' : 'A') : atom.type) ?? '?';
        const hydrogenIsotope = written === 'D' ? 2 : written === 'T' ? 3 : undefined;
        const label = hydrogenIsotope ? 'H' : written;
        const wildcard = typed || WILDCARDS.has(label);
        if (!wildcard && !Object.hasOwn(ATOMIC_NUMBERS_BY_ELEMENT, label)) throw new Error(`KET atom "${label}" is not supported`);
        const [x = 0, y = 0] = atom.location ?? [];
        const kept = others(atom, ATOM_KEYS);
        atoms.push({
          id: atoms.length, element: wildcard ? 'C' : label, x: toX(x), y: toY(y),
          charge: atom.charge ?? 0, atom_map: atom.mapping ?? 0, ket_node: ketNode,
          ...(wildcard ? { wildcard: true, wildcard_label: label, display_label: label } : {}),
          ...(Object.keys(kept).length ? { ket: kept } : {}),
          ...(atom.isotope || hydrogenIsotope ? { isotope: atom.isotope || hydrogenIsotope } : {}),
          ...(atom.implicitHCount !== undefined ? { hydrogen_count: atom.implicitHCount } : {}),
          // KET: 1 singlet, 2 doublet, 3 triplet. The editor counts unpaired electrons.
          ...(atom.radical ? { radical: atom.radical === 2 ? 1 : 2 } : {}),
        });
      }
      for (const bond of molecule.bonds ?? []) {
        const [from, to] = bond.atoms;
        // A custom query bond states its query instead of a type.
        const custom = bond.type === undefined && bond.customQuery !== undefined;
        const order = custom ? 1 : BOND_ORDERS[bond.type ?? 0];
        if (order === undefined) throw new Error(`KET bond type ${bond.type} is not supported`);
        if (!(from >= 0 && from < count && to >= 0 && to < count)) throw new Error('KET bond refers to a missing atom');
        const stereo = bond.type === 1 ? (bond.stereo === KET_UP ? 1 : bond.stereo === KET_DOWN ? 2 : 0) : 0;
        const either = bond.type === 2 && bond.stereo === KET_EITHER_DOUBLE;
        const kept: Record<string, unknown> = others(bond, BOND_KEYS);
        if (!custom && bond.type !== order && bond.type !== KET_HYDROGEN) kept.type = bond.type;
        if (bond.stereo && !stereo && !either) kept.stereo = bond.stereo;
        bonds.push({
          id: bonds.length, from: offset + from, to: offset + to, order, stereo,
          ...(either ? { either: true } : {}),
          ...(Object.keys(kept).length ? { ket: kept } : {}),
        });
      }
      for (const { atoms: members = [], ...data } of molecule.sgroups ?? []) {
        // A plain repeating unit is shown and edited; other S-groups are only kept.
        if (data.type === 'SRU' && Object.keys(data).every((key) => ['type', 'subscript', 'connectivity'].includes(key))) {
          const connectivity = String(data.connectivity ?? 'HT').toLowerCase();
          sru.push({
            id: `sru-${sru.length + 1}`, atoms: members.map((i) => offset + i), label: String(data.subscript ?? 'n'),
            connect: connectivity === 'hh' || connectivity === 'eu' ? connectivity : 'ht',
          });
          continue;
        }
        if (data.type === 'SUP' || data.type === 'DAT') {
          const { type, name, fieldName, fieldData, ...settings } = data;
          superatoms.push({
            id: `sg-${superatoms.length + 1}`, type, atoms: members.map((i) => offset + i),
            ...(type === 'SUP' ? { label: String(name ?? '') } : { field: String(fieldName ?? ''), label: String(fieldData ?? '') }),
            ...(Object.keys(settings).length ? { ket: settings } : {}),
          });
          continue;
        }
        extras.sgroups.push({ node: ketNode, atoms: members.map((i) => offset + i), data });
      }
    } else if (node.type === 'arrow' && node.data?.pos?.length === 2) {
      const [start, end] = node.data.pos;
      const kept = others(node.data, new Set(['pos']));
      drawing.arrows.push({
        id: `arrow-${drawing.arrows.length + 1}`, x1: toX(start.x), y1: toY(start.y), x2: toX(end.x), y2: toY(end.y),
        kind: arrowKind(node.data.mode),
        ket: kept,
      });
    } else if (node.type === 'text' && node.data?.content && node.data.position) {
      const value = plainText(node.data.content);
      if (value) drawing.texts.push({ id: `text-${drawing.texts.length + 1}`, x: toX(node.data.position.x), y: toY(node.data.position.y), text: value, ket: node.data.content });
    } else {
      // Plus signs, images and shapes are not drawn here, only kept.
      extras.nodes.push(node);
    }
  }
  // A wedge beside a double bond is drawn as such here, not a direction mark.
  const drawn = directionMarks({ atoms, bonds });
  for (const bond of bonds) if (drawn.has(bond.id)) bond.ket = { ...bond.ket, wedge: true };
  // The core has no radical field: a radical is an atom with fewer hydrogens.
  for (const atom of atoms) {
    if (atom.hydrogen_count !== undefined || atom.wildcard || atom.charge) continue;
    const valence = atom.radical ? RADICAL_VALENCES[atom.element] : OTHER_VALENCES[atom.element];
    if (valence === undefined) continue;
    const used = bonds.filter((bond) => bond.from === atom.id || bond.to === atom.id).reduce((sum, bond) => sum + bond.order, 0);
    atom.hydrogen_count = Math.max(0, valence - used - (atom.radical ?? 0));
  }
  // Bond ids must not collide with atom ids, as in molecules from the core.
  bonds.forEach((bond) => { bond.id += atoms.length; });
  const annotated = drawing.texts.length + drawing.arrows.length > 0;
  const kept = Object.keys(extras.molecules).length + extras.sgroups.length + extras.nodes.length > 0;
  const molecule = { atoms, bonds, ...(annotated ? { drawing } : {}), ...(kept ? { ket: extras } : {}), ...(sru.length ? { sru } : {}), ...(superatoms.length ? { sgroups: superatoms } : {}) };
  const errors = validateMoleculeDocument(molecule);
  if (errors.length > 0) throw new Error(`KET file is invalid: ${errors[0]}`);
  return molecule;
}

/**
 * Whether a KET file holds bonds or atoms that the editor shows as something
 * simpler (query and coordination bonds, R-group labels). They are kept
 * when saving KET, but chemistry treats them as the simpler form.
 */
export function ketSimplifiesContent(text: string): boolean {
  try {
    const molecule = parseKet(text);
    return molecule.bonds.some((bond) => bond.ket?.type !== undefined || bond.ket?.customQuery !== undefined) || molecule.atoms.some((atom) => atom.ket?.type !== undefined && !/^\[/.test(atom.wildcard_label ?? ''));
  } catch {
    return false;
  }
}

/**
 * Atoms grouped into the KET molecules to write: each connected structure, and
 * structures that shared a molecule in the opened file stay together.
 */
function ketGroups(molecule: Molecule): MoleculeAtom[][] {
  const parent = new Map(molecule.atoms.map((atom) => [atom.id, atom.id]));
  const find = (id: number): number => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const join = (a: number, b: number) => parent.set(find(a), find(b));
  for (const bond of molecule.bonds) join(bond.from, bond.to);
  const first = new Map<number, number>();
  for (const atom of molecule.atoms) {
    if (atom.ket_node === undefined) continue;
    if (first.has(atom.ket_node)) join(atom.id, first.get(atom.ket_node)!);
    else first.set(atom.ket_node, atom.id);
  }
  const groups = new Map<number, MoleculeAtom[]>();
  for (const atom of molecule.atoms) {
    const root = find(atom.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(atom);
  }
  return [...groups.values()];
}

export function writeKet(molecule: Molecule): string {
  const toX = (x: number) => x / BOND_LENGTH;
  const toY = (y: number) => (y === 0 ? 0 : -y / BOND_LENGTH);
  const aromatic = new Set(molecule.bonds.filter((bond) => bond.order === 4).flatMap((bond) => [bond.from, bond.to]));
  const writeAtom = (atom: MoleculeAtom): KetAtom => {
    // Only state hydrogens that a reader would not infer by itself.
    const inferred = IMPLICIT_HYDROGEN_ELEMENTS.has(atom.element) && !(aromatic.has(atom.id) && atom.element !== 'C') && !atom.radical;
    const kept = atom.ket ?? {};
    // A list or R-group label stands in place of the element while the atom is still a wildcard.
    const typed = atom.wildcard && kept.type !== undefined;
    const list = atom.wildcard && !typed ? ketElementList(atom.wildcard_label) : undefined;
    return {
      ...(typed ? {} : list ?? { label: atom.wildcard ? (atom.wildcard_label && WILDCARDS.has(atom.wildcard_label) ? atom.wildcard_label : 'A') : atom.element }),
      ...(typed ? kept : others(kept, new Set(['type', 'elements', '$refs']))),
      location: [toX(atom.x), toY(atom.y), 0],
      ...(atom.charge ? { charge: atom.charge } : {}),
      ...(atom.isotope !== undefined ? { isotope: atom.isotope } : {}),
      ...(atom.radical ? { radical: atom.radical === 1 ? 2 : 1 } : {}),
      ...(atom.atom_map ? { mapping: atom.atom_map } : {}),
      ...(!atom.wildcard && !inferred && atom.hydrogen_count !== undefined && atom.hydrogen_count !== null && (atom.hydrogen_count > 0 || atom.radical)
        ? { implicitHCount: atom.hydrogen_count } : {}),
    };
  };
  const marks = directionMarks(molecule);
  const writeBond = (bond: MoleculeBond, index: Map<number, number>): KetBond => {
    const { type, stereo, wedge: drawnWedge, ...kept } = (bond.ket ?? {}) as { type?: number; stereo?: number; wedge?: boolean; [key: string]: unknown };
    // A kept type or stereo applies until the user changes the bond.
    const sameType = type !== undefined && BOND_ORDERS[type] === bond.order;
    const wedge = (bond.stereo === 1 || bond.stereo === 2) && (drawnWedge || !marks.has(bond.id)) ? (bond.stereo === 1 ? KET_UP : KET_DOWN) : undefined;
    const written = wedge ?? (bond.order === 2 && bond.either ? KET_EITHER_DOUBLE : bond.stereo === 0 ? stereo : undefined);
    return {
      ...kept,
      ...(kept.customQuery === undefined ? { type: sameType ? type : bond.order === 0 ? KET_HYDROGEN : bond.order } : {}),
      atoms: [index.get(bond.from)!, index.get(bond.to)!],
      ...(written ? { stereo: written } : {}),
    };
  };
  const molecules: Record<string, KetMolecule> = {};
  ketGroups(molecule).forEach((group, i) => {
    const index = new Map(group.map((atom, at) => [atom.id, at]));
    const source = group.find((atom) => atom.ket_node !== undefined)?.ket_node;
    // An S-group that lost an atom no longer describes anything.
    const sgroups: KetSgroup[] = (molecule.ket?.sgroups ?? [])
      .filter((sgroup) => sgroup.atoms.length && sgroup.atoms.every((id) => index.has(id)))
      .map((sgroup) => ({ ...sgroup.data, atoms: sgroup.atoms.map((id) => index.get(id)!) }));
    for (const { type, atoms, label, field, ket } of molecule.sgroups ?? []) {
      if (!atoms.length || !atoms.every((id) => index.has(id))) continue;
      sgroups.push({ ...ket, type, atoms: atoms.map((id) => index.get(id)!), ...(type === 'SUP' ? { name: label } : { fieldName: field ?? '', fieldData: label }) });
    }
    for (const unit of molecule.sru ?? []) {
      // A unit lies within one molecule.
      if (!unit.atoms.length || !unit.atoms.every((id) => index.has(id))) continue;
      sgroups.push({ type: 'SRU', atoms: unit.atoms.map((id) => index.get(id)!), subscript: unit.label, connectivity: unit.connect.toUpperCase() });
    }
    molecules[`mol${i}`] = {
      type: 'molecule',
      ...(source === undefined ? {} : molecule.ket?.molecules[source]),
      atoms: group.map(writeAtom),
      bonds: molecule.bonds.filter((bond) => index.has(bond.from)).map((bond) => writeBond(bond, index)),
      ...(sgroups.length ? { sgroups } : {}),
    };
  });
  const arrows: KetNode[] = (molecule.drawing?.arrows ?? []).map((arrow) => ({
    type: 'arrow',
    data: {
      // The opened file's arrow style applies until the user changes the kind.
      ...(arrow.ket && arrowKind(arrow.ket.mode) === arrow.kind
        ? arrow.ket
        : { mode: KET_ARROW_MODES[arrow.kind] }),
      pos: [{ x: toX(arrow.x1), y: toY(arrow.y1) }, { x: toX(arrow.x2), y: toY(arrow.y2) }].map((point) => ({ ...point, z: 0 })),
    },
  }));
  const texts: KetNode[] = (molecule.drawing?.texts ?? []).map((item, i) => {
    const position = { x: toX(item.x), y: toY(item.y), z: 0 };
    // Keep the opened file's formatting while the words are the same.
    if (item.ket !== undefined && plainText(item.ket) === item.text) return { type: 'text', data: { content: item.ket, position } };
    const blocks = item.text.split('\n').map((line, row) => ({
      key: `t${i}-${row}`, text: line, type: 'unstyled', depth: 0, inlineStyleRanges: [], entityRanges: [], data: {},
    }));
    return { type: 'text', data: { content: JSON.stringify({ blocks, entityMap: {} }), position } };
  });
  return JSON.stringify({
    root: { nodes: [...Object.keys(molecules).map(($ref) => ({ $ref })), ...arrows, ...texts, ...(molecule.ket?.nodes ?? [])] },
    ...molecules,
  }, null, 2);
}
