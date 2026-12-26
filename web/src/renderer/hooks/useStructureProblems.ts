import { useMemo } from 'react';
import { moleculeStructureKey } from '../lib/moleculeKey';
import { drawingProblems, forValidation, valenceProblems } from '../lib/structureProblems';
import type { MoleculeDto } from '../store/types';
import { useUIStore } from '../store/uiStore';
import * as wasmBridge from '../wasm/wasmBridge';

const NONE: ReadonlySet<number> = new Set();

/** Ids of the atoms to mark on the canvas. */
export function useStructureProblems(molecule: MoleculeDto): ReadonlySet<number> {
  const show = useUIStore((state) => state.showProblems);
  // Valence depends on the structure only, so moving atoms does not check it again.
  const key = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const valence = useMemo(() => {
    if (!show || molecule.atoms.length === 0) return [];
    try {
      return valenceProblems(molecule, wasmBridge.validateMolecule(forValidation(molecule))?.errors ?? []);
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, key]);
  return useMemo(() => {
    if (!show) return NONE;
    const ids = [...valence, ...drawingProblems(molecule)].map((problem) => problem.atomId);
    return ids.length > 0 ? new Set(ids) : NONE;
  }, [show, valence, molecule]);
}
