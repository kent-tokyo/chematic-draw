import React, { useMemo, useState } from 'react';
import type { MoleculeDto } from '../renderer/store/types';
import { parsePastedContent } from '../renderer/lib/clipboard';
import { browserDocumentHost } from '../lib/documentHost';
import { confirmBrowserExport } from '../lib/confirmExport';
import { confirmStructureImport } from '../lib/confirmImport';
import * as wasm from '../renderer/wasm/wasmBridge';

interface Props {
  ready: boolean;
  language: string;
  onLanguageChange: (language: 'en' | 'ja') => void;
  onEdit: (molecule: MoleculeDto | null) => void;
}

export function BrowserViewer({ ready, language, onLanguageChange, onEdit }: Props) {
  const ja = language === 'ja';
  const [input, setInput] = useState('');
  const [molecule, setMolecule] = useState<MoleculeDto | null>(null);
  const [record, setRecord] = useState<{ index: number; total: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const svg = useMemo(() => {
    if (!molecule) return '';
    try { return wasm.toSvg(molecule); } catch { return ''; }
  }, [molecule]);

  const showStructure = async (text: string, selectedRecord: { index: number; total: number } | null = null) => {
    if (!confirmStructureImport(text, language)) return;
    setBusy(true);
    try {
      const parsed = await parsePastedContent(text);
      setMolecule(parsed);
      setRecord(selectedRecord);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  };

  const openFile = async (file: File) => {
    setBusy(true);
    try {
      let text = await file.text();
      let selectedRecord: { index: number; total: number } | null = null;
      if (file.name.toLowerCase().endsWith('.sdf')) {
        const records = text.split(/^[ \t]*\$\$\$\$[ \t]*\r?(?:\n|$)/m).filter((record) => record.trim());
        selectedRecord = { index: 1, total: records.length };
        if (records.length > 1) {
          const answer = window.prompt(ja ? `${records.length}件の分子があります。開く番号を入力してください。` : `This file contains ${records.length} molecules. Enter the number to open.`, '1');
          if (answer === null) return;
          const index = Number(answer);
          if (!/^\d+$/.test(answer.trim()) || index < 1 || index > records.length) { setError(ja ? '分子の番号が範囲外です' : 'Invalid molecule number'); return; }
          text = records[index - 1];
          selectedRecord = { index, total: records.length };
        }
        if (/^>\s*<[^>]+>/m.test(text) && !window.confirm(ja ? 'SDFの属性データは取り込まれません。分子を開きますか？' : 'SDF properties are not imported. Open the molecule?')) return;
      }
      await showStructure(text, selectedRecord);
    } finally { setBusy(false); }
  };

  const download = (format: 'mol' | 'mol-v3000' | 'sdf' | 'cml' | 'svg' | 'smi') => {
    if (!molecule) return;
    if (!confirmBrowserExport(molecule, format === 'smi' ? 'smiles' : format, language)) return;
    try {
      const content = format === 'mol' ? wasm.toMolV2000(molecule) : format === 'mol-v3000' ? wasm.toMolV3000(molecule)
        : format === 'sdf' ? wasm.toSdf(molecule) : format === 'cml' ? wasm.toCml(molecule)
          : format === 'smi' ? wasm.toCanonicalSmiles(molecule) : svg;
      const extension = format === 'mol-v3000' ? 'mol' : format;
      const name = format === 'mol-v3000' ? 'structure-v3000' : 'structure';
      const contentType = format === 'mol' || format === 'mol-v3000' ? 'chemical/x-mdl-molfile'
        : format === 'sdf' ? 'chemical/x-mdl-sdfile' : format === 'cml' ? 'chemical/x-cml'
          : format === 'smi' ? 'text/plain' : 'image/svg+xml';
      browserDocumentHost.download(`${name}.${extension}`, content, contentType);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };

  return <main className="browser-viewer" data-testid="browser-viewer">
    <header className="browser-viewer-header">
      <strong>chematic-draw</strong>
      <div className="browser-viewer-header-actions">
        <button onClick={() => onLanguageChange(ja ? 'en' : 'ja')}>{ja ? 'English' : '日本語'}</button>
        <button onClick={() => onEdit(null)}>{ja ? 'エディタを開く' : 'Open editor'}</button>
      </div>
    </header>
    <div className="browser-viewer-content">
      <h1>{ja ? '構造式を表示・変換' : 'View and convert chemical structures'}</h1>
      <p>{ja ? 'SMILESを入力するか、MOL・SDF・CMLファイルを開いてください。' : 'Enter a SMILES string or open a MOL, SDF or CML file.'}</p>
      <div className="browser-viewer-grid">
        <section className="browser-viewer-card">
          <label htmlFor="viewer-input">SMILES</label>
          <textarea id="viewer-input" value={input} onChange={(event) => setInput(event.target.value)} rows={4} spellCheck={false} />
          <div className="browser-viewer-actions">
            <button onClick={() => void showStructure(input.trim())} disabled={!ready || busy || !input.trim()}>{ja ? '構造式を表示' : 'Show structure'}</button>
            <label className="browser-viewer-file">{ja ? 'ファイルを開く' : 'Open file'}<input type="file" disabled={!ready || busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void openFile(file).catch((cause) => setError(String(cause))); }} /></label>
          </div>
          {error && <p role="alert" className="browser-viewer-error">{error}</p>}
        </section>
        <section className="browser-viewer-card">
          <div className="browser-viewer-preview" aria-label={ja ? '構造式' : 'Structure'}>{svg ? <div dangerouslySetInnerHTML={{ __html: svg }} /> : <span>{ja ? 'ここに構造式が表示されます' : 'Your structure appears here'}</span>}</div>
          {record && <p role="status">{ja ? `${record.total}件中${record.index}件目を表示中` : `Showing record ${record.index} of ${record.total}`}</p>}
          <div className="browser-viewer-actions">
            <button disabled={busy || !molecule} onClick={() => onEdit(molecule)}>{ja ? '編集する' : 'Edit structure'}</button>
            <button disabled={busy || !molecule} onClick={() => download('mol')}>MOL</button>
            <button disabled={busy || !molecule} onClick={() => download('mol-v3000')}>MOL V3000</button>
            <button disabled={busy || !molecule} onClick={() => download('sdf')}>SDF</button>
            <button disabled={busy || !molecule} onClick={() => download('cml')}>CML</button>
            <button disabled={busy || !molecule} onClick={() => download('smi')}>SMILES</button>
            <button disabled={busy || !svg} onClick={() => download('svg')}>SVG</button>
          </div>
        </section>
      </div>
    </div>
  </main>;
}
