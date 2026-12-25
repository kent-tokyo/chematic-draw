import { useEffect, useRef, useState } from 'react';
import { MoleculeDto } from '../store/types';
import { QueryDocument, queryDocumentFromMolecule } from '../lib/queryDocument';
import { moleculeStructureKey } from '../lib/moleculeKey';

/** The query being edited, with its own undo history. It follows the drawing
 * until the query itself is edited. `onStep` runs after an undo or redo. */
export function useQueryDraft(molecule: MoleculeDto, onStep: () => void) {
  const [draft, setDraft] = useState<QueryDocument>(() => queryDocumentFromMolecule(molecule));
  const [queryUndoStack, setQueryUndoStack] = useState<QueryDocument[]>([]);
  const [queryRedoStack, setQueryRedoStack] = useState<QueryDocument[]>([]);
  const draftDirtyRef = useRef(false);
  const moleculeKeyRef = useRef(moleculeStructureKey(molecule));
  useEffect(() => {
    const nextMoleculeKey = moleculeStructureKey(molecule);
    if (nextMoleculeKey === moleculeKeyRef.current) return;
    moleculeKeyRef.current = nextMoleculeKey;
    if (!draftDirtyRef.current) {
      // Keep the editor synchronized for ordinary drawing edits. Once the
      // user has loaded or edited a query, preserve that semantic document
      // across applying an expansion or another molecule update.
      setDraft(queryDocumentFromMolecule(molecule));
      setQueryUndoStack([]);
      setQueryRedoStack([]);
    }
  }, [molecule]);
  const commitDraft = (next: QueryDocument) => {
    setDraft((current) => {
      if (JSON.stringify(current) === JSON.stringify(next)) return current;
      draftDirtyRef.current = true;
      setQueryUndoStack((history) => [...history, current].slice(-50));
      setQueryRedoStack([]);
      return next;
    });
  };
  const undoQuery = () => {
    setQueryUndoStack((history) => {
      const previous = history.at(-1);
      if (!previous) return history;
      setDraft((current) => {
        setQueryRedoStack((redo) => [current, ...redo].slice(0, 50));
        return previous;
      });
      onStep();
      return history.slice(0, -1);
    });
  };
  const redoQuery = () => {
    setQueryRedoStack((history) => {
      const next = history[0];
      if (!next) return history;
      setDraft((current) => {
        setQueryUndoStack((undo) => [...undo, current].slice(-50));
        return next;
      });
      onStep();
      return history.slice(1);
    });
  };

  return { draft, commitDraft, undoQuery, redoQuery, canUndo: queryUndoStack.length > 0, canRedo: queryRedoStack.length > 0 };
}
