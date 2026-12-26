import { create } from 'zustand';
import { UIState } from './types';
import { DEFAULT_SHORTCUT_BINDINGS, ShortcutBindings } from '../lib/shortcuts';
export type { AppLanguage, ContextMenuState, ModalType, SidebarPanel, WorkspaceProfile } from '../../../../packages/chematic-contract/src/index';
import type { AppLanguage, ContextMenuState, ModalType, SidebarPanel, WorkspaceProfile } from '../../../../packages/chematic-contract/src/index';
export type { BatchItemSummary, BatchProvenance, BatchResultSummary } from '../../../../packages/chematic-contract/src/index';
import type { BatchItemSummary, BatchProvenance, BatchResultSummary } from '../../../../packages/chematic-contract/src/index';

interface UIStoreState extends UIState {
  // Status bar
  statusMessage: string;
  statusExpiry: number; // timestamp

  // Sidebar
  activeSidebarPanel: SidebarPanel;
  // Just the id, not a snapshot: both left-click (Select tool) and
  // right-click (context menu) set this, and InspectorPanel looks the atom
  // up in `molecule.atoms` live on every render. A stored AtomDto used to go
  // stale the moment the atom changed after being selected, and plain
  // left-click never touched this at all — only right-click did.
  selectedAtomIdForInspector: number | null;
  selectedBondIdForInspector: number | null;

  // Context menu
  contextMenu: ContextMenuState | null;

  // Modals
  showShortcutsModal: boolean;
  showUndoModal: boolean;
  showBatchDialog: boolean;
  showSettingsModal: boolean;
  showMigrationModal: boolean;

  // Batch results history
  batchResults: BatchResultSummary[];
  shortcutBindings: ShortcutBindings;
  /** Resolution of PNG exports (pixels per inch, written to the PNG pHYs chunk). */
  pngDpi: PngDpi;
  /** PNG exports without the white background. */
  pngTransparent: boolean;
  /** Saved PNG, SVG and PDF figures carry the drawing, so it can be edited again. */
  embedDrawing: boolean;
  /** Mistakes (valence, overlapping atoms, wedges) are circled on the canvas. */
  showProblems: boolean;
  /** Drawing settings of SVG, PNG and PDF exports. */
  figureStyle: FigureStyle;
  /** Atom numbers on the canvas and in exported figures. */
  atomNumbers: boolean;
  /** R/S and E/Z beside stereocenters and double bonds. */
  stereoLabels: boolean;

  // Actions
  setTheme: (theme: 'dark' | 'light') => void;
  setLanguage: (lang: AppLanguage) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (width: number) => void;
  setMainToolsOpen: (open: boolean) => void;
  setGeneralToolbarOpen: (open: boolean) => void;
  setStatusBarOpen: (open: boolean) => void;
  setTemplatePanelOpen: (open: boolean) => void;
  setTemplatePanelWidth: (width: number) => void;
  setWorkspaceProfile: (profile: WorkspaceProfile) => void;
  resetWorkspace: () => void;
  setActiveSidebarPanel: (panel: SidebarPanel) => void;
  setSelectedAtomIdForInspector: (id: number | null) => void;
  setSelectedBondIdForInspector: (id: number | null) => void;
  setFocusMode: (enabled: boolean) => void;
  setStatus: (message: string, durationMs?: number) => void;
  clearStatus: () => void;
  showContextMenu: (x: number, y: number, atomId?: number, bondId?: number) => void;
  hideContextMenu: () => void;
  showModal: (type: ModalType) => void;
  hideModal: (type: ModalType) => void;
  addBatchResult: (
    operation: string,
    processed: number,
    failed: number,
    skipped: number,
    resultHash: string,
    errors: string[],
    provenance: BatchProvenance,
    details?: { cancelled: boolean; items: BatchItemSummary[]; retry?: BatchResultSummary['retry'] }
  ) => void;
  setShortcutBindings: (bindings: ShortcutBindings) => void;
  resetShortcutBindings: () => void;
  setPngDpi: (dpi: PngDpi) => void;
  setPngTransparent: (transparent: boolean) => void;
  setEmbedDrawing: (embed: boolean) => void;
  setShowProblems: (show: boolean) => void;
  setFigureStyle: (style: FigureStyle) => void;
  setAtomNumbers: (shown: boolean) => void;
  setStereoLabels: (shown: boolean) => void;
}

export const PNG_DPI_OPTIONS = [96, 150, 300, 600, 1200] as const;
export type PngDpi = typeof PNG_DPI_OPTIONS[number];
const PNG_DPI_STORAGE_KEY = 'chematic-draw/png-dpi-v1';

const PNG_TRANSPARENT_STORAGE_KEY = 'chematic-draw/png-transparent-v1';

function loadPngTransparent(): boolean {
  try {
    return globalThis.localStorage?.getItem(PNG_TRANSPARENT_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export type FigureStyle = 'default' | 'acs' | 'nature' | 'rsc';
const FIGURE_STYLE_STORAGE_KEY = 'chematic-draw/figure-style-v1';

function loadFigureStyle(): FigureStyle {
  try {
    const stored = globalThis.localStorage?.getItem(FIGURE_STYLE_STORAGE_KEY);
    return stored === 'acs' || stored === 'nature' || stored === 'rsc' ? stored : 'default';
  } catch {
    return 'default';
  }
}

function loadPngDpi(): PngDpi {
  try {
    const saved = Number(globalThis.localStorage?.getItem(PNG_DPI_STORAGE_KEY));
    if ((PNG_DPI_OPTIONS as readonly number[]).includes(saved)) return saved as PngDpi;
  } catch {
    // Storage may be unavailable (privacy mode, tests); fall back to the default.
  }
  return 300;
}

function loadFlag(key: string): boolean {
  try {
    return globalThis.localStorage?.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function saveFlag(key: string, value: boolean): void {
  try {
    globalThis.localStorage?.setItem(key, String(value));
  } catch {
    // Storage may be unavailable; the choice still holds for this session.
  }
}

export const useUIStore = create<UIStoreState>((set) => ({
  // Initial state
  theme: 'dark',
  language: 'en',
  sidebarOpen: true,
  sidebarWidth: 300,
  mainToolsOpen: true,
  generalToolbarOpen: true,
  statusBarOpen: true,
  templatePanelOpen: false,
  templatePanelWidth: 260,
  workspaceProfile: 'chemdraw',
  focusMode: false,
  statusMessage: '',
  statusExpiry: 0,
  activeSidebarPanel: 'inspector',
  selectedAtomIdForInspector: null,
  selectedBondIdForInspector: null,
  contextMenu: null,
  showShortcutsModal: false,
  showUndoModal: false,
  showBatchDialog: false,
  showSettingsModal: false,
  showMigrationModal: false,
  batchResults: [],
  shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS },
  pngDpi: loadPngDpi(),
  pngTransparent: loadPngTransparent(),
  embedDrawing: loadFlag('chematic-draw/no-embed-drawing') === false,
  showProblems: loadFlag('chematic-draw/hide-problems') === false,
  figureStyle: loadFigureStyle(),
  atomNumbers: loadFlag('chematic-draw/atom-numbers'),
  stereoLabels: loadFlag('chematic-draw/stereo-labels'),
  setAtomNumbers: (atomNumbers) => {
    saveFlag('chematic-draw/atom-numbers', atomNumbers);
    set({ atomNumbers });
  },
  setStereoLabels: (stereoLabels) => {
    saveFlag('chematic-draw/stereo-labels', stereoLabels);
    set({ stereoLabels });
  },

  setEmbedDrawing: (embedDrawing) => {
    saveFlag('chematic-draw/no-embed-drawing', !embedDrawing);
    set({ embedDrawing });
  },

  setShowProblems: (showProblems) => {
    saveFlag('chematic-draw/hide-problems', !showProblems);
    set({ showProblems });
  },

  setFigureStyle: (figureStyle) => {
    try {
      globalThis.localStorage?.setItem(FIGURE_STYLE_STORAGE_KEY, figureStyle);
    } catch {
      // Storage may be unavailable; the choice still holds for this session.
    }
    set({ figureStyle });
  },

  setPngTransparent: (pngTransparent) => {
    try {
      globalThis.localStorage?.setItem(PNG_TRANSPARENT_STORAGE_KEY, String(pngTransparent));
    } catch {
      // Storage may be unavailable; the choice still holds for this session.
    }
    set({ pngTransparent });
  },

  setPngDpi: (pngDpi) => {
    try {
      globalThis.localStorage?.setItem(PNG_DPI_STORAGE_KEY, String(pngDpi));
    } catch {
      // Persisting is best effort.
    }
    set({ pngDpi });
  },

  setTheme: (theme) => set({ theme }),

  setLanguage: (lang) => set({ language: lang }),

  setSidebarOpen: (open) => set({ sidebarOpen: open }),

  setMainToolsOpen: (open) => set({ mainToolsOpen: open }),

  setGeneralToolbarOpen: (open) => set({ generalToolbarOpen: open }),

  setStatusBarOpen: (open) => set({ statusBarOpen: open }),

  setTemplatePanelOpen: (open) => set({ templatePanelOpen: open }),

  setTemplatePanelWidth: (width) => set({ templatePanelWidth: Math.max(190, Math.min(480, width)) }),

  setWorkspaceProfile: (workspaceProfile) => set((state) => ({
    workspaceProfile,
    sidebarWidth: workspaceProfile === 'compact' ? Math.min(state.sidebarWidth, 240) : Math.max(state.sidebarWidth, 300),
    mainToolsOpen: true,
    generalToolbarOpen: true,
    statusBarOpen: true,
    templatePanelOpen: false,
    templatePanelWidth: 260,
  })),

  resetWorkspace: () => set({
    workspaceProfile: 'chemdraw',
    mainToolsOpen: true,
    sidebarOpen: true,
    sidebarWidth: 300,
    generalToolbarOpen: true,
    statusBarOpen: true,
    templatePanelOpen: false,
    templatePanelWidth: 260,
    activeSidebarPanel: 'inspector',
    focusMode: false,
  }),

  setSidebarWidth: (width) => {
    const clamped = Math.max(180, Math.min(480, width));
    set({ sidebarWidth: clamped });
  },

  setActiveSidebarPanel: (panel) => set({ activeSidebarPanel: panel }),

  setSelectedAtomIdForInspector: (id) => set({ selectedAtomIdForInspector: id }),

  setSelectedBondIdForInspector: (id) => set({ selectedBondIdForInspector: id }),

  setFocusMode: (enabled) => set({ focusMode: enabled }),

  setStatus: (message, durationMs = 3000) => {
    const expiry = Date.now() + durationMs;
    set({
      statusMessage: message,
      statusExpiry: expiry,
    });
  },

  clearStatus: () => {
    set({
      statusMessage: '',
      statusExpiry: 0,
    });
  },

  showContextMenu: (x, y, atomId, bondId) => {
    set({ contextMenu: { visible: true, x, y, atomId, bondId } });
  },

  hideContextMenu: () => {
    set({ contextMenu: null });
  },

  showModal: (type) => {
    if (type === 'shortcuts') set({ showShortcutsModal: true });
    if (type === 'undo') set({ showUndoModal: true });
    if (type === 'batch') set({ showBatchDialog: true });
    if (type === 'settings') set({ showSettingsModal: true });
    if (type === 'migration') set({ showMigrationModal: true });
  },

  hideModal: (type) => {
    if (type === 'shortcuts') set({ showShortcutsModal: false });
    if (type === 'undo') set({ showUndoModal: false });
    if (type === 'batch') set({ showBatchDialog: false });
    if (type === 'settings') set({ showSettingsModal: false });
    if (type === 'migration') set({ showMigrationModal: false });
  },

  addBatchResult: (operation, processed, failed, skipped, resultHash, errors, provenance, details = { cancelled: false, items: [] }) => {
    set((state) => ({
      batchResults: [
        ...state.batchResults,
        { operation, processed, failed, skipped, resultHash, errors, provenance, timestamp: Date.now(), ...details },
      ].slice(-10), // Keep last 10 results
    }));
  },
  setShortcutBindings: (shortcutBindings) => set({ shortcutBindings }),
  resetShortcutBindings: () => set({ shortcutBindings: { ...DEFAULT_SHORTCUT_BINDINGS } }),
}));
