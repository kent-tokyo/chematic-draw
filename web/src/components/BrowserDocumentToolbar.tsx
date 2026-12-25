import { withAtomNotes } from '../renderer/lib/figureNotes';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MoleculeDto } from '../renderer/store/types';
import { moleculeFingerprint } from '../renderer/lib/moleculeKey';
import { writeKet } from '../renderer/lib/ket';
import { moleculeForClipboard, parsePastedContent } from '../renderer/lib/clipboard';
import { NameMenu } from './NameMenu';
import { BulkSdfButtons } from './BulkSdfButtons';
import { createSessionBundle, serializeSessionBundle, parseSessionBundle } from '../renderer/lib/sessionBundle';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import * as wasmBridge from '../renderer/wasm/wasmBridge';
import { browserDocumentHost } from '../lib/documentHost';
import { confirmBrowserExport } from '../lib/confirmExport';
import { confirmStructureImport } from '../lib/confirmImport';
import { readStructureFile } from '../lib/readStructureFile';
import { canPreserveCdxml, captureRichCdxmlSession, cdxmlLossSummary, serializeCdxmlForPath, type RichCdxmlSession } from '../renderer/lib/cdxmlWorkflow';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { svgToPngBytes } from '../renderer/lib/svgToPng';
import { figurePdf } from '../renderer/lib/figurePdf';
import { useUIStore } from '../renderer/store/uiStore';
import { exportSchemeAsJSON, importSchemeFromJSON } from '../renderer/lib/schemeExport';
import { useReactionSchemeStore } from '../renderer/store/reactionSchemeStore';
import type { ReactionSchemeContext } from '../renderer/store/types';

const MAX_RECOVERY_TEXT_LENGTH = 10_000_000;

interface BrowserDocumentToolbarProps {
  molecule: MoleculeDto;
  language: string;
  onMoleculeLoaded: (molecule: MoleculeDto, fileName?: string) => void;
  onNew: () => void;
  onStatus: (message: string) => void;
}

function documentFingerprint(molecule: MoleculeDto, scheme: ReactionSchemeContext | null): string {
  const authoredScheme = scheme && (scheme.title || scheme.description || scheme.steps.length > 0) ? scheme : null;
  // Joined by hand: stringifying the molecule text again would escape all of it on every drag frame.
  return `[${moleculeFingerprint(molecule)},${JSON.stringify(authoredScheme)}]`;
}

function serializeBrowserSession(molecule: MoleculeDto, scheme: ReactionSchemeContext | null): string {
  const bundle = {
    schema: 'chematic-draw/browser-session',
    schema_version: 1,
    session: JSON.parse(serializeSessionBundle(molecule, null)),
    reaction_document: scheme ? JSON.parse(exportSchemeAsJSON(scheme, null, null, null)) : null,
  };
  const text = `${JSON.stringify(bundle, null, 2)}\n`;
  parseBrowserSession(text);
  return text;
}

function parseBrowserSession(text: string): { molecule: MoleculeDto; scheme: ReactionSchemeContext | null; desktopRecovery: boolean } {
  if (text.length > MAX_RECOVERY_TEXT_LENGTH) throw new Error('Session bundle is too large.');
  const bundle = JSON.parse(text);
  if (bundle && typeof bundle === 'object' && !Array.isArray(bundle) && bundle.schema === undefined && bundle.molecule !== undefined) {
    if (bundle.filePath !== undefined && bundle.filePath !== null && (typeof bundle.filePath !== 'string' || bundle.filePath.length > 4096)) {
      throw new Error('Invalid desktop recovery file path.');
    }
    return { molecule: createSessionBundle(bundle.molecule, null).document.molecule, scheme: null, desktopRecovery: true };
  }
  if (bundle?.schema !== 'chematic-draw/browser-session') {
    return { molecule: parseSessionBundle(text).document.molecule, scheme: null, desktopRecovery: false };
  }
  if (bundle.schema_version !== 1) throw new Error('Unsupported browser session version.');
  const molecule = parseSessionBundle(JSON.stringify(bundle.session)).document.molecule;
  if (bundle.reaction_document === null) return { molecule, scheme: null, desktopRecovery: false };
  const scheme = importSchemeFromJSON(JSON.stringify(bundle.reaction_document));
  if (!scheme) throw new Error('Invalid reaction document in session bundle.');
  return { molecule, scheme, desktopRecovery: false };
}

export function BrowserDocumentToolbar({ molecule, language, onMoleculeLoaded, onNew, onStatus }: BrowserDocumentToolbarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  // The opened CDXML/CDX document, so that exporting keeps what the editor does not show.
  const cdxmlSession = useRef<RichCdxmlSession | null>(null);
  const smilesMenuRef = useRef<HTMLDetailsElement>(null);
  const [smilesInput, setSmilesInput] = useState('');
  const [loadingSmiles, setLoadingSmiles] = useState(false);
  const scheme = useReactionSchemeStore((state) => state.scheme);
  const loadScheme = useReactionSchemeStore((state) => state.loadScheme);
  const clearScheme = useReactionSchemeStore((state) => state.clearScheme);
  // Serializing a large molecule takes milliseconds; panning re-renders must not repeat it.
  const fingerprint = useMemo(() => documentFingerprint(molecule, scheme), [molecule, scheme]);
  const currentFingerprint = useRef(fingerprint);
  const initialFingerprint = useRef(fingerprint);
  useLayoutEffect(() => { currentFingerprint.current = fingerprint; }, [fingerprint]);
  const [savedFingerprint, setSavedFingerprint] = useState(() => fingerprint);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const isDirty = savedFingerprint !== fingerprint;
  const ja = language === 'ja';
  const reportRecoveryFailure = useCallback(() => onStatus(ja
    ? '自動復旧データを保存できません。セッションを保存してください。'
    : 'Automatic recovery could not update browser storage. Save your session.'), [ja, onStatus]);
  const clearRecoverySafely = useCallback(() => {
    void browserDocumentHost.clearRecovery().catch(reportRecoveryFailure);
  }, [reportRecoveryFailure]);
  const [compactToolbar, setCompactToolbar] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const update = () => setCompactToolbar(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const warnBeforeLeave = (event: BeforeUnloadEvent) => {
      if (!isDirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [isDirty]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const raw = await browserDocumentHost.readRecovery();
        if (raw) {
          const recovered = parseBrowserSession(raw);
          if (!cancelled) {
            const shouldRestore = window.confirm(ja ? '前回の編集を復元しますか？' : 'Restore the previous browser session?');
            if (shouldRestore) {
              if (currentFingerprint.current !== initialFingerprint.current && !window.confirm(ja
                ? '現在の変更を破棄して復元しますか？'
                : 'Discard current changes and restore the previous session?')) {
                setRecoveryReady(true);
                onStatus(ja ? '現在の編集を保持しました' : 'Kept current changes');
                return;
              }
              onMoleculeLoaded(recovered.molecule, 'browser-recovery.schematic.json');
              if (recovered.scheme) loadScheme(recovered.scheme); else clearScheme();
              onStatus(ja ? '前回のセッションを復元しました' : 'Previous session restored');
            } else {
              try { await browserDocumentHost.clearRecovery(); }
              catch { reportRecoveryFailure(); return; }
              onStatus(ja ? '復旧データを破棄しました' : 'Recovery discarded');
            }
          }
        }
        if (!cancelled) setRecoveryReady(true);
      } catch {
        if (!cancelled) {
          const discard = window.confirm(ja
            ? '復旧データを読み込めません。破棄して自動復旧を再開しますか？ キャンセルするとデータは保持されますが、自動復旧は停止します。'
            : 'Recovery data could not be read. Discard it and enable automatic recovery? Cancel keeps the data but disables automatic recovery.');
          if (discard) {
            try { await browserDocumentHost.clearRecovery(); }
            catch { reportRecoveryFailure(); return; }
            if (!cancelled) {
              setRecoveryReady(true);
              onStatus(ja ? '復旧データを破棄し、自動復旧を再開しました' : 'Recovery data discarded; automatic recovery enabled');
            }
          } else {
            onStatus(ja ? '自動復旧は停止中です。セッションを保存してください。' : 'Automatic recovery is disabled; save your session.');
          }
        }
      }
    })();
    return () => { cancelled = true; };
    // Restore exactly once when the browser host mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!recoveryReady) return;
    if (!isDirty) {
      clearRecoverySafely();
      return;
    }
    const timeout = window.setTimeout(() => {
      try {
        const snapshot = serializeBrowserSession(molecule, scheme);
        if (snapshot.length <= MAX_RECOVERY_TEXT_LENGTH) void browserDocumentHost.writeRecovery(snapshot).catch(reportRecoveryFailure);
        else reportRecoveryFailure();
      } catch {
        reportRecoveryFailure();
      }
    }, 2000);
    return () => window.clearTimeout(timeout);
  }, [molecule, scheme, recoveryReady, isDirty, clearRecoverySafely, reportRecoveryFailure]);

  const guardUnsaved = () => !isDirty || window.confirm(ja ? '未保存の変更を破棄しますか？' : 'Discard unsaved changes?');
  const guardChangesDuringLoad = (startedWith: string) => currentFingerprint.current === startedWith || window.confirm(ja
    ? '読み込み中に変更されました。現在の変更を破棄しますか？'
    : 'The document changed while loading. Discard current changes?');

  const handleNew = () => {
    if (!guardUnsaved()) return;
    onNew();
    cdxmlSession.current = null;
    clearScheme();
    setSavedFingerprint(documentFingerprint({ atoms: [], bonds: [] }, null));
    if (recoveryReady) clearRecoverySafely();
    onStatus(ja ? '新しい分子' : 'New molecule');
  };

  const handleSave = useCallback(() => {
    try {
      const fileName = `chematic-${new Date().toISOString().slice(0, 10)}.schematic.json`;
      browserDocumentHost.download(fileName, serializeBrowserSession(molecule, scheme), 'application/json;charset=utf-8');
      setSavedFingerprint(fingerprint);
      if (recoveryReady) clearRecoverySafely();
      onStatus(ja ? 'セッションをダウンロードしました' : 'Session downloaded');
    } catch (error) {
      onStatus(`${ja ? '保存に失敗しました' : 'Save failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [clearRecoverySafely, fingerprint, ja, molecule, onStatus, recoveryReady, scheme]);

  useEffect(() => {
    const saveOnShortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 's') return;
      if (document.querySelector('.browser-viewer')) return;
      event.preventDefault();
      handleSave();
    };
    window.addEventListener('keydown', saveOnShortcut);
    return () => window.removeEventListener('keydown', saveOnShortcut);
  }, [handleSave]);

  const openFile = async (file: File) => {
    if (!file || !guardUnsaved()) return;
    const startedWith = currentFingerprint.current;
    try {
      let content = await readStructureFile(file);
      let recordDescription = '';
      if (file.name.toLowerCase().endsWith('.sdf')) {
        const records = content.split(/^[ \t]*\$\$\$\$[ \t]*\r?(?:\n|$)/m).filter((record) => record.trim());
        if (records.length > 1) {
          const answer = window.prompt(
            ja ? `${records.length}件の分子があります。開く番号を入力してください。` : `This file contains ${records.length} molecules. Enter the number to open.`,
            '1',
          );
          if (answer === null) return;
          const index = Number(answer);
          if (!/^\d+$/.test(answer.trim()) || index < 1 || index > records.length) {
            throw new Error(ja ? '分子の番号が範囲外です' : 'Invalid molecule number');
          }
          content = records[index - 1];
          recordDescription = ja ? `（${records.length}件中${index}件目）` : ` (record ${index} of ${records.length})`;
        }
      }
      const session = file.name.toLowerCase().endsWith('.json') ? parseBrowserSession(content) : null;
      if (!session && !confirmStructureImport(content, language, true)) return;
      const loaded = session ? session.molecule : await parsePastedContent(content);
      if (!guardChangesDuringLoad(startedWith)) return;
      const savedScheme = session ? session.scheme : savedFingerprint ? JSON.parse(savedFingerprint)[1] : null;
      const loadedFingerprint = session?.desktopRecovery ? '' : documentFingerprint(loaded, savedScheme);
      onMoleculeLoaded(loaded, file.name);
      cdxmlSession.current = /<CDXML(?:\s|>)/.test(content) ? captureRichCdxmlSession(content, file.name, loaded) : null;
      if (session) {
        if (session.scheme) loadScheme(session.scheme); else clearScheme();
      }
      setSavedFingerprint(loadedFingerprint);
      if (session?.desktopRecovery) {
        onStatus(ja ? 'デスクトップ版の復旧データを開きました。セッションを保存してください。' : 'Opened desktop recovery data. Save a session to keep it.');
      } else {
        onStatus(ja ? `${file.name}${recordDescription} を開きました` : `Opened ${file.name}${recordDescription}`);
      }
    } catch (error) {
      onStatus(`${ja ? '読込に失敗しました' : 'Open failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleOpen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await openFile(file);
  };

  const handleSmiles = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = smilesInput.trim();
    if (!text || loadingSmiles || !guardUnsaved()) return;
    if (!confirmStructureImport(text, language)) return;
    const startedWith = currentFingerprint.current;
    setLoadingSmiles(true);
    try {
      const loaded = await parsePastedContent(text);
      if (!guardChangesDuringLoad(startedWith)) return;
      onMoleculeLoaded(loaded);
      cdxmlSession.current = null;
      if (smilesMenuRef.current) smilesMenuRef.current.open = false;
      onStatus(ja ? 'SMILESを読み込みました' : 'SMILES loaded');
    } catch (error) {
      onStatus(`${ja ? '読込に失敗しました' : 'Open failed'}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingSmiles(false);
    }
  };

  const handleCopy = async () => {
    if (!confirmBrowserExport(molecule, 'smiles', language)) return;
    try {
      const smiles = await runAnalysisInWorker('canonical-smiles', molecule) as string;
      await browserDocumentHost.writeClipboard(smiles);
      onStatus(ja ? 'SMILESをコピーしました' : 'SMILES copied');
    } catch (error) {
      onStatus(`${ja ? 'コピーに失敗しました' : 'Copy failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleCopyCdxml = async () => {
    if (!confirmBrowserExport(molecule, 'cdxml', language)) return;
    try {
      await browserDocumentHost.writeClipboard(exportCdxml(moleculeForClipboard(molecule)));
      onStatus(ja ? 'CDXMLをコピーしました（ChemDraw では Paste Special の CDXML Text）' : 'CDXML copied (in ChemDraw: Paste Special, CDXML Text)');
    } catch (error) {
      onStatus(`${ja ? 'コピーに失敗しました' : 'Copy failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const handleExport = async (format: 'mol' | 'mol-v3000' | 'sdf' | 'cml' | 'cdxml' | 'ket' | 'smiles' | 'svg' | 'png' | 'pdf') => {
    const source = format === 'cdxml' ? cdxmlSession.current : null;
    const preserved = source !== null && canPreserveCdxml(molecule, 'export.cdxml', source);
    if (!preserved && !confirmBrowserExport(molecule, format, language)) return;
    if (source && !preserved && !window.confirm([
      ja
        ? '今回の編集は元の CDXML に反映できません。分子構造、文字、矢印だけを書き出し、元の書式は失われます。'
        : 'These edits cannot be written into the original CDXML. Only structures, text and arrows will be exported, and the original formatting will be lost.',
      ...cdxmlLossSummary(source.source, language).map((item) => `• ${item}`),
      '',
      ja ? '続けますか？' : 'Continue?',
    ].join('\n'))) return;
    try {
      if (format === 'svg') {
        browserDocumentHost.download('chematic-structure.svg', wasmBridge.toSvg(withAtomNotes(molecule), useUIStore.getState().figureStyle), 'image/svg+xml;charset=utf-8');
      } else if (format === 'pdf') {
        const pdf = await figurePdf(wasmBridge.toSvg(withAtomNotes(molecule), useUIStore.getState().figureStyle));
        browserDocumentHost.downloadBase64('chematic-structure.pdf', pdf.base64, 'application/pdf');
        if (!pdf.embedded) {
          onStatus(ja ? '書き出しました（フォントは埋め込まれていません）' : 'Exported (fonts are not embedded)');
          return;
        }
      } else if (format === 'cdxml') {
        browserDocumentHost.download('chematic-structure.cdxml', preserved ? serializeCdxmlForPath(molecule, 'export.cdxml', source) : exportCdxml(molecule), 'chemical/x-cdxml;charset=utf-8');
      } else if (format === 'ket') {
        browserDocumentHost.download('chematic-structure.ket', writeKet(molecule), 'application/json;charset=utf-8');
      } else if (format === 'png') {
        const { pngDpi, pngTransparent, figureStyle } = useUIStore.getState();
        const png = await svgToPngBytes(wasmBridge.toSvg(withAtomNotes(molecule), figureStyle), pngDpi, pngTransparent);
        browserDocumentHost.download('chematic-structure.png', png, 'image/png');
      } else {
        const operation = format === 'mol' ? 'mol-v2000' : format === 'smiles' ? 'canonical-smiles' : format;
        const content = await runAnalysisInWorker(operation, molecule) as string;
        const extension = format === 'mol-v3000' ? 'mol' : format === 'smiles' ? 'smi' : format;
        const name = format === 'mol-v3000' ? 'chematic-structure-v3000' : 'chematic-structure';
        browserDocumentHost.download(`${name}.${extension}`, content, 'text/plain;charset=utf-8');
      }
      onStatus(ja ? '書き出しました' : 'Exported');
    } catch (error) {
      onStatus(`${ja ? '書き出しに失敗しました' : 'Export failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const buttonStyle: React.CSSProperties = {
    padding: '5px 8px', background: 'transparent', color: 'inherit',
    border: '1px solid currentColor', borderRadius: '4px', cursor: 'pointer', fontSize: '11px',
  };
  return (
    <div
      role="group"
      aria-label={ja ? 'ブラウザ文書操作' : 'Browser document actions'}
      onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }}
      onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) void openFile(file); }}
      style={{ display: 'flex', gap: '4px', alignItems: 'center' }}
    >
      <input ref={inputRef} type="file" data-testid="browser-open-input" onChange={handleOpen} hidden />
      <button type="button" data-testid="browser-new" onClick={handleNew} style={buttonStyle}>{ja ? '新規' : 'New'}</button>
      <button type="button" data-testid="browser-open" onClick={() => inputRef.current?.click()} style={buttonStyle}>{ja ? '開く' : 'Open'}</button>
      <button type="button" data-testid="browser-save" onClick={handleSave} style={buttonStyle}>{ja ? '保存' : 'Save'}{isDirty ? ' *' : ''}</button>
      <details ref={smilesMenuRef} className="browser-smiles-menu">
        <summary>SMILES</summary>
        <form onSubmit={(event) => void handleSmiles(event)}>
          <label htmlFor="browser-smiles-input">{ja ? 'SMILESを入力' : 'Enter SMILES'}</label>
          <input id="browser-smiles-input" value={smilesInput} onChange={(event) => setSmilesInput(event.target.value)} autoComplete="off" spellCheck={false} />
          <button type="submit" disabled={loadingSmiles || !smilesInput.trim()}>{ja ? '表示' : 'Show structure'}</button>
        </form>
      </details>
      <NameMenu language={language} onStatus={onStatus} />
      <details className="browser-export-menu" open={!compactToolbar}><summary>{ja ? "書き出し" : "Export"}</summary><div className="browser-export-content">
      <button type="button" data-testid="browser-export-mol" onClick={() => void handleExport('mol')} style={buttonStyle}>{ja ? 'MOL' : 'MOL'}</button>
      <button type="button" data-testid="browser-export-mol-v3000" onClick={() => void handleExport('mol-v3000')} style={buttonStyle}>MOL V3000</button>
      <button type="button" data-testid="browser-export-sdf" onClick={() => void handleExport('sdf')} style={buttonStyle}>SDF</button>
      <button type="button" data-testid="browser-export-cml" onClick={() => void handleExport('cml')} style={buttonStyle}>CML</button>
      <button type="button" data-testid="browser-export-cdxml" onClick={() => void handleExport('cdxml')} style={buttonStyle}>CDXML</button>
      <button type="button" data-testid="browser-export-ket" onClick={() => void handleExport('ket')} style={buttonStyle}>KET</button>
      <button type="button" data-testid="browser-export-smiles" onClick={() => void handleExport('smiles')} style={buttonStyle}>SMILES</button>
      <button type="button" data-testid="browser-export-svg" onClick={() => void handleExport('svg')} style={buttonStyle}>SVG</button>
      <button type="button" data-testid="browser-export-png" onClick={() => void handleExport('png')} style={buttonStyle}>PNG</button>
      <button type="button" data-testid="browser-export-pdf" onClick={() => void handleExport('pdf')} style={buttonStyle}>PDF</button>
      <button type="button" data-testid="browser-copy-smiles" onClick={handleCopy} style={buttonStyle}>{ja ? 'SMILESコピー' : 'Copy SMILES'}</button>
      <button type="button" data-testid="browser-copy-cdxml" onClick={() => void handleCopyCdxml()} style={buttonStyle}>{ja ? 'CDXMLコピー' : 'Copy CDXML'}</button>
      <BulkSdfButtons japanese={ja} onStatus={onStatus} style={buttonStyle} />
      </div></details>
    </div>
  );
}
