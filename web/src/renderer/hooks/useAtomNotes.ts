import { useEffect, useMemo, useState } from 'react';
import { MoleculeDto } from '../store/types';
import { useUIStore } from '../store/uiStore';
import { atomNotes, CipLabel } from '../lib/atomNotes';
import { moleculeStructureKey } from '../lib/moleculeKey';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';

/** The atom numbers and stereo labels to draw beside the atoms. */
export function useAtomNotes(displayMolecule: MoleculeDto) {
  const atomNumbers = useUIStore((s) => s.atomNumbers);
  const stereoLabels = useUIStore((s) => s.stereoLabels);
  const [cip, setCip] = useState<{ key: string; labels: CipLabel[] }>({ key: '', labels: [] });
  // Stereo labels follow the geometry, so they are asked for again after a move.
  useEffect(() => {
    if (!stereoLabels || displayMolecule.atoms.length === 0) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void runAnalysisInWorker('cip', displayMolecule, controller.signal)
        .then((labels) => setCip({ key: moleculeStructureKey(displayMolecule), labels: labels as CipLabel[] }))
        .catch(() => setCip({ key: '', labels: [] }));
    }, 300);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [displayMolecule, stereoLabels]);
  return useMemo(
    () => atomNotes(displayMolecule, atomNumbers, stereoLabels && cip.key === moleculeStructureKey(displayMolecule) ? cip.labels : []),
    [displayMolecule, atomNumbers, stereoLabels, cip],
  );
}
