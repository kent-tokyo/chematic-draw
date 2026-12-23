/**
 * Keeps finished workers for the next request. Starting a worker loads and
 * initializes the chemistry engine again, which costs far more than most
 * requests. A worker that failed, timed out or was aborted is terminated, so
 * it can never hold up or corrupt a later request.
 */
export interface WorkerPool {
  acquire(): Worker;
  release(worker: Worker): void;
  discard(worker: Worker): void;
  dispose(): void;
}

export function createWorkerPool(create: () => Worker, maxIdle = 2): WorkerPool {
  const idle: Worker[] = [];
  const discard = (worker: Worker) => worker.terminate();
  return {
    acquire: () => idle.pop() ?? create(),
    release(worker) {
      worker.onmessage = null;
      // A worker that crashes while waiting must not be handed out again.
      worker.onerror = () => {
        const at = idle.indexOf(worker);
        if (at >= 0) idle.splice(at, 1);
        discard(worker);
      };
      if (idle.length < maxIdle) idle.push(worker);
      else discard(worker);
    },
    discard,
    dispose() {
      idle.splice(0).forEach(discard);
    },
  };
}
