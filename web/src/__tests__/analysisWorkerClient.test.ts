import { disposeAnalysisWorkers, runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';

describe('analysis worker client', () => {
  afterEach(() => { disposeAnalysisWorkers(); jest.restoreAllMocks(); });

  it('dispatches a WASM analysis request and resolves its result', async () => {
    const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
    const promise = runAnalysisInWorker('properties', { atoms: [], bonds: [] });
    const task = worker.postMessage.mock.calls[0][0] as { id: string; operation: string };
    worker.onmessage!({ data: { id: task.id, operation: task.operation, value: { molecular_weight: 0 } } } as MessageEvent);
    await expect(promise).resolves.toEqual({ molecular_weight: 0 });
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it('reuses a finished worker and starts another only while it is busy', async () => {
    const workers: { terminate: jest.Mock; postMessage: jest.Mock; onmessage: ((event: MessageEvent) => void) | null; onerror: null }[] = [];
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => {
      const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
      workers.push(worker);
      return worker;
    }) as unknown as typeof Worker;
    const answer = (index: number) => {
      const task = workers[index].postMessage.mock.calls.at(-1)![0] as { id: string };
      workers[index].onmessage!({ data: { id: task.id, value: index } } as MessageEvent);
    };
    const first = runAnalysisInWorker('properties', { atoms: [], bonds: [] });
    answer(0);
    await first;
    const second = runAnalysisInWorker('properties', { atoms: [], bonds: [] });
    const third = runAnalysisInWorker('properties', { atoms: [], bonds: [] });
    expect(workers).toHaveLength(2);
    answer(0);
    answer(1);
    await expect(Promise.all([second, third])).resolves.toEqual([0, 1]);
  });

  it('terminates an aborted worker and starts a fresh one next time', async () => {
    const workers: { terminate: jest.Mock; postMessage: jest.Mock; onmessage: null; onerror: null }[] = [];
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => {
      const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
      workers.push(worker);
      return worker;
    }) as unknown as typeof Worker;
    const controller = new AbortController();
    const aborted = runAnalysisInWorker('properties', { atoms: [], bonds: [] }, controller.signal);
    controller.abort();
    await expect(aborted).rejects.toThrow('aborted');
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    void runAnalysisInWorker('properties', { atoms: [], bonds: [] }).catch(() => undefined);
    expect(workers).toHaveLength(2);
  });

  it('rejects an analysis error and aborts before posting', async () => {
    const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
    const promise = runAnalysisInWorker('fingerprint', { atoms: [], bonds: [] });
    const task = worker.postMessage.mock.calls[0][0] as { id: string };
    worker.onmessage!({ data: { id: task.id, error: 'WASM analysis failed' } } as MessageEvent);
    await expect(promise).rejects.toThrow('WASM analysis failed');

    const controller = new AbortController();
    controller.abort();
    await expect(runAnalysisInWorker('properties', { atoms: [], bonds: [] }, controller.signal)).rejects.toThrow('aborted');
  });

  it('sends a second molecule for the MCS operation', async () => {
    const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
    const molecule = { atoms: [], bonds: [] };
    const promise = runAnalysisInWorker('mcs', molecule, undefined, molecule);
    const task = worker.postMessage.mock.calls[0][0] as { id: string; comparison: unknown };
    expect(task.comparison).toEqual(molecule);
    worker.onmessage!({ data: { id: task.id, value: { similarity: 1 } } } as MessageEvent);
    await expect(promise).resolves.toEqual({ similarity: 1 });
  });

  it('sends text without fabricating a molecule for parse', async () => {
    const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
    const promise = runAnalysisInWorker('parse', undefined, undefined, undefined, 'CCO');
    const task = worker.postMessage.mock.calls[0][0] as { id: string; text: string; molecule?: unknown };
    expect(task.text).toBe('CCO');
    expect(task.molecule).toBeUndefined();
    worker.onmessage!({ data: { id: task.id, value: { atoms: [], bonds: [] } } } as MessageEvent);
    await expect(promise).resolves.toEqual({ atoms: [], bonds: [] });
  });

  it('routes session parsing and serialization through the worker boundary', async () => {
    const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
    const molecule = { atoms: [], bonds: [] };
    const parsePromise = runAnalysisInWorker('parse-session', undefined, undefined, undefined, '{"schema":"chematic-draw/session-bundle"}');
    expect(worker.postMessage.mock.calls[0][0]).toMatchObject({ operation: 'parse-session', text: '{"schema":"chematic-draw/session-bundle"}' });
    const parseTask = worker.postMessage.mock.calls[0][0] as { id: string };
    worker.onmessage!({ data: { id: parseTask.id, value: molecule } } as MessageEvent);
    await expect(parsePromise).resolves.toEqual(molecule);

    const serializePromise = runAnalysisInWorker('serialize-session', molecule, undefined, undefined, '/tmp/example.json');
    expect(worker.postMessage.mock.calls[1][0]).toMatchObject({ operation: 'serialize-session', molecule, text: '/tmp/example.json' });
    const serializeTask = worker.postMessage.mock.calls[1][0] as { id: string };
    worker.onmessage!({ data: { id: serializeTask.id, value: '{"schema_version":2}' } } as MessageEvent);
    await expect(serializePromise).resolves.toBe('{"schema_version":2}');
  });

  it('terminates the worker when posting a request fails synchronously', async () => {
    const worker = { terminate: jest.fn(), postMessage: jest.fn(() => { throw new Error('post failed'); }), onmessage: null, onerror: null };
    (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
    await expect(runAnalysisInWorker('properties', { atoms: [], bonds: [] })).rejects.toThrow('post failed');
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it.each(['canonical-smiles', 'mol-v2000', 'sdf', 'cml', 'svg'] as const)(
    'dispatches %s serialization through the worker',
    async (operation) => {
      const worker = { terminate: jest.fn(), postMessage: jest.fn(), onmessage: null, onerror: null };
      (globalThis as unknown as { Worker: typeof Worker }).Worker = jest.fn(() => worker) as unknown as typeof Worker;
      const promise = runAnalysisInWorker(operation, { atoms: [], bonds: [] });
      const task = worker.postMessage.mock.calls[0][0] as { id: string; operation: string };
      expect(task.operation).toBe(operation);
      worker.onmessage!({ data: { id: task.id, operation, value: `serialized:${operation}` } } as MessageEvent);
      await expect(promise).resolves.toBe(`serialized:${operation}`);
    }
  );
});
