import { MoleculeDto } from '../store/types';
import { QueryDocument } from './queryDocument';
import queryWorkerUrl from './queryWorkerUrl';
import { createWorkerPool } from './workerPool';
export type { QueryWorkerResult } from '../../../../packages/chematic-contract/src/index';
import type { QueryWorkerResult } from '../../../../packages/chematic-contract/src/index';

const QUERY_WORKER_TIMEOUT_MS = 15_000;

const pool = createWorkerPool(() => new Worker(new URL(queryWorkerUrl, document.baseURI), { type: 'module' }));

export const disposeQueryWorkers = () => pool.dispose();

/** Worker-first query execution. The query document is cloned by postMessage,
 * so callers cannot accidentally share mutable editor state with WASM. */
export function runQueryInWorker(query: QueryDocument, molecule: MoleculeDto, signal?: AbortSignal): Promise<QueryWorkerResult> {
  return runQueryTask({ query, molecule }, signal);
}

/** Run raw SMARTS in the same worker boundary as structured query documents. */
export function runSmartsSearchInWorker(pattern: string, molecule: MoleculeDto, signal?: AbortSignal): Promise<QueryWorkerResult> {
  return runQueryTask({ pattern, molecule }, signal);
}

function runQueryTask(task: { query?: QueryDocument; pattern?: string; molecule: MoleculeDto }, signal?: AbortSignal): Promise<QueryWorkerResult> {
  return new Promise((resolve, reject) => {
    const worker = pool.acquire();
    const id = `query-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let settled = false;
    let removeAbortListener = () => {};
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      removeAbortListener();
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      pool.discard(worker);
      reject(error);
    };
    worker.onmessage = (event: MessageEvent<{ id: string; pattern?: string; matches?: number[]; error?: string }>) => {
      if (event.data.id !== id) return;
      if (settled) return;
      settled = true;
      cleanup();
      if (event.data.error) {
        pool.discard(worker);
        reject(new Error(event.data.error));
        return;
      }
      pool.release(worker);
      resolve({ pattern: event.data.pattern ?? '', matches: event.data.matches ?? [] });
    };
    worker.onerror = (event) => fail(new Error(event.message || 'Query worker failed'));
    const timeoutId = window.setTimeout(() => fail(new Error('Query worker timed out')), QUERY_WORKER_TIMEOUT_MS);
    if (signal) {
      const handleAbort = () => fail(new Error('Query worker aborted'));
      signal.addEventListener('abort', handleAbort, { once: true });
      removeAbortListener = () => signal.removeEventListener('abort', handleAbort);
      if (signal.aborted) handleAbort();
    }
    if (settled) return;
    try {
      worker.postMessage({ id, ...task });
    } catch (error) {
      fail(error instanceof Error ? error : new Error(String(error)));
    }
  });
}
