/**
 * Pure drawing operations: where a new bond goes, what a click on a bond does,
 * how a ring attaches, and how pasted structures join the drawing. Each takes
 * a document and returns the next one, so every gesture is one undo step.
 */
import { filterDrawing, itemsOf, selectDrawing } from './pageObjects';
import type { MoleculeDto } from '../store/types';
import { Tool } from '../store/types';
import { adjustEditedHydrogens, bondBetween, nextAtomId, nextBondId, removeItems } from '../../../../packages/chematic-contract/src/index';
import { mergeTemplateIntoMolecule } from './templateMerge';

/** Bond length of structures the engine lays out, used when there is no bond yet. */
export const DEFAULT_BOND_LENGTH = 40;

type Point = { x: number; y: number };
type Atom = MoleculeDto['atoms'][number];
type Bond = MoleculeDto['bonds'][number];

export interface BondKind { order: number; stereo: number }

const BOND_TOOLS: Readonly<Record<string, BondKind>> = {
  [Tool.Bond_Single]: { order: 1, stereo: 0 },
  [Tool.Bond_Double]: { order: 2, stereo: 0 },
  [Tool.Bond_Triple]: { order: 3, stereo: 0 },
  [Tool.Bond_Aromatic]: { order: 4, stereo: 0 },
  [Tool.Bond_Wedge]: { order: 1, stereo: 1 },
  [Tool.Bond_Dash]: { order: 1, stereo: 2 },
};

export const bondKindForTool = (tool: string): BondKind | null => BOND_TOOLS[tool] ?? null;

/** Median length of the existing bonds, so new parts match an opened file. */
export function bondLengthOf(molecule: MoleculeDto): number {
  const atoms = new Map(molecule.atoms.map((atom) => [atom.id, atom]));
  const lengths: number[] = [];
  for (const bond of molecule.bonds) {
    const from = atoms.get(bond.from);
    const to = atoms.get(bond.to);
    if (from && to) {
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length > 0) lengths.push(length);
    }
  }
  if (lengths.length === 0) return DEFAULT_BOND_LENGTH;
  lengths.sort((a, b) => a - b);
  return lengths[Math.floor(lengths.length / 2)];
}

const newAtom = (id: number, point: Point, element = 'C'): Atom => ({ id, element, x: point.x, y: point.y, charge: 0, atom_map: 0 });

const at = (origin: Point, angle: number, length: number): Point => ({
  x: origin.x + length * Math.cos(angle),
  y: origin.y + length * Math.sin(angle),
});

const TAU = Math.PI * 2;
const normalize = (angle: number) => ((angle % TAU) + TAU) % TAU;
const angleBetween = (a: number, b: number) => Math.min(normalize(a - b), normalize(b - a));

function neighbors(molecule: MoleculeDto, atomId: number): Array<{ atom: Atom; bond: Bond }> {
  const atoms = new Map(molecule.atoms.map((atom) => [atom.id, atom]));
  return molecule.bonds.flatMap((bond) => {
    if (bond.from !== atomId && bond.to !== atomId) return [];
    const atom = atoms.get(bond.from === atomId ? bond.to : bond.from);
    return atom ? [{ atom, bond }] : [];
  });
}

/**
 * Direction (radians, y down) of the next bond from an atom: a zigzag chain at
 * 120 degrees, straight on for a triple bond, otherwise the widest free gap.
 */
export function sproutAngle(molecule: MoleculeDto, atomId: number, order = 1): number {
  const atom = molecule.atoms.find((candidate) => candidate.id === atomId);
  if (!atom) return 0;
  const around = neighbors(molecule, atomId);
  const angleTo = (other: Atom) => Math.atan2(other.y - atom.y, other.x - atom.x);
  if (around.length === 0) return -Math.PI / 6;
  if (around.length === 1) {
    const [{ atom: previous, bond }] = around;
    const back = angleTo(previous);
    if (order === 3 || bond.order === 3 || (order === 2 && bond.order === 2)) return back + Math.PI;
    const choices = [back + (2 * Math.PI) / 3, back - (2 * Math.PI) / 3];
    const others = neighbors(molecule, previous.id).filter((item) => item.atom.id !== atomId);
    if (others.length > 0) {
      // Trans to the chain already drawn: away from the neighbour's substituent.
      const length = Math.hypot(previous.x - atom.x, previous.y - atom.y);
      const distance = (angle: number) => {
        const point = at(atom, angle, length);
        return Math.min(...others.map((item) => Math.hypot(item.atom.x - point.x, item.atom.y - point.y)));
      };
      return distance(choices[0]) >= distance(choices[1]) ? choices[0] : choices[1];
    }
    // Keep a new chain horizontal: the choice closest to the horizontal wins.
    const tilt = (angle: number) => Math.abs(Math.sin(angle));
    if (Math.abs(tilt(choices[0]) - tilt(choices[1])) > 1e-6) return tilt(choices[0]) < tilt(choices[1]) ? choices[0] : choices[1];
    return Math.sin(choices[0]) < Math.sin(choices[1]) ? choices[0] : choices[1];
  }
  const taken = around.map((item) => normalize(angleTo(item.atom))).sort((a, b) => a - b);
  let best = 0;
  let widest = -1;
  taken.forEach((angle, index) => {
    const next = index === taken.length - 1 ? taken[0] + TAU : taken[index + 1];
    if (next - angle > widest) {
      widest = next - angle;
      best = angle + (next - angle) / 2;
    }
  });
  return best;
}

/** Delete the selected atoms, bonds and page objects. */
export function removeSelected(molecule: MoleculeDto): MoleculeDto {
  const ids = (items: readonly { id: number; selected?: boolean }[]) => items.filter((item) => item.selected).map((item) => item.id);
  const next = removeItems(molecule, ids(molecule.atoms), ids(molecule.bonds));
  return next.drawing ? { ...next, drawing: filterDrawing(next.drawing, (item) => !item.selected) } : next;
}

/** Add a carbon bonded to an atom. */
export function sproutBond(molecule: MoleculeDto, atomId: number, kind: BondKind, element = 'C'): { molecule: MoleculeDto; atomId: number } {
  const from = molecule.atoms.find((atom) => atom.id === atomId);
  if (!from) return { molecule, atomId };
  const point = at(from, sproutAngle(molecule, atomId, kind.order), bondLengthOf(molecule));
  return connectNewAtom(molecule, atomId, point, kind, element);
}

function connectNewAtom(molecule: MoleculeDto, fromId: number, point: Point, kind: BondKind, element = 'C') {
  const id = nextAtomId(molecule);
  const next: MoleculeDto = {
    ...molecule,
    atoms: [...molecule.atoms, newAtom(id, point, element)],
    bonds: [...molecule.bonds, { id: nextBondId(molecule), from: fromId, to: id, order: kind.order, stereo: kind.stereo }],
  };
  return { molecule: adjustEditedHydrogens(molecule, next), atomId: id };
}

/** End point of a bond dragged from an atom: fixed length, 15 degree steps. */
export function dragEnd(molecule: MoleculeDto, fromId: number, target: Point): Point | null {
  const from = molecule.atoms.find((atom) => atom.id === fromId);
  if (!from) return null;
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(target.y - from.y, target.x - from.x) / step) * step;
  return at(from, angle, bondLengthOf(molecule));
}

/** Release a bond drag over empty canvas: bond to a new (or coinciding) atom. */
export function dragBond(molecule: MoleculeDto, fromId: number, target: Point, kind: BondKind): MoleculeDto {
  const end = dragEnd(molecule, fromId, target);
  if (!end) return molecule;
  const reach = bondLengthOf(molecule) * 0.25;
  const existing = molecule.atoms.find((atom) => atom.id !== fromId && Math.hypot(atom.x - end.x, atom.y - end.y) <= reach);
  if (!existing) return connectNewAtom(molecule, fromId, end, kind).molecule;
  if (bondBetween(molecule, fromId, existing.id)) return molecule;
  return adjustEditedHydrogens(molecule, {
    ...molecule,
    bonds: [...molecule.bonds, { id: nextBondId(molecule), from: fromId, to: existing.id, order: kind.order, stereo: kind.stereo }],
  });
}

/** A bond drawn on empty canvas: two carbons centred on the click. */
export function freeBond(molecule: MoleculeDto, center: Point, kind: BondKind): MoleculeDto {
  const length = bondLengthOf(molecule);
  const angle = kind.order === 3 ? 0 : -Math.PI / 6;
  const start = at(center, angle + Math.PI, length / 2);
  const id = nextAtomId(molecule);
  return {
    ...molecule,
    atoms: [...molecule.atoms, newAtom(id, start), newAtom(id + 1, at(start, angle, length))],
    bonds: [...molecule.bonds, { id: nextBondId(molecule), from: id, to: id + 1, order: kind.order, stereo: kind.stereo }],
  };
}

/**
 * Click on a bond with a bond tool. The single tool cycles single, double,
 * triple (and first turns a wedge back into a plain bond); a wedge tool turns
 * an existing wedge around.
 */
export function clickBond(molecule: MoleculeDto, bondId: number, tool: string): MoleculeDto {
  const kind = bondKindForTool(tool);
  const bond = molecule.bonds.find((candidate) => candidate.id === bondId);
  if (!kind || !bond) return molecule;
  let next: Partial<Bond> & { from: number; to: number };
  if (tool === Tool.Bond_Single) {
    const order = bond.stereo !== 0 || bond.either || bond.query || bond.order === 4 ? 1 : (bond.order % 3) + 1;
    next = { from: bond.from, to: bond.to, order, stereo: 0 };
  } else if (kind.stereo !== 0 && bond.order === 1 && bond.stereo === kind.stereo) {
    next = { from: bond.to, to: bond.from, order: 1, stereo: kind.stereo };
  } else {
    next = { from: bond.from, to: bond.to, order: kind.order, stereo: kind.stereo };
  }
  // The KET data, the "either" mark and the query described the old bond.
  const rest: Bond = { ...bond };
  delete rest.either;
  delete rest.query;
  delete rest.ket;
  return adjustEditedHydrogens(molecule, {
    ...molecule,
    bonds: molecule.bonds.map((candidate) => (candidate.id === bondId ? { ...rest, ...next } as Bond : candidate)),
  });
}

export interface RingSpec { sides: number; aromatic: boolean }
export type RingTarget = { atomId: number } | { bondId: number } | { point: Point };

/**
 * Attach a ring: fused along a bond (on the emptier side), sharing an atom, or
 * free at a point. Vertices that land on existing atoms reuse them.
 */
export function placeRing(molecule: MoleculeDto, target: RingTarget, spec: RingSpec): MoleculeDto {
  const { sides, aromatic } = spec;
  const order = aromatic ? 4 : 1;
  const atoms = new Map(molecule.atoms.map((atom) => [atom.id, atom]));
  let length = bondLengthOf(molecule);
  let points: Point[];
  let shared: number[] = [];
  let base = molecule;

  if ('bondId' in target) {
    const bond = molecule.bonds.find((candidate) => candidate.id === target.bondId);
    const a = bond && atoms.get(bond.from);
    const b = bond && atoms.get(bond.to);
    if (!bond || !a || !b) return molecule;
    length = Math.hypot(b.x - a.x, b.y - a.y) || length;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const normal = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    // Count neighbours on each side; the new ring goes where there are fewer.
    let side = 0;
    for (const end of [a, b]) {
      for (const item of neighbors(molecule, end.id)) {
        if (item.atom.id === a.id || item.atom.id === b.id) continue;
        side += Math.sign((item.atom.x - mid.x) * normal.x + (item.atom.y - mid.y) * normal.y);
      }
    }
    const direction = side > 0 ? -1 : 1;
    const apothem = length / (2 * Math.tan(Math.PI / sides));
    const center = { x: mid.x + direction * apothem * normal.x, y: mid.y + direction * apothem * normal.y };
    const radius = length / (2 * Math.sin(Math.PI / sides));
    const start = Math.atan2(a.y - center.y, a.x - center.x);
    let step = TAU / sides;
    if (angleBetween(start + step, Math.atan2(b.y - center.y, b.x - center.x)) > 1e-3) step = -step;
    points = Array.from({ length: sides }, (_, index) => at(center, start + index * step, radius));
    shared = [a.id, b.id];
    if (aromatic && bond.order !== 4) {
      base = { ...molecule, bonds: molecule.bonds.map((item) => (item.id === bond.id ? { ...item, order: 4, stereo: 0 } : item)) };
    }
  } else if ('atomId' in target) {
    let anchor = atoms.get(target.atomId);
    if (!anchor) return molecule;
    const around = neighbors(molecule, anchor.id);
    // An atom with two neighbours cannot take two more aromatic bonds, so the
    // ring hangs from it by a single bond instead.
    if (around.length >= (aromatic ? 2 : 3)) {
      const sprouted = sproutBond(base, anchor.id, { order: 1, stereo: 0 });
      base = sprouted.molecule;
      anchor = base.atoms.find((atom) => atom.id === sprouted.atomId)!;
    }
    const outward = sproutAngle(base, anchor.id);
    const attached = neighbors(base, anchor.id);
    const direction = attached.length === 1
      ? Math.atan2(anchor.y - attached[0].atom.y, anchor.x - attached[0].atom.x)
      : outward;
    const radius = length / (2 * Math.sin(Math.PI / sides));
    const center = at(anchor, direction, radius);
    const start = direction + Math.PI;
    points = Array.from({ length: sides }, (_, index) => at(center, start + (index * TAU) / sides, radius));
    shared = [anchor.id];
  } else {
    const radius = length / (2 * Math.sin(Math.PI / sides));
    points = Array.from({ length: sides }, (_, index) => at(target.point, -Math.PI / 2 + (index * TAU) / sides, radius));
  }

  const newAtoms: Atom[] = [];
  const newBonds: Bond[] = [];
  let atomId = nextAtomId(base);
  let bondId = nextBondId(base);
  const reach = length * 0.35;
  const ids = points.map((point, index) => {
    if (index < shared.length) return shared[index];
    const existing = base.atoms.find((atom) => Math.hypot(atom.x - point.x, atom.y - point.y) <= reach);
    if (existing) return existing.id;
    newAtoms.push(newAtom(atomId, point));
    return atomId++;
  });
  ids.forEach((from, index) => {
    const to = ids[(index + 1) % ids.length];
    if (from !== to && !bondBetween(base, from, to)) newBonds.push({ id: bondId++, from, to, order, stereo: 0 });
  });
  return adjustEditedHydrogens(molecule, {
    ...base,
    atoms: [...base.atoms, ...newAtoms],
    bonds: [...base.bonds, ...newBonds],
  });
}

/**
 * Join a pasted structure to the drawing, to the right of what is there. The
 * pasted atoms come out selected, ready to be moved.
 */
export function pasteInto(molecule: MoleculeDto, pasted: MoleculeDto): MoleculeDto {
  const empty = molecule.atoms.length === 0 && !hasAnnotations(molecule);
  if (empty) return pasted;
  if (pasted.atoms.length === 0 && !hasAnnotations(pasted)) return molecule;
  const length = bondLengthOf(molecule);
  const scale = pasted.bonds.length > 0 ? length / bondLengthOf(pasted) : 1;
  const scaled = pasted.atoms.map((atom) => ({ ...atom, x: atom.x * scale, y: atom.y * scale, selected: true }));
  const bounds = (list: Atom[]) => ({
    left: Math.min(...list.map((atom) => atom.x)),
    right: Math.max(...list.map((atom) => atom.x)),
    middle: (Math.min(...list.map((atom) => atom.y)) + Math.max(...list.map((atom) => atom.y))) / 2,
  });
  // Page objects alone land a little below and right of where they were.
  if (scaled.length === 0) return pasteDrawing(molecule, pasted.drawing!, length / 2, length / 2);
  const source = bounds(scaled);
  const target = molecule.atoms.length > 0 ? bounds(molecule.atoms) : { left: source.left, right: source.left - length * 2, middle: source.middle };
  const dx = target.right + length * 2 - source.left;
  const dy = target.middle - source.middle;
  const kept: MoleculeDto = {
    ...molecule,
    atoms: molecule.atoms.map((atom) => ({ ...atom, selected: false })),
    bonds: molecule.bonds.map((bond) => ({ ...bond, selected: false })),
  };
  const before = new Set(kept.bonds.map((bond) => bond.id));
  const merged = mergeTemplateIntoMolecule(kept, { atoms: scaled, bonds: pasted.bonds }, dx, dy);
  const offset = merged.atoms.length - scaled.length;
  const idMap = new Map(scaled.map((atom, index) => [atom.id, merged.atoms[offset + index].id]));
  const result: MoleculeDto = {
    ...merged,
    atoms: merged.atoms.map((atom, index) => (index < offset ? atom : withoutKetNode(atom))),
    bonds: merged.bonds.map((bond) => ({ ...bond, selected: !before.has(bond.id) })),
  };
  if (pasted.sru?.length) {
    const taken = molecule.sru ?? [];
    const next = taken.reduce((max, unit) => Math.max(max, Number(unit.id.slice(4)) || 0), 0);
    result.sru = [...taken, ...pasted.sru.map((unit, index) => ({ ...unit, id: `sru-${next + index + 1}`, atoms: unit.atoms.map((id) => idMap.get(id)!) }))];
  }
  if (pasted.sgroups?.length) {
    const taken = molecule.sgroups ?? [];
    const next = taken.reduce((max, group) => Math.max(max, Number(group.id.slice(3)) || 0), 0);
    result.sgroups = [...taken, ...pasted.sgroups.map((group, index) => ({ ...group, id: `sg-${next + index + 1}`, atoms: group.atoms.map((id) => idMap.get(id)!) }))];
  }
  if (pasted.drawing) {
    const moved = pasteDrawing(molecule, pasted.drawing, dx, dy, scale, `p${merged.atoms.length}`);
    result.drawing = moved.drawing;
  } else if (molecule.drawing) {
    result.drawing = selectDrawing(molecule, () => false).drawing;
  }
  return result;
}

/** Adds page objects, shifted and scaled; they come out selected. */
function pasteDrawing(molecule: MoleculeDto, pasted: NonNullable<MoleculeDto['drawing']>, dx: number, dy: number, scale = 1, tag = `p${Date.now()}`): MoleculeDto {
  const current = selectDrawing(molecule, () => false).drawing ?? { texts: [], arrows: [], brackets: [] };
  const move = (x: number, y: number) => ({ x: x * scale + dx, y: y * scale + dy });
  const ends = <T extends { id: string; x1: number; y1: number; x2: number; y2: number }>(item: T): T => {
    const from = move(item.x1, item.y1);
    const to = move(item.x2, item.y2);
    return { ...item, x1: from.x, y1: from.y, x2: to.x, y2: to.y, id: `${item.id}-${tag}`, selected: true };
  };
  return {
    ...molecule,
    drawing: {
      texts: [...current.texts, ...pasted.texts.map((item) => ({ ...item, ...move(item.x, item.y), id: `${item.id}-${tag}`, selected: true }))],
      arrows: [...current.arrows, ...pasted.arrows.map(ends)],
      brackets: [...current.brackets, ...pasted.brackets.map(ends)],
      ...((current.shapes || pasted.shapes) && { shapes: [...(current.shapes ?? []), ...(pasted.shapes ?? []).map(ends)] }),
    },
  };
}

/** A pasted atom's KET molecule number would collide with the drawing's. */
function withoutKetNode(atom: Atom): Atom {
  const rest: Atom = { ...atom };
  delete rest.ket_node;
  return rest;
}

function hasAnnotations(molecule: MoleculeDto): boolean {
  const drawing = molecule.drawing;
  return !!drawing && itemsOf(drawing).length > 0;
}

/** Elements set by typing over an atom. */
/** One key over an atom puts a group on it. */
export const HOVER_GROUP_KEYS: Readonly<Record<string, string>> = {
  m: 'Me', e: 'Et', t: 'tBu', r: 'Ph', a: 'Ac', y: 'OMe', k: 'Boc', x: 'CF3', u: 'NO2', q: 'CN', d: 'CO2H', z: 'Bn',
};

export const HOVER_ELEMENT_KEYS: Readonly<Record<string, string>> = {
  c: 'C', n: 'N', o: 'O', s: 'S', p: 'P', f: 'F', i: 'I', h: 'H', l: 'Cl', b: 'Br',
};
