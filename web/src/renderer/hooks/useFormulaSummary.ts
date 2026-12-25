import { useEffect, useState } from 'react';
import { MoleculeDto } from '../store/types';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';

/** "formula, molecular weight, " for the canvas's accessible name, or ''.
 * The <canvas> has no DOM representation of atoms or bonds, so without this a
 * screen reader perceives nothing. Formula and weight need a WASM call, too
 * expensive for every drag-move frame, so they are debounced.
 */
export function useFormulaSummary(displayMolecule: MoleculeDto): string {
  const atomCount = displayMolecule.atoms.length;
  const [formulaSummary, setFormulaSummary] = useState('');
  useEffect(() => {
    if (atomCount === 0) {
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void runAnalysisInWorker('properties', displayMolecule, controller.signal)
        .then((props) => {
          const properties = props as { formula: string; molecular_weight: number };
          setFormulaSummary(`${properties.formula}, molecular weight ${properties.molecular_weight.toFixed(2)}, `);
        })
        .catch(() => {
          // Mid-edit states (e.g. a dangling bond being drawn) aren't always
          // valid molecules — leave the cheap atom/bond-count summary as-is.
          setFormulaSummary('');
        });
    }, 500);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [displayMolecule, atomCount]);
  return atomCount === 0 ? '' : formulaSummary;
}
