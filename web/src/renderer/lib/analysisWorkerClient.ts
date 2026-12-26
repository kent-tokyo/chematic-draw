import type { MoleculeDto } from '../store/types';
import type { AnalysisOperation } from '../workers/analysisWorker';
import analysisWorkerUrl from './analysisWorkerUrl';
import { createWorkerPool } from './workerPool';

const ANALYSIS_WORKER_TIMEOUT_MS = 10_000;
let nextId = 0;

// Keep the source URL explicit so Vite can transform the worker in the
// renderer dev server and in the packaged renderer alike.
const pool = createWorkerPool(() => new Worker(new URL(analysisWorkerUrl, document.baseURI), { type: 'module' }));

export const disposeAnalysisWorkers = () => pool.dispose();

interface AnalysisWorkerResponse { id: string; operation?: AnalysisOperation; value?: unknown; error?: string; progress?: number; }

export function runAnalysisInWorker(operation: AnalysisOperation, molecule: MoleculeDto | undefined, signal?: AbortSignal, comparison?: MoleculeDto, text?: string, options: { coords?: unknown; format?: string; file?: Blob; timeoutMs?: number; onProgress?: (percent: number) => void } = {}): Promise<unknown> {
  const worker = pool.acquire();
  const id = `analysis-${++nextId}`;
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => { window.clearTimeout(timeoutId); signal?.removeEventListener('abort', onAbort); };
    const fail = (error: Error) => { if (settled) return; settled = true; cleanup(); pool.discard(worker); reject(error); };
    const succeed = (value: unknown) => { if (settled) return; settled = true; cleanup(); pool.release(worker); resolve(value); };
    const onAbort = () => fail(new Error('Analysis worker aborted'));
    const expire = () => window.setTimeout(() => fail(new Error('Analysis worker timed out')), options.timeoutMs ?? ANALYSIS_WORKER_TIMEOUT_MS);
    let timeoutId = expire();
    worker.onmessage = ({ data }: MessageEvent<AnalysisWorkerResponse>) => {
      if (data.id !== id) return;
      if (data.progress !== undefined) {
        // A task that reports progress is timed from its latest report.
        if (settled) return;
        window.clearTimeout(timeoutId);
        timeoutId = expire();
        options.onProgress?.(data.progress);
        return;
      }
      if (data.error) fail(new Error(data.error));
      else succeed(data.value);
    };
    worker.onerror = (event) => fail(new Error(event.message || 'Analysis worker failed'));
    if (signal?.aborted) {
      // Nothing was sent, so the worker is still good.
      settled = true;
      cleanup();
      pool.release(worker);
      return reject(new Error('Analysis worker aborted'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      worker.postMessage({ id, operation, ...(molecule ? { molecule } : {}), ...(comparison ? { comparison } : {}), ...(text !== undefined ? { text } : {}), ...(options.coords !== undefined ? { coords: options.coords } : {}), ...(options.format !== undefined ? { format: options.format } : {}), ...(options.file ? { file: options.file } : {}) });
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
