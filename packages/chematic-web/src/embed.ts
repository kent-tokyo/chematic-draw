import type { DocumentEdit, Molecule } from '@chematic/contract';

/** Drive an editor that is embedded as `<iframe src="https://…/chematic-draw/?embed">`. */
export interface ChematicEditor {
  /** Load SMILES, a MOL/SDF block, CML, CDXML, KET or InChI. */
  setMolecule(text: string): Promise<void>;
  clear(): Promise<void>;
  getSmiles(): Promise<string>;
  getMolfile(version?: 'v2000' | 'v3000'): Promise<string>;
  getSvg(style?: 'default' | 'acs' | 'nature' | 'rsc'): Promise<string>;
  /** The atoms, bonds and drawing objects as the editor holds them. */
  getDocument(): Promise<Molecule>;
  /**
   * Change the drawing with the editor's own operations, as one undo step.
   * All edits or none: a wrong one rejects. Resolves to the new document.
   */
  applyEdits(edits: DocumentEdit[]): Promise<Molecule>;
  /** False when there is nothing to undo or redo. */
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  /** Called after every change to the document. Returns the unsubscribe function. */
  onChange(listener: () => void): () => void;
  dispose(): void;
}

/** Resolve once the editor in `frame` answers. */
export function connectChematic(frame: HTMLIFrameElement, options: { timeoutMs?: number } = {}): Promise<ChematicEditor> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const origin = new URL(frame.src, window.location.href).origin;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const listeners = new Set<() => void>();
  let nextId = 0;

  const onMessage = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || event.origin !== origin) return;
    const data = event.data as { chematic?: number; id?: number; result?: unknown; error?: string; event?: string } | null;
    if (data?.chematic !== 1) return;
    if (data.event === 'change') listeners.forEach((listener) => listener());
    if (data.id === undefined) return;
    const call = pending.get(data.id);
    if (!call) return;
    pending.delete(data.id);
    if (data.error === undefined) call.resolve(data.result); else call.reject(new Error(data.error));
  };
  window.addEventListener('message', onMessage);

  const send = (method: string, params: object | undefined, waitMs: number) => new Promise<unknown>((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`The editor did not answer ${method}`)); }, waitMs);
    pending.set(id, {
      resolve: (value) => { clearTimeout(timer); resolve(value); },
      reject: (error) => { clearTimeout(timer); reject(error); },
    });
    frame.contentWindow?.postMessage({ chematic: 1, id, method, params }, origin);
  });

  const dispose = () => {
    window.removeEventListener('message', onMessage);
    pending.forEach((call) => call.reject(new Error('The editor connection was closed')));
    pending.clear();
    listeners.clear();
  };
  const call = <T>(method: string, params?: object) => send(method, params, timeoutMs) as Promise<T>;
  const editor: ChematicEditor = {
    setMolecule: async (text) => { await call('setMolecule', { text }); },
    clear: async () => { await call('clear'); },
    getSmiles: () => call<string>('getSmiles'),
    getMolfile: (version = 'v2000') => call<string>('getMolfile', { version }),
    getSvg: (style = 'default') => call<string>('getSvg', { style }),
    getDocument: () => call<Molecule>('getDocument'),
    applyEdits: (edits) => call<Molecule>('applyEdits', { edits }),
    undo: () => call<boolean>('undo'),
    redo: () => call<boolean>('redo'),
    onChange: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose,
  };

  // The frame may still be loading, or may have announced itself before this call.
  const deadline = Date.now() + timeoutMs;
  const ping = (): Promise<ChematicEditor> => send('ping', undefined, 250).then(() => editor, (error: Error) => {
    if (Date.now() < deadline) return ping();
    dispose();
    throw error;
  });
  return ping();
}
