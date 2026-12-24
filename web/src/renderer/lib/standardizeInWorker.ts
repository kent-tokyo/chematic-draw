import { useMoleculeStore } from '../store/moleculeStore';
import { useUIStore } from '../store/uiStore';
import type { MoleculeDto } from '../store/types';
import { keepDocumentFields } from '../wasm/wasmBridge';
import { runAnalysisInWorker } from './analysisWorkerClient';

const STANDARDIZE_TIMEOUT_MS = 60_000;

/**
 * Standardizes off the main thread: large documents take seconds. The result
 * is dropped if the drawing was edited in the meantime.
 */
export async function standardizeInWorker(molecule: MoleculeDto): Promise<void> {
  const { language, setStatus } = useUIStore.getState();
  const ja = language === 'ja';
  setStatus(ja ? '構造を標準化しています…' : 'Standardizing…', STANDARDIZE_TIMEOUT_MS);
  try {
    const result = await runAnalysisInWorker('standardize', molecule, undefined, undefined, undefined, { timeoutMs: STANDARDIZE_TIMEOUT_MS }) as MoleculeDto;
    const store = useMoleculeStore.getState();
    if (store.molecule !== molecule) {
      setStatus(ja ? '図が編集されたため、標準化の結果は反映しませんでした' : 'The drawing changed, so the standardized structure was not applied');
      return;
    }
    store.pushUndo();
    store.setMolecule(keepDocumentFields(molecule, result));
    setStatus(ja ? '構造を標準化しました' : 'Structure standardized');
  } catch (error) {
    setStatus(`${ja ? '標準化に失敗しました' : 'Standardize failed'}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
