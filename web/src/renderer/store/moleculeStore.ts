import { itemPoints, selectDrawing } from '../lib/pageObjects';
import { insidePolygon } from '../lib/geometry';
import { create } from 'zustand';
import { MoleculeDto, PropertiesDto } from './types';
import { checkpoint, commit, redo, undo } from '../../../../packages/chematic-contract/src/index';

/**
 * Change the document as one undo step. An edit that returns the document it
 * was given, or throws, leaves no step behind.
 */
export type EditDocument = (change: (molecule: MoleculeDto) => MoleculeDto) => void;

interface MoleculeStore {
  // Current molecule
  molecule: MoleculeDto;

  // Undo/redo history
  undoStack: MoleculeDto[];
  redoStack: MoleculeDto[];

  // Molecule metadata
  properties: PropertiesDto | null; // computed on demand

  // Actions
  edit: EditDocument;
  /** Replace the document without an undo step of its own (see pushUndo). */
  setMolecule: (mol: MoleculeDto) => void;
  /** For a gesture that changes the document many times: call once, before the first change. */
  pushUndo: () => void;
  undo: () => boolean;
  redo: () => boolean;
  clear: () => void;

  // Selection
  selectDrawingItem: (id: string, additive: boolean) => void;
  selectAtom: (id: number, additive: boolean) => void;
  selectBond: (id: number, additive: boolean) => void;
  selectAll: () => void;
  selectRegion: (rect: { left: number; top: number; right: number; bottom: number }, canvasState: { offset: { x: number; y: number }; zoom: number }, additive: boolean, lasso?: [number, number][]) => void;
  /** Place several atoms at once, in one store update. */
  moveAtoms: (positions: ReadonlyArray<{ id: number; x: number; y: number }>) => void;
  deselectAll: () => void;
}

const emptyMolecule: MoleculeDto = {
  atoms: [],
  bonds: [],
};

export const useMoleculeStore = create<MoleculeStore>((set, get) => ({
  molecule: emptyMolecule,
  undoStack: [],
  redoStack: [],
  properties: null,

  edit: (change) => set((state) => commit(state, change(state.molecule))),

  setMolecule: (mol) => {
    set(() => ({
      molecule: mol,
      redoStack: [],
    }));
  },

  pushUndo: () => set((state) => checkpoint(state)),

  undo: () => {
    const changed = get().undoStack.length > 0;
    if (changed) set((state) => undo(state));
    return changed;
  },

  redo: () => {
    const changed = get().redoStack.length > 0;
    if (changed) set((state) => redo(state));
    return changed;
  },

  clear: () => {
    set({
      molecule: emptyMolecule,
      undoStack: [],
      redoStack: [],
    });
  },

  selectDrawingItem: (id, additive) => set((state) => {
    if (additive) return { molecule: selectDrawing(state.molecule, (item) => (item.id === id ? !item.selected : !!item.selected)) };
    const only = selectDrawing(state.molecule, (item) => item.id === id);
    return { molecule: { ...only, atoms: only.atoms.map((a) => ({ ...a, selected: false })), bonds: only.bonds.map((b) => ({ ...b, selected: false })) } };
  }),

  selectAtom: (id, additive) => {
    set((state) => {
      const prevSelected = new Set(
        state.molecule.atoms.filter((a) => a.selected).map((a) => a.id)
      );
      if (additive) {
        if (prevSelected.has(id)) prevSelected.delete(id);
        else prevSelected.add(id);
      } else {
        prevSelected.clear();
        prevSelected.add(id);
      }
      return {
        molecule: {
          ...(additive ? state.molecule : selectDrawing(state.molecule, () => false)),
          atoms: state.molecule.atoms.map((a) => ({
            ...a,
            selected: prevSelected.has(a.id),
          })),
        },
      };
    });
  },

  selectBond: (id, additive) => {
    set((state) => {
      const prevSelected = new Set(
        state.molecule.bonds.filter((b) => b.selected).map((b) => b.id)
      );
      if (additive) {
        if (prevSelected.has(id)) prevSelected.delete(id);
        else prevSelected.add(id);
      } else {
        prevSelected.clear();
        prevSelected.add(id);
      }
      return {
        molecule: {
          ...(additive ? state.molecule : selectDrawing(state.molecule, () => false)),
          bonds: state.molecule.bonds.map((b) => ({
            ...b,
            selected: prevSelected.has(b.id),
          })),
        },
      };
    });
  },

  selectAll: () => {
    set((state) => ({
      molecule: {
        ...selectDrawing(state.molecule, () => true),
        atoms: state.molecule.atoms.map((a) => ({ ...a, selected: true })),
        bonds: state.molecule.bonds.map((b) => ({ ...b, selected: true })),
      },
    }));
  },

  selectRegion: (rect, canvasState, additive, lasso) => {
    set((state) => {
      const selectedAtomIds = new Set(additive ? state.molecule.atoms.filter((atom) => atom.selected).map((atom) => atom.id) : []);
      const inside = (x: number, y: number) => {
        const screenX = x * canvasState.zoom + canvasState.offset.x;
        const screenY = y * canvasState.zoom + canvasState.offset.y;
        return lasso ? insidePolygon(screenX, screenY, lasso) : screenX >= rect.left && screenX <= rect.right && screenY >= rect.top && screenY <= rect.bottom;
      };
      for (const atom of state.molecule.atoms) if (inside(atom.x, atom.y)) selectedAtomIds.add(atom.id);
      const selectedBondIds = new Set(state.molecule.bonds.filter((bond) => selectedAtomIds.has(bond.from) && selectedAtomIds.has(bond.to)).map((bond) => bond.id));
      return {
        molecule: {
          // A page object is caught when all of it is inside.
          ...selectDrawing(state.molecule, (item) => (additive && !!item.selected) || itemPoints(item).every((p) => inside(p.x, p.y))),
          atoms: state.molecule.atoms.map((atom) => ({ ...atom, selected: selectedAtomIds.has(atom.id) })),
          bonds: state.molecule.bonds.map((bond) => ({ ...bond, selected: selectedBondIds.has(bond.id) })),
        },
      };
    });
  },

  moveAtoms: (positions) => {
    const byId = new Map(positions.map((position) => [position.id, position]));
    set((state) => ({
      molecule: {
        ...state.molecule,
        atoms: state.molecule.atoms.map((atom) => {
          const position = byId.get(atom.id);
          return position ? { ...atom, x: position.x, y: position.y } : atom;
        }),
      },
    }));
  },

  deselectAll: () => {
    set((state) => ({
      molecule: {
        ...selectDrawing(state.molecule, () => false),
        atoms: state.molecule.atoms.map((a) => ({ ...a, selected: false })),
        bonds: state.molecule.bonds.map((b) => ({ ...b, selected: false })),
      },
    }));
  },
}));
