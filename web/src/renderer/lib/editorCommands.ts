/**
 * Undo, redo, cut, copy and paste, shared by the keyboard shortcuts and the
 * application menu so that both do the same thing and report it the same way.
 */
import { useCanvasStore } from '../store/canvasStore';
import { useMoleculeStore } from '../store/moleculeStore';
import { useUIStore } from '../store/uiStore';
import { parsePastedContent, pasteFromClipboard } from './clipboard';
import { pasteInto } from './drawing';
import { copyStructure, recallCopy } from './structureClipboard';
import { selectedItems } from './pageObjects';

function report(english: string, japanese: string): void {
  const { language, setStatus } = useUIStore.getState();
  setStatus(language === 'ja' ? japanese : english);
}

function reportHistory(changed: boolean, done: [string, string], nothing: [string, string]): void {
  if (!changed) {
    report(...nothing);
    return;
  }
  const { atoms, bonds } = useMoleculeStore.getState().molecule;
  const summary = `${atoms.length} atom${atoms.length === 1 ? '' : 's'}, ${bonds.length} bond${bonds.length === 1 ? '' : 's'}`;
  report(`${done[0]} ${summary}.`, `${done[1]}（原子 ${atoms.length}、結合 ${bonds.length}）`);
}

export function undoEdit(): void {
  reportHistory(useMoleculeStore.getState().undo(),
    ['Undid last edit.', '直前の編集を元に戻しました'], ['Nothing to undo.', '元に戻す編集はありません']);
}

export function redoEdit(): void {
  reportHistory(useMoleculeStore.getState().redo(),
    ['Redid last edit.', '編集をやり直しました'], ['Nothing to redo.', 'やり直す編集はありません']);
}

export async function copySelection(): Promise<void> {
  try {
    const { image } = await copyStructure(useMoleculeStore.getState().molecule);
    if (image) report('Copied picture and SMILES', '図とSMILESをコピーしました');
    else report('Copied SMILES', 'SMILESをコピーしました');
  } catch {
    report('Copy failed', 'コピーに失敗しました');
  }
}

export async function cutSelection(): Promise<void> {
  const { molecule } = useMoleculeStore.getState();
  const atoms = molecule.atoms.filter((atom) => atom.selected);
  const bonds = molecule.bonds.filter((bond) => bond.selected);
  if (atoms.length === 0 && bonds.length === 0 && selectedItems(molecule).length === 0) {
    report('Nothing selected to cut', '切り取る構造が選択されていません');
    return;
  }
  try {
    await copyStructure(molecule);
  } catch {
    report('Cut failed: clipboard unavailable', '切り取りに失敗しました');
    return;
  }
  const store = useMoleculeStore.getState();
  store.pushUndo();
  store.removeSelectedDrawing();
  atoms.forEach((atom) => store.removeAtom(atom.id));
  bonds.forEach((bond) => store.removeBond(bond.id));
  report('Cut selected structure', '選択した構造を切り取りました');
}

export async function pasteStructure(): Promise<void> {
  try {
    const content = await pasteFromClipboard();
    const pasted = recallCopy(content) ?? await parsePastedContent(content);
    const store = useMoleculeStore.getState();
    store.pushUndo();
    const next = pasteInto(useMoleculeStore.getState().molecule, pasted);
    store.setMolecule(next);
    useCanvasStore.getState().fitView(next);
    report('Pasted structure', '構造を貼り付けました');
  } catch {
    report('Paste failed: invalid format', '貼り付けに失敗しました：形式が不正です');
  }
}
