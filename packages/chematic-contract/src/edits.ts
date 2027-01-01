/**
 * The edits every surface shares: the canvas, the embedding API, the command
 * line, the MCP server and the web component. Each function takes a document
 * and returns the next one, or the same one when nothing changes.
 */
import { adjustEditedHydrogens } from './editedHydrogens';
import type { DrawingArrow, DrawingBracket, DrawingShape, DrawingText, Molecule, MoleculeAtom, MoleculeBond, MoleculeDrawing, Sgroup } from './index';

const nextId = (items: readonly { id: number }[]) => items.reduce((max, item) => Math.max(max, item.id), 0) + 1;

export const nextAtomId = (molecule: Molecule) => nextId(molecule.atoms);
export const nextBondId = (molecule: Molecule) => nextId(molecule.bonds);

export function bondBetween(molecule: Molecule, a: number, b: number): MoleculeBond | undefined {
  return molecule.bonds.find((bond) => (bond.from === a && bond.to === b) || (bond.from === b && bond.to === a));
}

/** `items` with the updates on one of them; the same array when they change nothing. */
function updated<T extends { id: number }>(items: T[], id: number, updates: Partial<T>): T[] {
  const item = items.find((candidate) => candidate.id === id);
  if (!item || (Object.keys(updates) as (keyof T)[]).every((key) => Object.is(item[key], updates[key]))) return items;
  return items.map((candidate) => (candidate === item ? { ...item, ...updates } : candidate));
}

export function addAtom(molecule: Molecule, atom: Pick<MoleculeAtom, 'element' | 'x' | 'y'> & Partial<MoleculeAtom>): Molecule {
  return { ...molecule, atoms: [...molecule.atoms, { charge: 0, atom_map: 0, ...atom, id: atom.id ?? nextAtomId(molecule) }] };
}

export function updateAtom(molecule: Molecule, id: number, updates: Partial<MoleculeAtom>): Molecule {
  const atoms = updated(molecule.atoms, id, updates);
  if (atoms === molecule.atoms) return molecule;
  const next = { ...molecule, atoms };
  return 'element' in updates || 'charge' in updates ? adjustEditedHydrogens(molecule, next) : next;
}

/** Ids are reused, so a group must forget an atom when it goes. */
function withoutAtoms<T extends { atoms: number[] }>(groups: T[], gone: ReadonlySet<number>): T[] {
  return groups.map((group) => ({ ...group, atoms: group.atoms.filter((id) => !gone.has(id)) })).filter((group) => group.atoms.length > 0);
}

/** Remove atoms, with the bonds on them, and bonds. */
export function removeItems(molecule: Molecule, atomIds: readonly number[], bondIds: readonly number[] = []): Molecule {
  const goneAtoms = new Set(atomIds);
  const goneBonds = new Set(bondIds);
  const atoms = molecule.atoms.filter((atom) => !goneAtoms.has(atom.id));
  const bonds = molecule.bonds.filter((bond) => !goneBonds.has(bond.id) && !goneAtoms.has(bond.from) && !goneAtoms.has(bond.to));
  if (atoms.length === molecule.atoms.length && bonds.length === molecule.bonds.length) return molecule;
  return adjustEditedHydrogens(molecule, {
    ...molecule,
    atoms,
    bonds,
    ...(molecule.sru && { sru: withoutAtoms(molecule.sru, goneAtoms) }),
    ...(molecule.sgroups && { sgroups: withoutAtoms(molecule.sgroups, goneAtoms) }),
    ...(molecule.ket && { ket: { ...molecule.ket, sgroups: withoutAtoms(molecule.ket.sgroups, goneAtoms) } }),
  });
}

export const removeAtom = (molecule: Molecule, id: number) => removeItems(molecule, [id]);
export const removeBond = (molecule: Molecule, id: number) => removeItems(molecule, [], [id]);

/** Join two atoms; atoms that are already joined stay as they are. */
export function addBond(molecule: Molecule, bond: Pick<MoleculeBond, 'from' | 'to'> & Partial<MoleculeBond>): Molecule {
  if (bondBetween(molecule, bond.from, bond.to)) return molecule;
  return adjustEditedHydrogens(molecule, {
    ...molecule,
    bonds: [...molecule.bonds, { order: 1, stereo: 0, ...bond, id: bond.id ?? nextBondId(molecule) }],
  });
}

export function updateBond(molecule: Molecule, id: number, updates: Partial<MoleculeBond>): Molecule {
  // A new order or wedge replaces a query bond.
  const replaced = ('order' in updates || 'stereo' in updates) && !('query' in updates)
    && molecule.bonds.some((bond) => bond.id === id && bond.query);
  const bonds = updated(molecule.bonds, id, replaced ? { ...updates, query: undefined } : updates);
  return bonds === molecule.bonds ? molecule : adjustEditedHydrogens(molecule, { ...molecule, bonds });
}

/** Put brackets around atoms as a repeating unit. */
export function addSru(molecule: Molecule, atoms: number[], label: string): Molecule {
  const sru = molecule.sru ?? [];
  const next = sru.reduce((max, unit) => Math.max(max, Number(unit.id.slice(4)) || 0), 0) + 1;
  return { ...molecule, sru: [...sru, { id: `sru-${next}`, atoms, label, connect: 'ht' }] };
}

export function removeSru(molecule: Molecule, id: string): Molecule {
  return molecule.sru?.some((unit) => unit.id === id) ? { ...molecule, sru: molecule.sru.filter((unit) => unit.id !== id) } : molecule;
}

/** Name atoms with an abbreviation (SUP) or attach a data field to them (DAT). */
export function addSgroup(molecule: Molecule, group: Omit<Sgroup, 'id'>): Molecule {
  const sgroups = molecule.sgroups ?? [];
  const next = sgroups.reduce((max, item) => Math.max(max, Number(item.id.slice(3)) || 0), 0) + 1;
  return { ...molecule, sgroups: [...sgroups, { ...group, id: `sg-${next}` }] };
}

export function removeSgroup(molecule: Molecule, id: string): Molecule {
  return molecule.sgroups?.some((group) => group.id === id) ? { ...molecule, sgroups: molecule.sgroups.filter((group) => group.id !== id) } : molecule;
}

interface DrawingItems { texts: DrawingText; arrows: DrawingArrow; brackets: DrawingBracket; shapes: DrawingShape }
const PREFIX = { texts: 'text', arrows: 'arrow', brackets: 'bracket', shapes: 'shape' } as const;
const allItems = (drawing: MoleculeDrawing) => [...drawing.texts, ...drawing.arrows, ...drawing.brackets, ...(drawing.shapes ?? [])];
const EMPTY_DRAWING: MoleculeDrawing = { texts: [], arrows: [], brackets: [] };

/** Put a text, an arrow, a bracket pair or a shape on the page. */
export function addDrawingItem<K extends keyof DrawingItems>(molecule: Molecule, kind: K, item: Omit<DrawingItems[K], 'id'>): Molecule {
  const drawing = molecule.drawing ?? EMPTY_DRAWING;
  const taken = new Set(allItems(drawing).map((other) => other.id));
  const list = (drawing[kind] ?? []) as Array<DrawingItems[K]>;
  let number = list.length + 1;
  while (taken.has(`${PREFIX[kind]}-${number}`)) number += 1;
  return { ...molecule, drawing: { ...drawing, [kind]: [...list, { ...item, id: `${PREFIX[kind]}-${number}` }] } };
}

export type DrawingChanges = Partial<Pick<DrawingText, 'text' | 'runs'> & Pick<DrawingShape, 'color' | 'line' | 'fill' | 'shadow' | 'orbital'>> & { kind?: DrawingArrow['kind']; sweep?: number };

export function updateDrawingItem(molecule: Molecule, id: string, changes: DrawingChanges): Molecule {
  if (!molecule.drawing) return molecule;
  const { texts, arrows, brackets, shapes } = molecule.drawing;
  const change = <T extends { id: string }>(item: T): T => (item.id === id ? { ...item, ...changes } : item);
  return {
    ...molecule,
    drawing: {
      // New words leave the old formatting behind.
      texts: texts.map((item) => (item.id === id && changes.text !== undefined && changes.runs === undefined ? { ...change(item), runs: undefined, ket: undefined } : change(item))),
      arrows: arrows.map(change),
      brackets,
      ...(shapes && { shapes: shapes.map(change) }),
    },
  };
}

export function removeDrawingItem(molecule: Molecule, id: string): Molecule {
  const drawing = molecule.drawing;
  if (!drawing || !allItems(drawing).some((item) => item.id === id)) return molecule;
  const keep = (item: { id: string }) => item.id !== id;
  return { ...molecule, drawing: { texts: drawing.texts.filter(keep), arrows: drawing.arrows.filter(keep), brackets: drawing.brackets.filter(keep), ...(drawing.shapes && { shapes: drawing.shapes.filter(keep) }) } };
}

/** One edit as data, so that it can be sent as JSON. Ids left out of an addition are assigned. */
export type MoleculeEdit =
  | { type: 'add-atom'; atom: Pick<MoleculeAtom, 'element' | 'x' | 'y'> & Partial<MoleculeAtom> }
  | { type: 'update-atom'; atomId: number; updates: Partial<Omit<MoleculeAtom, 'id'>> }
  | { type: 'remove-atom'; atomId: number }
  | { type: 'add-bond'; bond: Pick<MoleculeBond, 'from' | 'to'> & Partial<MoleculeBond> }
  | { type: 'update-bond'; bondId: number; updates: Partial<Omit<MoleculeBond, 'id'>> }
  | { type: 'remove-bond'; bondId: number };

/** The edits of the whole editor: the plain ones, and those that need its drawing rules or the chemistry engine. */
export type DocumentEdit =
  | MoleculeEdit
  /** Bond a new atom to an atom, placed where the bond tool would put it. */
  | { type: 'grow'; atomId: number; element?: string; order?: number; stereo?: number }
  /** Turn an atom into an element or a group (Cl, OMe, Ph, Boc). */
  | { type: 'set-label'; atomId: number; text: string }
  /** Fuse a ring on a bond, attach it to an atom, or draw it at a point. */
  | { type: 'add-ring'; atomId?: number; bondId?: number; x?: number; y?: number; sides?: number; aromatic?: boolean }
  /** Add a structure (SMILES, MOL, …) beside what is there. */
  | { type: 'insert'; text: string }
  | { type: 'invert-stereocenter'; atomId: number }
  | { type: 'clean-layout' }
  | { type: 'add-repeat-unit'; atoms: number[]; label?: string }
  | { type: 'remove-repeat-unit'; id: string }
  /** An abbreviation (SUP); with `field`, a data item (DAT). */
  | { type: 'add-sgroup'; atoms: number[]; label: string; field?: string }
  | { type: 'remove-sgroup'; id: string }
  | { type: 'add-text'; x: number; y: number; text: string }
  | { type: 'add-arrow'; x1: number; y1: number; x2: number; y2: number; kind?: DrawingArrow['kind'] }
  | { type: 'remove-drawing'; id: string };

export function requireAtom(molecule: Molecule, id: unknown): number {
  if (!molecule.atoms.some((atom) => atom.id === id)) throw new Error(`Atom id does not exist: ${String(id)}`);
  return id as number;
}

export function requireBond(molecule: Molecule, id: unknown): number {
  if (!molecule.bonds.some((bond) => bond.id === id)) throw new Error(`Bond id does not exist: ${String(id)}`);
  return id as number;
}

/** The fields of an edit that comes from outside; an id is not an update. */
function fields<T extends object>(value: T, name: string): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`The edit needs ${name}`);
  if (name === 'updates' && 'id' in value) throw new Error('An id cannot be changed');
  return value;
}

/**
 * Apply one edit. Throws when it names something that is not there; the
 * result still has to pass the caller's document validation.
 */
export function applyPrimitiveEdit(molecule: Molecule, edit: MoleculeEdit): Molecule {
  switch (edit?.type) {
    case 'add-atom': {
      const atom = fields(edit.atom, 'atom');
      if (molecule.atoms.some((candidate) => candidate.id === atom.id)) throw new Error(`Atom id already exists: ${atom.id}`);
      return addAtom(molecule, atom);
    }
    case 'update-atom': return updateAtom(molecule, requireAtom(molecule, edit.atomId), fields(edit.updates, 'updates'));
    case 'remove-atom': return removeAtom(molecule, requireAtom(molecule, edit.atomId));
    case 'add-bond': {
      const bond = fields(edit.bond, 'bond');
      if (molecule.bonds.some((candidate) => candidate.id === bond.id)) throw new Error(`Bond id already exists: ${bond.id}`);
      if (bondBetween(molecule, bond.from, bond.to)) throw new Error(`Atoms ${bond.from} and ${bond.to} are already bonded`);
      return addBond(molecule, bond);
    }
    case 'update-bond': return updateBond(molecule, requireBond(molecule, edit.bondId), fields(edit.updates, 'updates'));
    case 'remove-bond': return removeBond(molecule, requireBond(molecule, edit.bondId));
    default: throw new Error(`Unknown edit: ${String((edit as { type?: unknown } | null)?.type)}`);
  }
}
