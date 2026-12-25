import { useCallback } from 'react';
import { copySelection, cutSelection, pasteStructure, redoEdit, undoEdit } from '../lib/editorCommands';
import * as wasmBridge from '../wasm/wasmBridge';
import { isEditableTarget } from '../lib/shortcuts';
import type { RichCdxmlSession } from '../lib/cdxmlWorkflow';
import { useUIStore } from '../store/uiStore';
import { useMoleculeStore } from '../store/moleculeStore';
import { useCanvasStore } from '../store/canvasStore';
import { useElectronMenuCommands } from './useElectronMenuCommands';
import type { useDocumentFileActions } from './useDocumentFileActions';
import type { useDocumentExportActions } from './useDocumentExportActions';

type SelectionTransform = 'horizontal' | 'vertical' | 'rotate' | 'distribute-horizontal' | 'distribute-vertical' | 'flip-horizontal' | 'flip-vertical';

export interface AppMenuContext
  extends Pick<ReturnType<typeof useDocumentFileActions>, 'openDocument' | 'handleToolbarSave' | 'handleToolbarSaveAs'>,
  ReturnType<typeof useDocumentExportActions> {
  narrow: boolean;
  narrowSidebarOpen: boolean;
  setNarrowSidebarOpen: (open: boolean) => void;
  openSidebar: () => void;
  announce: (english: string, japanese: string) => void;
  applySelectionTransform: (kind: SelectionTransform) => void;
  setFilePath: (path: string | null) => void;
  setRichCdxmlSession: (session: RichCdxmlSession | null) => void;
}

const isTyping = () => isEditableTarget(document.activeElement);

/** Behavior of the Electron menu commands. No-op in the browser build. */
export function useAppMenuCommands({
  narrow, narrowSidebarOpen, setNarrowSidebarOpen, openSidebar, announce, applySelectionTransform,
  setFilePath, setRichCdxmlSession, openDocument, handleToolbarSave, handleToolbarSaveAs,
  exportSvg, exportPng, exportPdf, exportMol, exportSmiles, exportSession,
}: AppMenuContext): void {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const mainToolsOpen = useUIStore((s) => s.mainToolsOpen);
  const generalToolbarOpen = useUIStore((s) => s.generalToolbarOpen);
  const statusBarOpen = useUIStore((s) => s.statusBarOpen);
  const setTheme = useUIStore((s) => s.setTheme);
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen);
  const setMainToolsOpen = useUIStore((s) => s.setMainToolsOpen);
  const setGeneralToolbarOpen = useUIStore((s) => s.setGeneralToolbarOpen);
  const setStatusBarOpen = useUIStore((s) => s.setStatusBarOpen);
  const setTemplatePanelOpen = useUIStore((s) => s.setTemplatePanelOpen);
  const setWorkspaceProfile = useUIStore((s) => s.setWorkspaceProfile);
  const resetWorkspace = useUIStore((s) => s.resetWorkspace);
  const setStatus = useUIStore((s) => s.setStatus);
  const showModal = useUIStore((s) => s.showModal);
  const zoom = useCanvasStore((s) => s.zoom);
  const setZoom = useCanvasStore((s) => s.setZoom);
  const fitView = useCanvasStore((s) => s.fitView);
  const setMolecule = useMoleculeStore((s) => s.setMolecule);
  const clear = useMoleculeStore((s) => s.clear);
  const selectAll = useMoleculeStore((s) => s.selectAll);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);

  useElectronMenuCommands(useCallback((api) => {

      api.onMenuNew(() => {
        clear();
        setFilePath(null);
        setRichCdxmlSession(null);
        announce('New molecule', '新しい分子');
      });

      api.onMenuOpenFile((data: { path: string; content: string }) => { void openDocument(data); });
      api.onMenuSave(() => { void handleToolbarSave(); });
      api.onMenuSaveAs(() => { void handleToolbarSaveAs(); });

      api.onMenuExportSvg(() => { void exportSvg(); });
      api.onMenuExportPng(() => { void exportPng(); });
      api.onMenuExportPdf?.(() => { void exportPdf(); });
      api.onMenuExportMol(() => { void exportMol(); });
      api.onMenuExportSmiles(() => { void exportSmiles(); });
      api.onMenuExportJson?.(() => { void exportSession(); });

      api.onMenuZoomIn(() => setZoom(zoom * 1.2));
      api.onMenuZoomOut(() => setZoom(zoom / 1.2));
      api.onMenuZoomReset(() => setZoom(1));
      api.onMenuFitView?.(() => fitView(useMoleculeStore.getState().molecule));
      api.onMenuToggleSidebar(() => narrow ? setNarrowSidebarOpen(!narrowSidebarOpen) : setSidebarOpen(!sidebarOpen));
      api.onMenuToggleMainTools?.(() => setMainToolsOpen(!mainToolsOpen));
      api.onMenuToggleGeneralToolbar?.(() => setGeneralToolbarOpen(!generalToolbarOpen));
      api.onMenuToggleStatusBar?.(() => setStatusBarOpen(!statusBarOpen));
      api.onMenuToggleTheme(() => setTheme(theme === 'dark' ? 'light' : 'dark'));
      api.onMenuResetWorkspace?.(() => {
        resetWorkspace();
        setStatus(language === 'ja' ? 'ワークスペースを初期配置に戻しました' : 'Reset workspace layout.');
      });
      api.onMenuSetWorkspaceProfile?.((profile: string) => {
        if (profile === 'chemdraw' || profile === 'compact') setWorkspaceProfile(profile);
      });
      api.onMenuBatchProcess?.(() => showModal('batch'));
      api.onMenuUndoTimeline?.(() => showModal('undo'));
      api.onMenuShortcuts?.(() => showModal('shortcuts'));
      api.onMenuMigrationGuide?.(() => showModal('migration'));
      // main.js sends this, preload.js exposes it, but nothing subscribed —
      // same dead-wiring class as the Keyboard Shortcuts menu item earlier
      // this session. Guarded on the focused element the same way
      // useKeyboard.ts's own handlers are, so triggering this from the
      // Edit menu while a text input (e.g. SMARTS search) has focus doesn't
      // hijack it into selecting canvas atoms instead.
      api.onMenuSelectAll?.(() => {
        if (!isTyping()) {
          selectAll();
        }
      });

      // main.js's Edit > Undo/Redo used to be Electron's built-in
      // role: 'undo'/'redo' — a real Chromium execCommand that's a no-op
      // on this app's own molecule history (confirmed empirically) and
      // ignores any `click` handler outright whenever `role` is set, so
      // there was no way to route it to the app's real undo()/redo(). Now
      // custom items with no accelerator (see main.js) — Cmd+Z/Cmd+Shift+Z
      // keep working exactly as before via useKeyboard.ts's own keydown
      // listener; this only wires up the menu *click*, which previously
      // silently did nothing. Same typing guard as onMenuSelectAll above.
      api.onMenuUndo?.(() => { if (!isTyping()) undoEdit(); });
      api.onMenuRedo?.(() => { if (!isTyping()) redoEdit(); });
      api.onMenuCut?.(() => { if (!isTyping()) void cutSelection(); });

      // Same fix, same reason, as Undo/Redo above — role: 'copy'/'paste'
      // in main.js were confirmed empirically to be no-ops on this app
      // (webContents.copy()/paste() never touched the molecule or its
      // SMILES on the clipboard), now custom items with no accelerator.
      // Cmd+C/Cmd+V are unaffected, still handled entirely by
      // useKeyboard.ts's own keydown listener; this runs the same
      // editorCommands.ts logic for the menu *click* path.
      api.onMenuCopy?.(() => { if (!isTyping()) void copySelection(); });
      api.onMenuPaste?.(() => { if (!isTyping()) void pasteStructure(); });

      api.onMenuObjectAlignHorizontal?.(() => applySelectionTransform('horizontal'));
      api.onMenuObjectAlignVertical?.(() => applySelectionTransform('vertical'));
      api.onMenuObjectRotate?.(() => applySelectionTransform('rotate'));
      api.onMenuObjectDistributeHorizontal?.(() => applySelectionTransform('distribute-horizontal'));
      api.onMenuObjectDistributeVertical?.(() => applySelectionTransform('distribute-vertical'));
      api.onMenuObjectFlipHorizontal?.(() => applySelectionTransform('flip-horizontal'));
      api.onMenuObjectFlipVertical?.(() => applySelectionTransform('flip-vertical'));
      api.onMenuStructureClean?.(() => {
        const current = useMoleculeStore.getState().molecule;
        pushUndo();
        setMolecule(wasmBridge.cleanLayout(current));
        setStatus(language === 'ja' ? '構造を整形しました' : 'Cleaned structure layout.');
      });

      // Phase 6-10 Tools menu handlers
      api.onMenuToolStereoisomers?.(() => {
        useUIStore.getState().setActiveSidebarPanel('stereoisomers');
        openSidebar();
      });
      api.onMenuToolLipinski?.(() => {
        useUIStore.getState().setActiveSidebarPanel('lipinski');
        openSidebar();
      });
      api.onMenuToolProperties?.(() => {
        useUIStore.getState().setActiveSidebarPanel('properties');
        openSidebar();
      });
      api.onMenuToolMechanism?.(() => {
        useUIStore.getState().setActiveSidebarPanel('mechanism');
        openSidebar();
      });
      api.onMenuToolDatabase?.(() => {
        useUIStore.getState().setActiveSidebarPanel('database');
        openSidebar();
      });
      api.onMenuSearchResearch?.(() => {
        useUIStore.getState().setActiveSidebarPanel('research');
        openSidebar();
      });
      api.onMenuShowPanel?.((panel: string) => {
        if (panel === 'templates') {
          setTemplatePanelOpen(true);
          return;
        }
        const allowed = new Set(['inspector', 'query', 'stereo', 'reactions', 'mechanism', '3d', 'nmr', 'batch-results']);
        if (!allowed.has(panel)) return;
        useUIStore.getState().setActiveSidebarPanel(panel as 'inspector' | 'query' | 'stereo' | 'reactions' | 'mechanism' | '3d' | 'nmr' | 'batch-results');
        openSidebar();
      });

    return undefined;
  }, [theme, zoom, sidebarOpen, narrow, narrowSidebarOpen, setNarrowSidebarOpen, openSidebar, mainToolsOpen, generalToolbarOpen, statusBarOpen, language, selectAll, pushUndo, clear, setMolecule, setSidebarOpen, setMainToolsOpen, setGeneralToolbarOpen, setStatusBarOpen, setTemplatePanelOpen, setWorkspaceProfile, resetWorkspace, setStatus, setTheme, setZoom, fitView, showModal, announce, applySelectionTransform, setFilePath, setRichCdxmlSession, openDocument, handleToolbarSave, handleToolbarSaveAs, exportSvg, exportPng, exportPdf, exportMol, exportSmiles, exportSession]));
}
