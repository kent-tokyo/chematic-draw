import { useEffect, useMemo, useRef, useState } from 'react';
import type { MoleculeDto } from '../store/types';
import type { Atom3d } from '../../../../packages/chematic-contract/src/index';
import { moleculeStructureKey } from '../lib/moleculeKey';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';

const CONFORMER_TIMEOUT_MS = 2 * 60_000;

export interface Conformer { energy: number; atoms: Atom3d[] }

/** Low-energy conformers of the molecule; they are dropped when the structure changes. */
export function useConformers(molecule: MoleculeDto) {
  const key = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const [found, setFound] = useState<{ key: string; list: Conformer[]; index: number; error: string }>({ key: '', list: [], index: 0, error: '' });
  const [busy, setBusy] = useState(false);
  const run = useRef<AbortController | null>(null);

  useEffect(() => () => run.current?.abort(), [key]);

  const search = async () => {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setBusy(true);
    try {
      const list = await runAnalysisInWorker('conformers', molecule, controller.signal, undefined, undefined, { timeoutMs: CONFORMER_TIMEOUT_MS }) as Conformer[];
      setFound({ key, list, index: 0, error: '' });
    } catch (error) {
      if (!controller.signal.aborted) setFound({ key, list: [], index: 0, error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (run.current === controller) setBusy(false);
    }
  };

  const current = found.key === key;
  return {
    list: current ? found.list : [],
    index: found.index,
    error: current ? found.error : '',
    busy,
    search,
    select: (index: number) => setFound((state) => ({ ...state, index })),
    clear: () => setFound({ key: '', list: [], index: 0, error: '' }),
  };
}
