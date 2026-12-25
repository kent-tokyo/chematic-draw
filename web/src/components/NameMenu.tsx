import { useRef, useState } from 'react';
import { parsePastedContent } from '../renderer/lib/clipboard';
import { pasteInto } from '../renderer/lib/drawing';
import { localStructures, prepareNameLookup, pubchemStructures } from '../renderer/lib/nameLookup';
import { useCanvasStore } from '../renderer/store/canvasStore';
import { useMoleculeStore } from '../renderer/store/moleculeStore';

interface NameMenuProps { language: string; onStatus: (message: string) => void; }

/** Type a compound name; its structure is added to the drawing. */
export function NameMenu({ language, onStatus }: NameMenuProps) {
  const ja = language === 'ja';
  const menu = useRef<HTMLDetailsElement>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [unknown, setUnknown] = useState(false);

  const reset = () => {
    setCandidates([]);
    setUnknown(false);
  };

  const add = async (smiles: string) => {
    const parsed = await parsePastedContent(smiles);
    const { molecule, pushUndo, setMolecule } = useMoleculeStore.getState();
    const next = pasteInto(molecule, parsed);
    pushUndo();
    setMolecule(next);
    useCanvasStore.getState().fitView(next);
    onStatus(ja ? `${name.trim()} を追加しました` : `Added ${name.trim()}`);
    reset();
    setName('');
    if (menu.current) menu.current.open = false;
  };

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try {
      await task();
    } catch (error) {
      onStatus(`${ja ? '名前の検索に失敗しました' : 'Name lookup failed'}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const search = (lookup: (text: string) => Promise<string[]>, online: boolean) => run(async () => {
    reset();
    const found = await lookup(name.trim());
    if (found.length === 1) await add(found[0]);
    else if (found.length > 1) setCandidates(found);
    else if (online) onStatus(ja ? 'PubChem にも見つかりませんでした' : 'PubChem has no compound of that name');
    else setUnknown(true);
  });

  return (
    <details ref={menu} className="browser-smiles-menu" onToggle={(event) => { if (event.currentTarget.open) prepareNameLookup(language); }}>
      <summary>{ja ? '名前' : 'Name'}</summary>
      <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) void search(localStructures, false); }}>
        <label htmlFor="browser-name-input">{ja ? '化合物名を入力' : 'Compound name'}</label>
        <input id="browser-name-input" value={name} onChange={(event) => { setName(event.target.value); reset(); }} autoComplete="off" spellCheck={false} />
        <button type="submit" disabled={busy || !name.trim()}>{ja ? '追加' : 'Add structure'}</button>
        {unknown && (
          <>
            <span role="status">{ja ? 'オフラインでは読み取れません。' : 'Not read offline.'}</span>
            <button type="button" disabled={busy} onClick={() => void search(pubchemStructures, true)}>
              {ja ? 'PubChem で検索（名前を送信します）' : 'Search PubChem (sends the name)'}
            </button>
          </>
        )}
        {candidates.length > 0 && (
          <>
            <span role="status">{ja ? '候補が複数あります。選んでください。' : 'Several structures have this name. Choose one.'}</span>
            {candidates.map((smiles) => (
              <button type="button" key={smiles} disabled={busy} onClick={() => void run(() => add(smiles))}>{smiles}</button>
            ))}
          </>
        )}
      </form>
    </details>
  );
}
