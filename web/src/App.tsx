import { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import { MoleculeCanvas } from './renderer/components/canvas/MoleculeCanvas';
import { Sidebar } from './renderer/components/sidebar/Sidebar';
import { ContextMenu } from './renderer/components/menu/ContextMenu';
import { ShortcutsModal } from './renderer/components/modals/ShortcutsModal';
import { SettingsModal } from './renderer/components/modals/SettingsModal';
import { UndoTimelineModal } from './renderer/components/modals/UndoTimeline';
import { BatchProcessDialog } from './renderer/components/modals/BatchProcessDialog';
import { useUIStore } from './renderer/store/uiStore';
import { useMoleculeStore } from './renderer/store/moleculeStore';
import { useCanvasStore } from './renderer/store/canvasStore';
import * as wasmBridge from './renderer/wasm/wasmBridge';
import { RichCdxmlSession } from './renderer/lib/cdxmlWorkflow';
import { useAppInitialization } from './renderer/hooks/useAppInitialization';
import { useAppMenuCommands } from './renderer/hooks/useAppMenuCommands';
import { useElectronMenuCommandContext } from './renderer/hooks/useElectronMenuCommandContext';
import { useWorkspacePreferencesPersistence } from './renderer/hooks/useWorkspacePreferencesPersistence';
import { useBatchProcessing } from './renderer/hooks/useBatchProcessing';
import { useDocumentFileActions } from './renderer/hooks/useDocumentFileActions';
import { useDocumentExportActions } from './renderer/hooks/useDocumentExportActions';
import { getElectronApi } from './renderer/electronApi';
import { alignSelectedAtoms, distributeSelectedAtoms, flipSelectedAtoms, rotateSelectedAtoms } from './renderer/lib/selectionTransforms';
import { BrowserDocumentToolbar } from './components/BrowserDocumentToolbar';
import { BrowserViewer } from './components/BrowserViewer';
import { MigrationGuideModal } from './renderer/components/modals/MigrationGuideModal';
import { GeneralToolbar, MainToolsPalette } from './renderer/components/WorkspaceChrome';
import { TemplateDrawer } from './renderer/components/TemplateDrawer';
import { isMacPlatform } from './renderer/lib/shortcuts';
import { AppStatusBar } from './renderer/components/AppStatusBar';
import { EngineStatus } from './renderer/components/EngineStatus';
import { installEmbedApi, isEmbedded } from './renderer/lib/embedApi';

export function App() {
  const [showBrowserViewer, setShowBrowserViewer] = useState(() => Boolean(window.__CHEMATIC_PLAYGROUND__) && !isEmbedded() && !new URLSearchParams(window.location.search).has('editor'));
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 680px)').matches);
  const [narrowSidebarOpen, setNarrowSidebarOpen] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 680px)');
    const update = () => { setNarrow(query.matches); setNarrowSidebarOpen(false); };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [richCdxmlSession, setRichCdxmlSession] = useState<RichCdxmlSession | null>(null);
  const { wasmStatus, wasmError, wasmLoaded, initialDocumentLoaded, settingsHydrated } = useAppInitialization({ setFilePath });
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const language = useUIStore((s) => s.language);
  const setLanguage = useUIStore((s) => s.setLanguage);
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const sidebarWidth = useUIStore((s) => s.sidebarWidth);
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen);
  const openSidebar = useCallback(() => {
    if (narrow) setNarrowSidebarOpen(true); else setSidebarOpen(true);
  }, [narrow, setSidebarOpen]);
  const mainToolsOpen = useUIStore((s) => s.mainToolsOpen);
  const setMainToolsOpen = useUIStore((s) => s.setMainToolsOpen);
  const generalToolbarOpen = useUIStore((s) => s.generalToolbarOpen);
  const statusBarOpen = useUIStore((s) => s.statusBarOpen);
  const templatePanelOpen = useUIStore((s) => s.templatePanelOpen);
  const templatePanelWidth = useUIStore((s) => s.templatePanelWidth);
  const setTemplatePanelOpen = useUIStore((s) => s.setTemplatePanelOpen);
  const workspaceProfile = useUIStore((s) => s.workspaceProfile);
  const activeSidebarPanel = useUIStore((s) => s.activeSidebarPanel);
  const activeTool = useCanvasStore((s) => s.activeTool);
  const setTool = useCanvasStore((s) => s.setTool);
  const setZoom = useCanvasStore((s) => s.setZoom);
  const fitView = useCanvasStore((s) => s.fitView);
  const zoom = useCanvasStore((s) => s.zoom);
  const molecule = useMoleculeStore((s) => s.molecule);
  const setMolecule = useMoleculeStore((s) => s.setMolecule);
  const clear = useMoleculeStore((s) => s.clear);
  const undo = useMoleculeStore((s) => s.undo);
  const redo = useMoleculeStore((s) => s.redo);
  const undoCount = useMoleculeStore((s) => s.undoStack.length);
  const redoCount = useMoleculeStore((s) => s.redoStack.length);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);
  const statusMessage = useUIStore((s) => s.statusMessage);
  const setStatus = useUIStore((s) => s.setStatus);
  const announce = useCallback((english: string, japanese: string) => {
    setStatus(language === 'ja' ? japanese : english);
  }, [language, setStatus]);
  const showModal = useUIStore((s) => s.showModal);
  const hideModal = useUIStore((s) => s.hideModal);
  const showBatchDialog = useUIStore((s) => s.showBatchDialog);
  const addBatchResult = useUIStore((s) => s.addBatchResult);
  const shortcutBindings = useUIStore((s) => s.shortcutBindings);
  const isBrowserHost = typeof window !== 'undefined' && Boolean(window.__CHEMATIC_PLAYGROUND__) && !getElectronApi();
  const applySelectionTransform = useCallback((kind: 'horizontal' | 'vertical' | 'rotate' | 'distribute-horizontal' | 'distribute-vertical' | 'flip-horizontal' | 'flip-vertical') => {
    const current = useMoleculeStore.getState().molecule;
    const minimum = kind.startsWith('distribute') ? 3 : 2;
    if (current.atoms.filter((atom) => atom.selected).length < minimum) {
      setStatus(language === 'ja' ? `${minimum}個以上の原子を選択してください` : `Select at least ${minimum} atoms.`);
      return;
    }
    pushUndo();
    const next = kind === 'rotate' ? rotateSelectedAtoms(current)
      : kind.startsWith('distribute-') ? distributeSelectedAtoms(current, kind.endsWith('horizontal') ? 'horizontal' : 'vertical')
      : kind.startsWith('flip-') ? flipSelectedAtoms(current, kind.endsWith('horizontal') ? 'horizontal' : 'vertical')
      : alignSelectedAtoms(current, kind === 'horizontal' ? 'horizontal' : 'vertical');
    setMolecule(next);
    setStatus(language === 'ja' ? '選択範囲を配置しました' : 'Arranged selection.');
  }, [language, pushUndo, setMolecule, setStatus]);
  const centerOnLoad = useCallback(() => useCanvasStore.getState().requestCenterOnLoad(), []);
  const { openDocument, handleToolbarOpen, handleToolbarSave, handleToolbarSaveAs, handleBrowserMoleculeLoaded } = useDocumentFileActions({
    molecule, filePath, richCdxmlSession, setMolecule, setFilePath, setRichCdxmlSession, setStatus, pushUndo, centerOnLoad,
  });
  const embedded = isEmbedded();
  const ready = wasmLoaded && initialDocumentLoaded;
  useEffect(() => (embedded && ready ? installEmbedApi(handleBrowserMoleculeLoaded) : undefined), [embedded, ready, handleBrowserMoleculeLoaded]);
  const { handleBatchProcess, handleRetryBatch } = useBatchProcessing({
    molecule, setMolecule, pushUndo, setStatus, addBatchResult, hideBatchModal: () => hideModal('batch'),
  });
  const { exportSvg, exportPng, exportPdf, exportMol, exportSmiles, exportSession } = useDocumentExportActions({
    molecule, filePath, setStatus, onExportCancelled: () => announce('Export cancelled', '書き出しをキャンセルしました'),
  });
  useWorkspacePreferencesPersistence({
    settingsHydrated, theme, language, sidebarOpen, sidebarWidth, mainToolsOpen, generalToolbarOpen,
    statusBarOpen, templatePanelOpen, templatePanelWidth, workspaceProfile, activeSidebarPanel, shortcutBindings,
  });

  // Autosave: debounced crash-recovery snapshot, written to a file main.js
  // clears on every clean quit. Its mere presence at next launch is what
  // signals the app didn't exit cleanly — not a "there are unsaved
  // changes" flag, since this app has no dirty-tracking to base one on.
  useEffect(() => {
    const api = getElectronApi();
    if (!api) return;
    const timeout = setTimeout(() => {
      api.autosaveWrite(molecule, filePath);
    }, 2000);
    return () => clearTimeout(timeout);
  }, [molecule, filePath]);


  useAppMenuCommands({
    narrow, narrowSidebarOpen, setNarrowSidebarOpen, openSidebar, announce, applySelectionTransform,
    setFilePath, setRichCdxmlSession, openDocument, handleToolbarSave, handleToolbarSaveAs,
    exportSvg, exportPng, exportPdf, exportMol, exportSmiles, exportSession,
  });

  // Keyboard shortcuts for Phase 3-5
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac = isMacPlatform();
      const cmdKey = isMac ? e.metaKey : e.ctrlKey;

      // Cmd+Ctrl+Z / Ctrl+Alt+Z: Undo Timeline
      if (cmdKey && (isMac ? e.ctrlKey : e.altKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        showModal('undo');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showModal]);
  const primaryModifier = isMacPlatform() ? 'Cmd' : 'Ctrl';
  const selectedAtomCount = molecule.atoms.filter((atom) => atom.selected).length;
  const selectedBondCount = molecule.bonds.filter((bond) => bond.selected).length;
  useElectronMenuCommandContext({
    atomCount: molecule.atoms.length,
    selectedAtomCount,
    selectedBondCount,
    canUndo: undoCount > 0,
    canRedo: redoCount > 0,
    sidebarOpen,
    mainToolsOpen,
    generalToolbarOpen,
    statusBarOpen,
    templatePanelOpen,
    workspaceProfile,
    activeSidebarPanel,
  });


  const handleCleanStructure = () => {
    if (molecule.atoms.length === 0) return;
    pushUndo();
    setMolecule(wasmBridge.cleanLayout(molecule));
    announce('Cleaned structure layout.', '構造を整形しました');
  };

  return (
    <div
      data-testid="app-root"
      data-ready={wasmLoaded && initialDocumentLoaded}
      data-wasm-status={wasmStatus}
      data-workspace-profile={workspaceProfile}
      className={`app-root workspace-${workspaceProfile}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        backgroundColor: theme === 'dark' ? '#1e1e1e' : '#ffffff',
        color: theme === 'dark' ? '#ffffff' : '#000000',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      {/* Screen-reader announcer for useUIStore's statusMessage (save/
          export results, keyboard canvas-editing feedback, etc.) —
          setStatus() was previously called throughout the app but nothing
          ever rendered statusMessage, so none of it reached assistive
          technology. Visually hidden via clip, not display:none/
          visibility:hidden, which would hide it from AT too. */}
      <div
        aria-live="polite"
        role="status"
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        {statusMessage}
      </div>
      <ContextMenu />
      <ShortcutsModal />
      <MigrationGuideModal />
      <UndoTimelineModal />
      <SettingsModal />
      {showBatchDialog && <BatchProcessDialog onProcess={handleBatchProcess} onCancel={() => hideModal('batch')} />}
      {generalToolbarOpen && <GeneralToolbar
        language={language}
        theme={theme}
        sidebarOpen={narrow ? narrowSidebarOpen : sidebarOpen}
        mainToolsOpen={mainToolsOpen}
        undoCount={undoCount}
        redoCount={redoCount}
        selectedAtomCount={selectedAtomCount}
        atomCount={molecule.atoms.length}
        bondCount={molecule.bonds.length}
        zoom={zoom}
        primaryModifier={primaryModifier}
        documentActions={isBrowserHost && !embedded && initialDocumentLoaded ? (
          <BrowserDocumentToolbar
            molecule={molecule}
            language={language}
            onMoleculeLoaded={handleBrowserMoleculeLoaded}
            onNew={() => { clear(); setFilePath(null); setRichCdxmlSession(null); }}
            onStatus={setStatus}
          />
        ) : undefined}
        onNew={!isBrowserHost ? () => { clear(); setFilePath(null); setRichCdxmlSession(null); announce('New molecule', '新しい分子'); } : undefined}
        onOpen={!isBrowserHost ? () => { void handleToolbarOpen(); } : undefined}
        onSave={!isBrowserHost ? () => { void handleToolbarSave(); } : undefined}
        onClean={handleCleanStructure}
        onZoomIn={() => setZoom(zoom * 1.2)}
        onZoomOut={() => setZoom(zoom / 1.2)}
        onZoomReset={() => setZoom(1)}
        onUndo={() => { if (undo()) announce('Undid last edit', '直前の編集を元に戻しました'); }}
        onRedo={() => { if (redo()) announce('Redid last edit', '編集をやり直しました'); }}
        onAlignHorizontal={() => applySelectionTransform('horizontal')}
        onAlignVertical={() => applySelectionTransform('vertical')}
        onRotate={() => applySelectionTransform('rotate')}
        onFit={() => fitView(molecule)}
        onShowSidebar={openSidebar}
        onShowMainTools={() => setMainToolsOpen(true)}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onOpenSettings={() => showModal('settings')}
        onToggleLanguage={() => setLanguage(language === 'ja' ? 'en' : 'ja')}
        onOpenShortcuts={() => showModal('shortcuts')}
        onOpenMigration={() => showModal('migration')}
      />}

      {/* Canvas Area with Sidebar — not mounted until WASM is actually ready,
          so no individual panel needs to guess whether it's safe to call
          wasmBridge yet. */}
      <div className="workspace-area" style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
        {wasmStatus === 'ready' && (
          <>
            {mainToolsOpen && <MainToolsPalette activeTool={activeTool} language={language} onSelectTool={setTool} onOpenTemplates={() => setTemplatePanelOpen(true)} />}
            <TemplateDrawer />
            <MoleculeCanvas onOpenSidebar={openSidebar} />
            <Sidebar onRetryBatch={handleRetryBatch} narrowOpen={narrow ? narrowSidebarOpen : undefined} onCloseNarrow={narrow ? () => setNarrowSidebarOpen(false) : undefined} />
          </>
        )}
        <EngineStatus status={wasmStatus} error={wasmError} language={language} />
      </div>

      {statusBarOpen && <AppStatusBar language={language} theme={theme} />}
      {isBrowserHost && showBrowserViewer && <BrowserViewer
        ready={wasmLoaded && initialDocumentLoaded}
        language={language}
        onLanguageChange={setLanguage}
        onEdit={(loaded) => {
          if (loaded && !window.confirm(language === 'ja' ? 'エディタで開いている構造を置き換えますか？' : 'Replace the structure currently open in the editor?')) return;
          if (loaded) handleBrowserMoleculeLoaded(loaded);
          setShowBrowserViewer(false);
        }}
      />}
    </div>
  );
}

export function mountApp(rootElement: HTMLElement | null = document.getElementById('root')): void {
  if (!rootElement) throw new Error('Chematic Draw mount element was not found');
  ReactDOM.createRoot(rootElement).render(<App />);
}
