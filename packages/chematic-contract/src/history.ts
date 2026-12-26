import type { Molecule } from './index';

/** A document with its undo and redo steps. Every function here returns a new state. */
export interface EditHistory {
  molecule: Molecule;
  /** Oldest first. */
  undoStack: Molecule[];
  /** The next one to redo first. */
  redoStack: Molecule[];
}

export const UNDO_LIMIT = 64;

/** Remember the document as it is now, so that the next change can be undone. */
export function checkpoint(state: EditHistory, limit = UNDO_LIMIT): EditHistory {
  return { molecule: state.molecule, undoStack: [...state.undoStack, state.molecule].slice(-limit), redoStack: [] };
}

/** Replace the document as one undo step. The same document is no step. */
export function commit(state: EditHistory, molecule: Molecule, limit = UNDO_LIMIT): EditHistory {
  return molecule === state.molecule ? state : { ...checkpoint(state, limit), molecule };
}

export function undo(state: EditHistory): EditHistory {
  if (state.undoStack.length === 0) return state;
  return {
    molecule: state.undoStack[state.undoStack.length - 1],
    undoStack: state.undoStack.slice(0, -1),
    redoStack: [state.molecule, ...state.redoStack],
  };
}

export function redo(state: EditHistory): EditHistory {
  if (state.redoStack.length === 0) return state;
  return {
    molecule: state.redoStack[0],
    undoStack: [...state.undoStack, state.molecule],
    redoStack: state.redoStack.slice(1),
  };
}
