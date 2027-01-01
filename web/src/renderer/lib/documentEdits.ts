/**
 * Edits as JSON, for the embedding API, the command line and the MCP server.
 * They run through the same functions as the canvas tools, so a script and a
 * mouse give the same document.
 */
import {
  addDrawingItem, addSgroup, addSru, applyPrimitiveEdit, removeDrawingItem, removeSgroup, removeSru, requireAtom, requireBond,
  type DocumentEdit,
} from '../../../../packages/chematic-contract/src/index';
import type { MoleculeDto } from '../store/types';
import { validateMoleculeDocument } from './documentCommands';
import { pasteInto, placeRing, sproutBond } from './drawing';
import { applyLabel } from './groups';

export const DOCUMENT_EDIT_TYPES = [
  'add-atom', 'update-atom', 'remove-atom', 'add-bond', 'update-bond', 'remove-bond', 'grow', 'set-label', 'add-ring', 'insert',
  'invert-stereocenter', 'clean-layout', 'add-repeat-unit', 'remove-repeat-unit', 'add-sgroup', 'remove-sgroup',
  'add-text', 'add-arrow', 'remove-drawing',
] as const satisfies readonly DocumentEdit['type'][];

export const MAX_DOCUMENT_EDITS = 256;

/** The chemistry engine, passed in so that this module does not load it. */
export interface EditEngine {
  parseMolecule(text: string): MoleculeDto;
  cleanLayout(molecule: MoleculeDto): MoleculeDto;
  invertStereocenter(molecule: MoleculeDto, atomId: number): MoleculeDto;
}

const ATOM_FIELDS = ['id', 'element', 'x', 'y', 'charge', 'atom_map', 'isotope', 'hydrogen_count', 'radical', 'wildcard', 'wildcard_label', 'display_label', 'selected', 'color'];
const BOND_FIELDS = ['id', 'from', 'to', 'order', 'stereo', 'either', 'selected', 'color', 'style', 'query'];

/** Refuse a misspelled field instead of ignoring it. JSON has no undefined: null clears a field. */
function known<T extends object>(value: T, allowed: readonly string[]): T {
  if (!value || typeof value !== 'object') throw new Error('The edit lacks its atom, bond or updates');
  const entries = Object.entries(value);
  const unknown = entries.find(([key]) => !allowed.includes(key));
  if (unknown) throw new Error(`Unknown field: ${unknown[0]}`);
  return Object.fromEntries(entries.map(([key, field]) => [key, field ?? undefined])) as T;
}

function requireText(text: unknown): string {
  if (typeof text !== 'string' || !text.trim()) throw new Error('The edit needs a text');
  return text;
}

function requireAtoms(molecule: MoleculeDto, atoms: unknown): number[] {
  if (!Array.isArray(atoms) || atoms.length === 0) throw new Error('The edit needs atoms');
  return [...new Set(atoms.map((id) => requireAtom(molecule, id)))];
}

function applyOne(molecule: MoleculeDto, edit: DocumentEdit, engine: EditEngine): MoleculeDto {
  switch (edit?.type) {
    case 'add-atom': return applyPrimitiveEdit(molecule, { ...edit, atom: known(edit.atom, ATOM_FIELDS) });
    case 'update-atom': return applyPrimitiveEdit(molecule, { ...edit, updates: known(edit.updates, ATOM_FIELDS) });
    case 'add-bond': return applyPrimitiveEdit(molecule, { ...edit, bond: known(edit.bond, BOND_FIELDS) });
    case 'update-bond': return applyPrimitiveEdit(molecule, { ...edit, updates: known(edit.updates, BOND_FIELDS) });
    case 'grow': return sproutBond(molecule, requireAtom(molecule, edit.atomId), { order: edit.order ?? 1, stereo: edit.stereo ?? 0 }, edit.element).molecule;
    case 'set-label': {
      const next = applyLabel(molecule, { atomId: requireAtom(molecule, edit.atomId) }, requireText(edit.text), engine.parseMolecule);
      if (typeof next === 'string') throw new Error(next);
      return next;
    }
    case 'add-ring': {
      const { sides = 6, aromatic = false } = edit;
      if (!Number.isInteger(sides) || sides < 3 || sides > 20) throw new Error('A ring has 3 to 20 sides');
      const target = edit.atomId !== undefined ? { atomId: requireAtom(molecule, edit.atomId) }
        : edit.bondId !== undefined ? { bondId: requireBond(molecule, edit.bondId) }
          : { point: { x: edit.x ?? 0, y: edit.y ?? 0 } };
      return placeRing(molecule, target, { sides, aromatic });
    }
    case 'insert': return pasteInto(molecule, engine.parseMolecule(requireText(edit.text)));
    case 'invert-stereocenter': return engine.invertStereocenter(molecule, requireAtom(molecule, edit.atomId));
    case 'clean-layout': return engine.cleanLayout(molecule);
    case 'add-repeat-unit': return addSru(molecule, requireAtoms(molecule, edit.atoms), edit.label ?? 'n');
    case 'remove-repeat-unit': return removeSru(molecule, edit.id);
    case 'add-sgroup': {
      const group = { atoms: requireAtoms(molecule, edit.atoms), label: requireText(edit.label) };
      return addSgroup(molecule, edit.field === undefined ? { type: 'SUP', ...group } : { type: 'DAT', ...group, field: requireText(edit.field) });
    }
    case 'remove-sgroup': return removeSgroup(molecule, edit.id);
    case 'add-text': return addDrawingItem(molecule, 'texts', { x: edit.x, y: edit.y, text: requireText(edit.text) });
    case 'add-arrow': return addDrawingItem(molecule, 'arrows', { x1: edit.x1, y1: edit.y1, x2: edit.x2, y2: edit.y2, kind: edit.kind ?? 'forward' });
    case 'remove-drawing': return removeDrawingItem(molecule, edit.id);
    default: return applyPrimitiveEdit(molecule, edit);
  }
}

/**
 * Apply edits in order, each to the result of the one before. All of them or
 * none: an edit that fails, or a result that is not a valid document, throws.
 */
export function applyDocumentEdits(molecule: MoleculeDto, edits: unknown, engine: EditEngine): MoleculeDto {
  if (!Array.isArray(edits)) throw new Error('Edits must be a list');
  if (edits.length > MAX_DOCUMENT_EDITS) throw new Error(`At most ${MAX_DOCUMENT_EDITS} edits at a time`);
  return edits.reduce<MoleculeDto>((current, edit: DocumentEdit, index) => {
    try {
      const next = applyOne(current, edit, engine);
      const errors = next === current ? [] : validateMoleculeDocument(next);
      if (errors.length > 0) throw new Error(errors.join('; '));
      return next;
    } catch (error) {
      throw new Error(`Edit ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, molecule);
}
