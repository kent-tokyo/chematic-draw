/** Structures the user saved to draw again, kept in this browser. */
import type { MoleculeDto } from '../store/types';

export interface UserTemplate { name: string; molecule: MoleculeDto; }

const KEY = 'chematic-draw/templates';

export function loadUserTemplates(storage: Storage = window.localStorage): UserTemplate[] {
  try {
    const list: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(list)
      ? (list as UserTemplate[]).filter((item) => typeof item?.name === 'string' && Array.isArray(item.molecule?.atoms) && Array.isArray(item.molecule?.bonds))
      : [];
  } catch {
    return [];
  }
}

/** False when the browser will not keep it. */
export function saveUserTemplates(templates: UserTemplate[], storage: Storage = window.localStorage): boolean {
  try {
    storage.setItem(KEY, JSON.stringify(templates));
    return true;
  } catch {
    return false;
  }
}

/** The selected atoms and the bonds among them, or the whole structure, centred on the origin. */
export function templateFrom(molecule: MoleculeDto): MoleculeDto | null {
  const chosen = molecule.atoms.some((atom) => atom.selected) ? molecule.atoms.filter((atom) => atom.selected) : molecule.atoms;
  if (chosen.length === 0) return null;
  const ids = new Set(chosen.map((atom) => atom.id));
  const cx = chosen.reduce((sum, atom) => sum + atom.x, 0) / chosen.length;
  const cy = chosen.reduce((sum, atom) => sum + atom.y, 0) / chosen.length;
  return {
    atoms: chosen.map((atom) => {
      const copy = { ...atom, x: atom.x - cx, y: atom.y - cy };
      delete copy.selected;
      delete copy.ket_node;
      return copy;
    }),
    bonds: molecule.bonds.filter((bond) => ids.has(bond.from) && ids.has(bond.to)).map((bond) => ({ ...bond })),
  };
}
