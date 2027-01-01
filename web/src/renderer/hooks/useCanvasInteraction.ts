import type { MoleculeDto } from '../store/types';
import { snapToGuides } from '../lib/alignment';
import { mapSelected, selectedItems } from '../lib/pageObjects';
import { useCallback, useRef, useState } from 'react';
import { SHAPE_KINDS, type DrawingShape, addAtom, addBond, addDrawingItem, removeAtom, removeBond, removeDrawingItem, updateAtom } from '../../../../packages/chematic-contract/src/index';
import { useMoleculeStore } from '../store/moleculeStore';
import { useCanvasStore } from '../store/canvasStore';
import { useUIStore } from '../store/uiStore';
import { useShowInspector } from './useShowInspector';
import { useMechanismStore } from '../store/mechanismStore';
import { Tool } from '../store/types';
import { hitTestAtom, hitTestBond, snapRadius } from '../lib/geometry';
import { calculateArrowPath, distanceToCurve } from '../lib/arrowGeometry';
import { getStepBoxAtPosition } from '../lib/schemeLayout';
import { useReactionSchemeStore } from '../store/reactionSchemeStore';
import { useCanvasKeyboard } from './useCanvasKeyboard';
import { findClickedArrow, hitTestDrawing } from '../lib/hitTestDrawing';
import { promptLabel } from '../lib/groups';
import { parseMolecule } from '../wasm/wasmBridge';
import { bondKindForTool, clickBond, dragBond, freeBond, placeRing, sproutBond } from '../lib/drawing';

const DRAG_THRESHOLD = 4;

/** Atom id 0 is valid for imported molecules, so do not use truthiness here. */
export function hasBondDragSource(atomId: number | undefined): atomId is number {
  return atomId !== undefined;
}

export interface CanvasInteractionHandlers {
  onMouseDown: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onMouseMove: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onMouseUp: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLCanvasElement>) => void;
  onFocus: (e: React.FocusEvent<HTMLCanvasElement>) => void;
  selectionRect: { left: number; top: number; right: number; bottom: number } | null;
  lasso: [number, number][] | null;
}

export function useCanvasInteraction(openSidebar?: () => void): CanvasInteractionHandlers {
  const dragStateRef = useRef<{
    type: 'none' | 'atom-drag' | 'object-drag' | 'bond-drag' | 'drawing-drag' | 'pan' | 'selection';
    startX: number;
    startY: number;
    atomId?: number;
    atomDragOffsets?: Array<{ id: number; dx: number; dy: number }>;
    bondFrom?: number;
    pushedUndo?: boolean;
    additive?: boolean;
    lasso?: [number, number][];
    /** The molecule as it was when a drag of the selection began. */
    origin?: MoleculeDto;
    drawingKind?: 'arrow' | 'bracket' | DrawingShape['kind'];
  }>({ type: 'none', startX: 0, startY: 0 });
  const [selectionRect, setSelectionRect] = useState<{ left: number; top: number; right: number; bottom: number } | null>(null);
  const [lasso, setLasso] = useState<[number, number][] | null>(null);

  const molecule = useMoleculeStore((s) => s.molecule);
  const activeTool = useCanvasStore((s) => s.activeTool);
  const setHoverAtom = useCanvasStore((s) => s.setHoverAtom);
  const setHoverBond = useCanvasStore((s) => s.setHoverBond);
  const setBondDrag = useCanvasStore((s) => s.setBondDrag);
  const pan = useCanvasStore((s) => s.pan);
  const activeSidebarPanel = useUIStore((s) => s.activeSidebarPanel);
  const setStatus = useUIStore((s) => s.setStatus);
  const mechanismArrows = useMechanismStore((s) => s.arrows);
  const arrowSelectionMode = useMechanismStore((s) => s.arrowSelectionMode);
  const pendingSourceAtomId = useMechanismStore((s) => s.pendingSourceAtomId);
  const scheme = useReactionSchemeStore((s) => s.scheme);
  const schemeLayout = useReactionSchemeStore((s) => s.schemeLayout);
  const setSelectedStepIndex = useReactionSchemeStore((s) => s.setSelectedStepIndex);
  const goToStep = useReactionSchemeStore((s) => s.goToStep);
  const setViewMode = useReactionSchemeStore((s) => s.setViewMode);
  const setHoveredStepIndex = useReactionSchemeStore((s) => s.setHoveredStepIndex);

  const edit = useMoleculeStore((s) => s.edit);
  const setMolecule = useMoleculeStore((s) => s.setMolecule);
  const moveAtoms = useMoleculeStore((s) => s.moveAtoms);
  const selectAtom = useMoleculeStore((s) => s.selectAtom);
  const selectBond = useMoleculeStore((s) => s.selectBond);
  const selectRegion = useMoleculeStore((s) => s.selectRegion);
  const selectDrawingItem = useMoleculeStore((s) => s.selectDrawingItem);
  const deselectAll = useMoleculeStore((s) => s.deselectAll);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);
  const setSelectedAtomIdForInspector = useUIStore((s) => s.setSelectedAtomIdForInspector);
  const setSelectedBondIdForInspector = useUIStore((s) => s.setSelectedBondIdForInspector);

  const showInspector = useShowInspector(openSidebar);

  const onMouseDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const { offset, zoom, screenToWorld } = useCanvasStore.getState();
      const canvasState = { offset, zoom };
      const radius = snapRadius(zoom, (e.nativeEvent as Partial<PointerEvent> | undefined)?.pointerType);
      const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;

      dragStateRef.current = {
        type: 'none',
        startX: screenX,
        startY: screenY,
      };
      setSelectionRect(null);
      setLasso(null);

      // Handle scheme view clicks - click on step to select and switch to edit
      if (scheme?.viewMode === 'scheme' && schemeLayout) {
        const clickedStepIndex = getStepBoxAtPosition(screenX, screenY, schemeLayout);
        if (clickedStepIndex !== null) {
          setSelectedStepIndex(clickedStepIndex);
          goToStep(clickedStepIndex);
          setViewMode('step');
          setStatus(`✓ Switched to Step ${clickedStepIndex + 1} - Edit mode`);
          return; // Don't process other clicks in scheme mode
        }
      }

      // Handle mechanism arrow selection mode
      if (activeSidebarPanel === 'mechanism' && arrowSelectionMode !== 'idle') {
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        if (atomId !== null) {
          if (arrowSelectionMode === 'awaitingSink' && pendingSourceAtomId === null) {
            // This is the source atom click
            useMechanismStore.getState().setPendingSourceAtomId(atomId);
            setStatus('Now click sink atom (electron sink)');
            return;
          } else if (arrowSelectionMode === 'awaitingSink' && pendingSourceAtomId !== null) {
            // This is the sink atom click
            if (atomId === pendingSourceAtomId) {
              setStatus('Source and sink atoms must be different');
              useMechanismStore.getState().cancelArrowSelection();
              return;
            }
            // Set the sink atom ID - MechanismPanel will watch for this and show the dialog
            useMechanismStore.getState().setPendingSinkAtomId(atomId);
            return;
          }
        } else {
          if (pendingSourceAtomId === null) {
            setStatus('Click on an atom to select source');
          } else {
            setStatus('Click on an atom to select sink');
          }
          return;
        }
      }

      // If not in arrow selection mode, check if clicking on an arrow to select it
      if (activeSidebarPanel === 'mechanism' && arrowSelectionMode === 'idle') {
        const clickedArrowId = findClickedArrow(
          screenX, screenY,
          mechanismArrows,
          molecule,
          { offset: useCanvasStore.getState().offset, zoom: useCanvasStore.getState().zoom }
        );

        if (clickedArrowId) {
          useMechanismStore.getState().setSelectedArrow(clickedArrowId);
          setStatus('✓ Arrow selected - edit label in panel');
          return;
        }
      }

      // Handle tool-specific logic
      if (activeTool === Tool.Select) {
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        const bondId = atomId === null ? hitTestBond(molecule, screenX, screenY, canvasState, radius) : null;
        const itemId = atomId === null && bondId === null ? hitTestDrawing(molecule, screenX, screenY, canvasState) : null;
        if (itemId !== null) {
          if (e.button === 2) return;
          const additive = e.shiftKey || e.ctrlKey;
          // A selected item drags the whole selection with it.
          if (additive || !selectedItems(molecule).some((item) => item.id === itemId)) selectDrawingItem(itemId, additive);
          dragStateRef.current = { type: 'object-drag', startX: screenX, startY: screenY, origin: useMoleculeStore.getState().molecule };
        } else if (atomId !== null) {
          // Context-menu right-clicks must not collapse an existing
          // multi-selection into the atom under the pointer. The dedicated
          // context-menu handler records the target and updates the Inspector;
          // selection mutation belongs to the primary-button path only.
          if (e.button === 2) return;
          const worldPos = screenToWorld(screenX, screenY);
          const selectedAtoms = molecule.atoms.filter((atom) => atom.selected);
          const dragAtoms = selectedAtoms.some((atom) => atom.id === atomId) ? selectedAtoms : molecule.atoms.filter((atom) => atom.id === atomId);
          dragStateRef.current = {
            type: 'atom-drag',
            startX: screenX,
            startY: screenY,
            atomId,
            atomDragOffsets: dragAtoms.map((atom) => ({ id: atom.id, dx: atom.x - worldPos.x, dy: atom.y - worldPos.y })),
          };
          // Text and arrows selected along with this atom come too.
          if (selectedAtoms.some((atom) => atom.id === atomId) && selectedItems(molecule).length > 0 && !(e.shiftKey || e.ctrlKey)) {
            dragStateRef.current = { type: 'object-drag', startX: screenX, startY: screenY, origin: molecule };
          }
          if (dragStateRef.current.type !== 'object-drag') selectAtom(atomId, e.shiftKey || e.ctrlKey);
          // Tracks "most recently clicked," not "currently selected" — a
          // Shift/Ctrl-click that toggles this atom back off still leaves
          // the Inspector showing it, same as right-click's "last thing you
          // pointed at" behavior. Clearing the bond keeps the two mutually
          // exclusive — otherwise a stale bond right-clicked earlier would
          // render alongside this atom's fields.
          setSelectedAtomIdForInspector(atomId);
          setSelectedBondIdForInspector(null);
          showInspector();
        } else if (bondId !== null) {
          selectBond(bondId, e.shiftKey || e.ctrlKey);
          setSelectedBondIdForInspector(bondId);
          setSelectedAtomIdForInspector(null);
          showInspector();
        } else if (e.shiftKey || e.altKey) {
          // Shift draws a rectangle, Alt a freehand lasso (with Shift it adds).
          dragStateRef.current = { type: 'selection', startX: screenX, startY: screenY, additive: e.shiftKey, lasso: e.altKey ? [[screenX, screenY]] : undefined };
          setSelectionRect({ left: screenX, top: screenY, right: screenX, bottom: screenY });
        } else {
          deselectAll();
          setSelectedAtomIdForInspector(null);
          setSelectedBondIdForInspector(null);
          showInspector();
        }
      } else if (activeTool === Tool.Eraser) {
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        const bondId = hitTestBond(molecule, screenX, screenY, canvasState, radius);
        const drawingId = hitTestDrawing(molecule, screenX, screenY, canvasState);
        if (drawingId !== null) {
          edit((current) => removeDrawingItem(current, drawingId));
        } else if (atomId !== null) {
          edit((current) => removeAtom(current, atomId));
        } else if (bondId !== null) {
          edit((current) => removeBond(current, bondId));
        }
      } else if (bondKindForTool(activeTool)) {
        if (e.button === 2) return;
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        const bondId = atomId === null ? hitTestBond(molecule, screenX, screenY, canvasState, radius) : null;
        if (atomId !== null) {
          // A click sprouts a bond, a drag chooses where it goes (mouse up).
          dragStateRef.current = { type: 'bond-drag', startX: screenX, startY: screenY, bondFrom: atomId };
        } else if (bondId !== null) {
          edit(() => clickBond(molecule, bondId, activeTool));
        } else {
          edit(() => freeBond(molecule, screenToWorld(screenX, screenY), bondKindForTool(activeTool)!));
        }
      } else if (activeTool === Tool.Ring_5 || activeTool === Tool.Ring_6 || activeTool === Tool.Ring_Aromatic) {
        if (e.button === 2) return;
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        const bondId = atomId === null ? hitTestBond(molecule, screenX, screenY, canvasState, radius) : null;
        const target = atomId !== null ? { atomId } : bondId !== null ? { bondId } : { point: screenToWorld(screenX, screenY) };
        const sides = activeTool === Tool.Ring_5 ? 5 : 6;
        edit(() => placeRing(molecule, target, { sides, aromatic: activeTool === Tool.Ring_Aromatic }));
        setStatus(`Inserted ${sides}-membered ${activeTool === Tool.Ring_Aromatic ? 'aromatic ' : ''}ring.`);
      } else if (activeTool === Tool.Atom_Label) {
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        const target = atomId !== null ? { atomId } : { point: screenToWorld(screenX, screenY) };
        const applied = promptLabel(molecule, target, parseMolecule);
        if (!applied) return;
        if (applied.molecule) edit(() => applied.molecule!);
        setStatus(applied.message);
      } else if (activeTool === Tool.Text) {
        const text = window.prompt('Text')?.trim();
        if (!text) return;
        const worldPos = screenToWorld(screenX, screenY);
        edit((current) => addDrawingItem(current, 'texts', { x: worldPos.x, y: worldPos.y, text }));
        setStatus('Inserted text annotation.');
      } else if (activeTool === Tool.Reaction_Arrow || activeTool === Tool.Bracket || (SHAPE_KINDS as readonly string[]).includes(activeTool)) {
        dragStateRef.current = {
          type: 'drawing-drag',
          startX: screenX,
          startY: screenY,
          drawingKind: activeTool === Tool.Reaction_Arrow ? 'arrow' : activeTool === Tool.Bracket ? 'bracket' : activeTool as unknown as DrawingShape['kind'],
        };
      } else if (activeTool.startsWith('atom_')) {
        const element = activeTool === Tool.Atom_C ? 'C' : activeTool.split('_')[1].toUpperCase();
        const atomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        if (atomId !== null) {
          // Change existing atom
          edit((current) => updateAtom(current, atomId, { element }));
        } else {
          // Add new atom
          const worldPos = screenToWorld(screenX, screenY);
          edit((current) => addAtom(current, { element, x: worldPos.x, y: worldPos.y }));
        }
      }
    },
    [molecule, activeTool, activeSidebarPanel, arrowSelectionMode, pendingSourceAtomId, mechanismArrows, selectAtom, selectBond, deselectAll, edit, setStatus, scheme, schemeLayout, setSelectedStepIndex, goToStep, setViewMode, setSelectedAtomIdForInspector, setSelectedBondIdForInspector, showInspector, selectDrawingItem]
  );

  const onMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const { offset, zoom, screenToWorld } = useCanvasStore.getState();
      const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const canvasState = { offset, zoom };
      const radius = snapRadius(zoom, (e.nativeEvent as Partial<PointerEvent> | undefined)?.pointerType);

      // Show hover feedback for scheme steps
      if (scheme?.viewMode === 'scheme' && schemeLayout) {
        const hoveredStepIndex = getStepBoxAtPosition(screenX, screenY, schemeLayout);
        setHoveredStepIndex(hoveredStepIndex);
      }

      // Check if hovering over arrow
      if (activeSidebarPanel === 'mechanism' && mechanismArrows.length > 0) {
        let foundArrowId: string | null = null;
        for (const arrow of mechanismArrows) {
          const path = calculateArrowPath(molecule, arrow, { offset: canvasState.offset, zoom: canvasState.zoom });
          if (path && distanceToCurve(screenX, screenY, path) < 8) {
            foundArrowId = arrow.id;
            break;
          }
        }
        useMechanismStore.getState().setHoverArrow(foundArrowId);
      }

      // Update hover state
      setHoverAtom(hitTestAtom(molecule, screenX, screenY, canvasState, radius));
      setHoverBond(hitTestBond(molecule, screenX, screenY, canvasState, radius));

      // Handle dragging
      const dx = screenX - dragStateRef.current.startX;
      const dy = screenY - dragStateRef.current.startY;
      const dist = Math.hypot(dx, dy);

      if (dragStateRef.current.type === 'none' && dist > DRAG_THRESHOLD) {
        if (e.buttons & 2 || (e.buttons & 1 && activeTool === Tool.Select)) {
          dragStateRef.current.type = 'pan';
        }
      }

      if (dragStateRef.current.type === 'pan') {
        pan(dx, dy);
        dragStateRef.current.startX = screenX;
        dragStateRef.current.startY = screenY;
      } else if (dragStateRef.current.type === 'atom-drag' && dragStateRef.current.atomId !== undefined) {
        // atom-drag is set eagerly at mousedown (see below), so a plain
        // click-select with no real movement must not move the atom or
        // push an undo checkpoint at all — gate on the same DRAG_THRESHOLD
        // 'pan' uses just above. Once a real drag is confirmed, keep
        // following the cursor every tick (don't re-check dist, which
        // would stall the drag if the cursor jitters back near the start).
        // The undo push itself fires exactly once, on the tick that first
        // crosses the threshold, immediately before that tick's own
        // move — so it captures the true pre-drag position, not one
        // already nudged by an earlier sub-threshold tick.
        if (dragStateRef.current.pushedUndo || dist > DRAG_THRESHOLD) {
          if (!dragStateRef.current.pushedUndo) {
            pushUndo();
            dragStateRef.current.pushedUndo = true;
          }
          const worldPos = screenToWorld(screenX, screenY);
          const offsets = dragStateRef.current.atomDragOffsets ?? [{ id: dragStateRef.current.atomId, dx: 0, dy: 0 }];
          // The atom under the pointer lines up with the atoms that stay.
          const moving = new Set(offsets.map((atom) => atom.id));
          const lead = offsets.find((atom) => atom.id === dragStateRef.current.atomId) ?? offsets[0];
          const snapped = lead
            ? snapToGuides({ x: worldPos.x + lead.dx, y: worldPos.y + lead.dy }, useMoleculeStore.getState().molecule.atoms.filter((atom) => !moving.has(atom.id)), 5 / zoom)
            : null;
          const shift = snapped && lead ? { x: snapped.point.x - (worldPos.x + lead.dx), y: snapped.point.y - (worldPos.y + lead.dy) } : { x: 0, y: 0 };
          useCanvasStore.getState().setGuides(snapped?.guides ?? {});
          moveAtoms(offsets.map((atom) => ({ id: atom.id, x: worldPos.x + atom.dx + shift.x, y: worldPos.y + atom.dy + shift.y })));
        }
      } else if (dragStateRef.current.type === 'object-drag' && dragStateRef.current.origin) {
        if (dragStateRef.current.pushedUndo || dist > DRAG_THRESHOLD) {
          if (!dragStateRef.current.pushedUndo) {
            pushUndo();
            dragStateRef.current.pushedUndo = true;
          }
          setMolecule(mapSelected(dragStateRef.current.origin, (p) => ({ x: p.x + dx / zoom, y: p.y + dy / zoom })));
        }
      } else if (dragStateRef.current.type === 'bond-drag') {
        setBondDrag(dragStateRef.current.bondFrom, { x: screenX, y: screenY });
      } else if (dragStateRef.current.type === 'selection' && dragStateRef.current.lasso) {
        dragStateRef.current.lasso.push([screenX, screenY]);
        setLasso([...dragStateRef.current.lasso]);
      } else if (dragStateRef.current.type === 'selection') {
        setSelectionRect({
          left: Math.min(dragStateRef.current.startX, screenX),
          top: Math.min(dragStateRef.current.startY, screenY),
          right: Math.max(dragStateRef.current.startX, screenX),
          bottom: Math.max(dragStateRef.current.startY, screenY),
        });
      }
    },
    [molecule, activeTool, setHoverAtom, setHoverBond, pan, moveAtoms, pushUndo, setBondDrag, setMolecule, activeSidebarPanel, mechanismArrows, scheme, schemeLayout, setHoveredStepIndex]
  );

  const onMouseUp = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const { offset, zoom } = useCanvasStore.getState();
      const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const canvasState = { offset, zoom };
      const radius = snapRadius(zoom, (e.nativeEvent as Partial<PointerEvent> | undefined)?.pointerType);

      if (dragStateRef.current.type === 'bond-drag' && hasBondDragSource(dragStateRef.current.bondFrom)) {
        const from = dragStateRef.current.bondFrom;
        const kind = bondKindForTool(activeTool);
        const targetAtomId = hitTestAtom(molecule, screenX, screenY, canvasState, radius);
        const moved = Math.hypot(screenX - dragStateRef.current.startX, screenY - dragStateRef.current.startY) > DRAG_THRESHOLD;
        if (kind && targetAtomId !== null && targetAtomId !== from) {
          edit((current) => addBond(current, { from, to: targetAtomId, order: kind.order, stereo: kind.stereo }));
        } else if (kind) {
          edit(() => (moved
            ? dragBond(molecule, from, useCanvasStore.getState().screenToWorld(screenX, screenY), kind)
            : sproutBond(molecule, from, kind).molecule));
        }
        setBondDrag(null);
      }

      if (dragStateRef.current.type === 'drawing-drag') {
        const distance = Math.hypot(screenX - dragStateRef.current.startX, screenY - dragStateRef.current.startY);
        if (distance >= DRAG_THRESHOLD) {
          const from = useCanvasStore.getState().screenToWorld(dragStateRef.current.startX, dragStateRef.current.startY);
          const to = useCanvasStore.getState().screenToWorld(screenX, screenY);
          if (dragStateRef.current.drawingKind === 'arrow') {
            edit((current) => addDrawingItem(current, 'arrows', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, kind: 'forward' }));
            setStatus('Inserted reaction arrow.');
          } else if (dragStateRef.current.drawingKind === 'bracket') {
            edit((current) => addDrawingItem(current, 'brackets', { x1: from.x, y1: from.y, x2: to.x, y2: to.y }));
            setStatus('Inserted bracket.');
          } else {
            const kind = dragStateRef.current.drawingKind!;
            const ends = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
            edit((current) => addDrawingItem(current, 'shapes', { kind, ...ends, ...(kind === 'arc' && { sweep: 90 }), ...(kind === 'orbital' && { orbital: 'p' as const }) }));
            setStatus('Inserted shape.');
          }
        }
      }

      if (dragStateRef.current.type === 'selection') {
        const left = Math.min(dragStateRef.current.startX, screenX);
        const right = Math.max(dragStateRef.current.startX, screenX);
        const top = Math.min(dragStateRef.current.startY, screenY);
        const bottom = Math.max(dragStateRef.current.startY, screenY);
        const { lasso } = dragStateRef.current;
        if (lasso ? lasso.length > 2 : right - left >= DRAG_THRESHOLD || bottom - top >= DRAG_THRESHOLD) {
          selectRegion({ left, top, right, bottom }, { offset, zoom }, dragStateRef.current.additive === true, lasso);
          setStatus('Selected objects in region.');
        }
        setSelectionRect(null);
        setLasso(null);
      }

      useCanvasStore.getState().setGuides({});
      dragStateRef.current = { type: 'none', startX: 0, startY: 0 };
    },
    [molecule, activeTool, edit, setBondDrag, selectRegion, setStatus]
  );

  const onPointerLeave = useCallback(() => {
    setHoverAtom(null);
    setHoverBond(null);
  }, [setHoverAtom, setHoverBond]);

  const onPointerCancel = useCallback(() => {
    dragStateRef.current = { type: 'none', startX: 0, startY: 0 };
    setBondDrag(null);
    setSelectionRect(null);
    setLasso(null);
  }, [setBondDrag]);

  const { onKeyDown, onFocus } = useCanvasKeyboard();

  return {
    onMouseDown,
    onMouseMove,
    onMouseUp,
    onPointerCancel,
    onPointerLeave,
    onKeyDown,
    onFocus,
    selectionRect,
    lasso,
  };
}
