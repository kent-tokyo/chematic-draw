import type { MoleculeDto } from '../store/types';
import { useMoleculeStore } from '../store/moleculeStore';
import * as wasmBridge from '../wasm/wasmBridge';
import { parsePastedContent } from './clipboard';
import { applyDocumentEdits } from './documentEdits';

/**
 * The messages a page that embeds the editor in an iframe (`?embed`) can send.
 * The client is `@chematic/web/embed`.
 */
interface Request { chematic: 1; id: number; method: string; params?: { text?: unknown; version?: unknown; style?: unknown; edits?: unknown } }

/** Whether this page runs inside another page's iframe as an embedded editor. */
export function isEmbedded(win: Window = window): boolean {
  return win.parent !== win && new URLSearchParams(win.location.search).has('embed');
}

function isRequest(data: unknown): data is Request {
  const request = data as Partial<Request> | null;
  return !!request && request.chematic === 1 && typeof request.id === 'number' && typeof request.method === 'string';
}

export async function runEmbedMethod(method: string, params: Request['params'], onLoad: (molecule: MoleculeDto) => void): Promise<unknown> {
  const { molecule, edit, undo, redo } = useMoleculeStore.getState();
  switch (method) {
    case 'ping': return true;
    case 'setMolecule': {
      if (typeof params?.text !== 'string') throw new Error('setMolecule needs a text');
      onLoad(await parsePastedContent(params.text));
      return true;
    }
    case 'clear': onLoad({ atoms: [], bonds: [] }); return true;
    case 'applyEdits':
      edit((current) => applyDocumentEdits(current, params?.edits, wasmBridge));
      return useMoleculeStore.getState().molecule;
    case 'undo': return undo();
    case 'redo': return redo();
    case 'getDocument': return molecule;
    case 'getSmiles': return molecule.atoms.length === 0 ? '' : wasmBridge.toCanonicalSmiles(molecule);
    case 'getMolfile': return params?.version === 'v3000' ? wasmBridge.toMolV3000(molecule) : wasmBridge.toMolV2000(molecule);
    case 'getSvg': {
      const style = params?.style;
      return wasmBridge.toSvg(molecule, style === 'acs' || style === 'nature' || style === 'rsc' ? style : 'default');
    }
    default: throw new Error(`Unknown method: ${method}`);
  }
}

/**
 * Answer the embedding page. Only the parent window is heard, and with
 * `?origin=` only that origin. Returns the function that stops listening.
 */
export function installEmbedApi(onLoad: (molecule: MoleculeDto) => void, win: Window = window): () => void {
  const allowed = new URLSearchParams(win.location.search).get('origin');
  const parent = win.parent;
  const onMessage = (event: MessageEvent) => {
    if (event.source !== parent || (allowed && event.origin !== allowed) || !isRequest(event.data)) return;
    const { id, method, params } = event.data;
    // A sandboxed or file: parent has the origin "null", which cannot be a target.
    const target = event.origin === 'null' ? '*' : event.origin;
    void runEmbedMethod(method, params, onLoad).then(
      (result) => parent.postMessage({ chematic: 1, id, result }, target),
      (error: unknown) => parent.postMessage({ chematic: 1, id, error: error instanceof Error ? error.message : String(error) }, target),
    );
  };
  win.addEventListener('message', onMessage);
  // The events carry no data; the parent asks for what it wants.
  const announce = (name: 'ready' | 'change') => parent.postMessage({ chematic: 1, event: name }, allowed ?? '*');
  const unsubscribe = useMoleculeStore.subscribe((state, previous) => { if (state.molecule !== previous.molecule) announce('change'); });
  announce('ready');
  return () => { win.removeEventListener('message', onMessage); unsubscribe(); };
}
