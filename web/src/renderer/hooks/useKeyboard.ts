import { useEffect } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { useMoleculeStore } from '../store/moleculeStore';
import { useUIStore } from '../store/uiStore';
import { MoleculeDto, Tool } from '../store/types';
import * as clipboard from '../lib/clipboard';
import * as wasmBridge from '../wasm/wasmBridge';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';
import { isEditableTarget, matchesShortcut } from '../lib/shortcuts';
import { promptLabel } from '../lib/groups';
import { HOVER_ELEMENT_KEYS, pasteInto, placeRing, sproutBond } from '../lib/drawing';

export function useKeyboard(openSidebar?: () => void) {
  const setTool = useCanvasStore((s) => s.setTool);
  const setZoom = useCanvasStore((s) => s.setZoom);
  const zoom = useCanvasStore((s) => s.zoom);
  const undo = useMoleculeStore((s) => s.undo);
  const redo = useMoleculeStore((s) => s.redo);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);
  const removeAtom = useMoleculeStore((s) => s.removeAtom);
  const removeBond = useMoleculeStore((s) => s.removeBond);
  const selectAll = useMoleculeStore((s) => s.selectAll);
  const deselectAll = useMoleculeStore((s) => s.deselectAll);
  const getSelectedAtoms = useMoleculeStore((s) => s.getSelectedAtoms);
  const getSelectedBonds = useMoleculeStore((s) => s.getSelectedBonds);
  const setFocusMode = useUIStore((s) => s.setFocusMode);
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen);
  const focusMode = useUIStore((s) => s.focusMode);
  const showModal = useUIStore((s) => s.showModal);
  const molecule = useMoleculeStore((s) => s.molecule);
  const setMolecule = useMoleculeStore((s) => s.setMolecule);
  const setStatus = useUIStore((s) => s.setStatus);
  const shortcutBindings = useUIStore((s) => s.shortcutBindings);

  useEffect(() => {
    const editUnderPointer = (key: string): boolean => {
      const { hoverAtomId, hoverBondId } = useCanvasStore.getState();
      const current = useMoleculeStore.getState().molecule;
      const atom = current.atoms.find((candidate) => candidate.id === hoverAtomId);
      const bond = atom ? undefined : current.bonds.find((candidate) => candidate.id === hoverBondId);
      const order = key === '1' ? 1 : key === '2' ? 2 : key === '3' ? 3 : null;
      if (atom && key === 'Enter') {
        const applied = promptLabel(current, { atomId: atom.id }, wasmBridge.parseMolecule);
        if (!applied) return true;
        if (applied.molecule) {
          pushUndo();
          setMolecule(applied.molecule);
        }
        setStatus(applied.message);
      } else if (atom && HOVER_ELEMENT_KEYS[key]) {
        pushUndo();
        useMoleculeStore.getState().updateAtom(atom.id, {
          element: HOVER_ELEMENT_KEYS[key], wildcard: false, wildcard_label: null, display_label: undefined,
        });
      } else if (atom && order !== null) {
        pushUndo();
        setMolecule(sproutBond(current, atom.id, { order, stereo: 0 }).molecule);
      } else if ((atom || bond) && key === '6') {
        pushUndo();
        setMolecule(placeRing(current, atom ? { atomId: atom.id } : { bondId: bond!.id }, { sides: 6, aromatic: false }));
      } else if (bond && order !== null) {
        pushUndo();
        useMoleculeStore.getState().updateBond(bond.id, { order, stereo: 0, either: undefined, ket: undefined });
      } else {
        return false;
      }
      return true;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Allow native editing behavior in all editable controls.
      const isInput = isEditableTarget(e.target);
      const shortcut = (action: keyof typeof shortcutBindings) => matchesShortcut(e, shortcutBindings[action]);

      // Cmd/Ctrl+K is a discoverability shortcut, not a chemistry mutation:
      // open the sidebar and put the feature search under the user's cursor.
      if (!isInput && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (openSidebar) openSidebar(); else setSidebarOpen(true);
        window.setTimeout(() => document.querySelector<HTMLInputElement>('[data-testid="sidebar-panel-search"]')?.focus(), 0);
        return;
      }

      if (shortcut('cut')) {
        if (!isInput) {
          e.preventDefault();
          const selectedAtoms = getSelectedAtoms();
          const selectedBonds = getSelectedBonds();
          if (selectedAtoms.length === 0 && selectedBonds.length === 0) {
            setStatus('Nothing selected to cut');
            return;
          }
          clipboard.copyMoleculeSmiles(molecule)
            .then(() => {
              pushUndo();
              selectedAtoms.forEach((atom) => removeAtom(atom.id));
              selectedBonds.forEach((bond) => removeBond(bond.id));
              setStatus('Cut selected structure');
            })
            .catch(() => setStatus('Cut failed: clipboard unavailable'));
        }
        return;
      }

      // Copy (Ctrl+C / Cmd+C)
      if (shortcut('copy')) {
        if (!isInput) {
          e.preventDefault();
          clipboard.copyMoleculeSmiles(molecule)
            .then(() => setStatus('Copied SMILES'))
            .catch(() => setStatus('Copy failed'));
        }
        return;
      }

      // Paste (Ctrl+V / Cmd+V)
      if (shortcut('paste')) {
        if (!isInput) {
          e.preventDefault();
          clipboard.pasteFromClipboard()
            .then((content) => runAnalysisInWorker('parse', undefined, undefined, undefined, content) as Promise<MoleculeDto>)
            .then((mol) => {
              pushUndo();
              const current = useMoleculeStore.getState().molecule;
              const next = pasteInto(current, mol);
              setMolecule(next);
              if (current.atoms.length > 0) useCanvasStore.getState().fitView(next);
              setStatus('Pasted structure');
            })
            .catch(() => setStatus('Paste failed: invalid format'));
        }
        return;
      }

      if (shortcut('duplicate')) {
        if (!isInput) {
          e.preventDefault();
          const duplicated = clipboard.duplicateMoleculeSelection(molecule);
          if (!duplicated) {
            setStatus('Nothing selected to duplicate');
            return;
          }
          pushUndo();
          setMolecule(duplicated);
          setStatus('Duplicated selected structure');
        }
        return;
      }

      // Clean Layout (Ctrl+L / Cmd+L)
      if (shortcut('cleanLayout')) {
        e.preventDefault();
        pushUndo();
        const cleaned = wasmBridge.cleanLayout(molecule);
        setMolecule(cleaned);
        setStatus('Layout cleaned');
        return;
      }

      // Export (Ctrl+E / Cmd+E)
      if (shortcut('export')) {
        e.preventDefault();
        // The browser build has no File menu: open its Export group and
        // focus the first format instead of pointing at a menu it lacks.
        const exportMenu = document.querySelector<HTMLDetailsElement>('details.browser-export-menu');
        if (exportMenu) {
          exportMenu.open = true;
          exportMenu.querySelector<HTMLButtonElement>('button')?.focus();
          setStatus('Export: choose MOL, SMILES, SVG, PNG or PDF');
        } else {
          setStatus('Use File > Export menu');
        }
        return;
      }

      // Ignore if typing in an input
      if (isInput) return;

      // Undo/Redo
      if (shortcut('undo')) {
        e.preventDefault();
        const changed = undo();
        const current = useMoleculeStore.getState().molecule;
        const summary = `${current.atoms.length} atom${current.atoms.length === 1 ? '' : 's'}, ${current.bonds.length} bond${current.bonds.length === 1 ? '' : 's'}`;
        setStatus(changed
          ? `Undid last edit. ${summary}.`
          : 'Nothing to undo.');
        return;
      }
      if (shortcut('redo')) {
        e.preventDefault();
        const changed = redo();
        const current = useMoleculeStore.getState().molecule;
        const summary = `${current.atoms.length} atom${current.atoms.length === 1 ? '' : 's'}, ${current.bonds.length} bond${current.bonds.length === 1 ? '' : 's'}`;
        setStatus(changed
          ? `Redid last edit. ${summary}.`
          : 'Nothing to redo.');
        return;
      }

      // Zoom
      if (shortcut('zoomIn') || (!e.ctrlKey && !e.metaKey && (e.key === '+' || e.key === '='))) {
        e.preventDefault();
        setZoom(zoom * 1.2);
        return;
      }
      if (shortcut('zoomOut') || (!e.ctrlKey && !e.metaKey && e.key === '-')) {
        e.preventDefault();
        setZoom(zoom / 1.2);
        return;
      }
      if (shortcut('zoomReset') || (!e.ctrlKey && !e.metaKey && e.key === '0')) {
        e.preventDefault();
        setZoom(1);
        return;
      }

      // Focus Mode
      if (shortcut('focusMode')) {
        e.preventDefault();
        setFocusMode(!focusMode);
        return;
      }

      // Help: Show Shortcuts
      if (shortcut('showShortcuts') || e.key === 'F1') {
        e.preventDefault();
        showModal('shortcuts');
        return;
      }

      // Typing over an atom or bond edits it, as in ChemDraw.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && editUnderPointer(e.key)) {
        e.preventDefault();
        return;
      }

      // Tool Selection
      const toolMap: Record<string, Tool> = {
        Escape: Tool.Select,
        'c': Tool.Atom_C,
        'n': Tool.Atom_N,
        'o': Tool.Atom_O,
        'p': Tool.Atom_P,
        's': Tool.Atom_S,
        '1': Tool.Bond_Single,
        '2': Tool.Bond_Double,
        '3': Tool.Bond_Triple,
        '4': Tool.Bond_Aromatic,
        '6': Tool.Ring_6,
      };

      const tool = toolMap[e.key];
      if (tool) {
        e.preventDefault();
        setTool(tool);
        return;
      }

      // Delete selected
      if (shortcut('delete') || e.key === 'Backspace') {
        e.preventDefault();
        const selectedAtoms = getSelectedAtoms();
        const selectedBonds = getSelectedBonds();

        if (selectedAtoms.length > 0 || selectedBonds.length > 0) {
          pushUndo();
          selectedAtoms.forEach((a) => removeAtom(a.id));
          selectedBonds.forEach((b) => removeBond(b.id));
        }
        return;
      }

      // Select All
      if (shortcut('selectAll')) {
        if (!isInput) {
          e.preventDefault();
          selectAll();
        }
        return;
      }

      // Deselect
      if (e.key === 'Escape') {
        e.preventDefault();
        deselectAll();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    setTool,
    setZoom,
    zoom,
    undo,
    redo,
    pushUndo,
    removeAtom,
    removeBond,
    selectAll,
    deselectAll,
    getSelectedAtoms,
    getSelectedBonds,
    setFocusMode,
    setSidebarOpen, openSidebar,
    focusMode,
    showModal,
    molecule,
    setMolecule,
    setStatus,
    shortcutBindings,
  ]);
}
