import { installEmbedApi, isEmbedded, runEmbedMethod } from '../renderer/lib/embedApi';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import { connectChematic } from '../../../packages/chematic-web/src/embed';

jest.unmock('../renderer/store/moleculeStore');

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

function frame(search: string) {
  const parent = { postMessage: jest.fn() };
  let listener: ((event: unknown) => void) | undefined;
  const win = {
    parent, location: { search },
    addEventListener: (_: string, value: (event: unknown) => void) => { listener = value; },
    removeEventListener: jest.fn(),
  } as unknown as Window;
  const send = (data: unknown, origin = 'https://host.example', source: unknown = parent) => listener?.({ data, origin, source });
  return { win, parent, send };
}

describe('embed API', () => {
  beforeEach(() => useMoleculeStore.setState({ molecule: { atoms: [], bonds: [] } }));

  it('is on only inside an iframe that asks for it', () => {
    const { win } = frame('?embed');
    expect(isEmbedded(win)).toBe(true);
    expect(isEmbedded(frame('').win)).toBe(false);
    expect(isEmbedded(window)).toBe(false);
  });

  it('answers the parent, reports changes and refuses unknown methods', async () => {
    const { win, parent, send } = frame('?embed');
    const onLoad = jest.fn((molecule) => useMoleculeStore.getState().setMolecule(molecule));
    const stop = installEmbedApi(onLoad, win);
    expect(parent.postMessage).toHaveBeenCalledWith({ chematic: 1, event: 'ready' }, '*');
    send({ chematic: 1, id: 1, method: 'getSmiles' });
    send({ chematic: 1, id: 2, method: 'clear' });
    send({ chematic: 1, id: 3, method: 'erase' });
    send({ chematic: 1, id: 4, method: 'setMolecule' });
    send({ chematic: 1, id: 5, method: 'getDocument' }, 'https://host.example', {});
    send('noise');
    await flush();
    const replies = parent.postMessage.mock.calls.map(([message]) => message);
    expect(replies).toContainEqual({ chematic: 1, id: 1, result: '' });
    expect(replies).toContainEqual({ chematic: 1, id: 2, result: true });
    expect(replies).toContainEqual({ chematic: 1, id: 3, error: 'Unknown method: erase' });
    expect(replies).toContainEqual({ chematic: 1, id: 4, error: 'setMolecule needs a text' });
    expect(replies).toContainEqual({ chematic: 1, event: 'change' });
    expect(replies.some((reply) => reply.id === 5)).toBe(false);
    stop();
  });

  it('edits as one undo step, all or none, and goes back and forth', async () => {
    const run = (method: string, params?: object) => runEmbedMethod(method, params, jest.fn());
    useMoleculeStore.getState().clear();
    const document = await run('applyEdits', { edits: [
      { type: 'add-atom', atom: { element: 'C', x: 0, y: 0 } },
      { type: 'grow', atomId: 1, element: 'O' },
    ] });
    expect(document).toMatchObject({ atoms: [{ id: 1 }, { id: 2, element: 'O' }], bonds: [{ from: 1, to: 2 }] });
    expect(useMoleculeStore.getState().undoStack).toHaveLength(1);
    await expect(run('applyEdits', { edits: [{ type: 'remove-atom', atomId: 1 }, { type: 'remove-atom', atomId: 9 }] })).rejects.toThrow('Edit 2');
    expect(await run('getDocument')).toBe(document);
    expect(await run('undo')).toBe(true);
    expect(await run('undo')).toBe(false);
    expect(await run('redo')).toBe(true);
    expect(await run('getDocument')).toBe(document);
  });

  it('with ?origin= hears that origin only', async () => {
    const { win, parent, send } = frame('?embed&origin=https://host.example');
    installEmbedApi(jest.fn(), win);
    send({ chematic: 1, id: 1, method: 'ping' }, 'https://other.example');
    send({ chematic: 1, id: 2, method: 'ping' });
    await flush();
    expect(parent.postMessage.mock.calls.map(([message]) => message.id).filter(Boolean)).toEqual([2]);
  });

  it('the client pairs replies with calls', async () => {
    const element = document.createElement('iframe');
    element.src = 'https://editor.example/?embed';
    const reply = (data: object) => window.dispatchEvent(new MessageEvent('message', { data, origin: 'https://editor.example', source: child as unknown as Window }));
    const child = {
      postMessage: jest.fn((message: { id: number; method: string }) => {
        setTimeout(() => reply(message.method === 'getMolfile' ? { chematic: 1, id: message.id, error: 'no' } : { chematic: 1, id: message.id, result: 'CCO' }), 0);
      }),
    };
    Object.defineProperty(element, 'contentWindow', { value: child });
    const editor = await connectChematic(element);
    const changed = jest.fn();
    editor.onChange(changed);
    reply({ chematic: 1, event: 'change' });
    expect(changed).toHaveBeenCalled();
    await expect(editor.getSmiles()).resolves.toBe('CCO');
    await expect(editor.getMolfile()).rejects.toThrow('no');
    await editor.setMolecule('C');
    await editor.clear();
    await editor.getSvg();
    await editor.getDocument();
    await editor.applyEdits([{ type: 'clean-layout' }]);
    await editor.undo();
    await editor.redo();
    expect(child.postMessage).toHaveBeenCalledWith(expect.objectContaining({ method: 'applyEdits', params: { edits: [{ type: 'clean-layout' }] } }), 'https://editor.example');
    editor.dispose();
  });
});
