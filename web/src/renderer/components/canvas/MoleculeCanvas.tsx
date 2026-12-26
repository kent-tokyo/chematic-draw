import { CanvasGuides } from './CanvasGuides';
import { useFormulaSummary } from '../../hooks/useFormulaSummary';
import { useAtomNotes } from '../../hooks/useAtomNotes';
import { useStructureProblems } from '../../hooks/useStructureProblems';
import { useCanvasResize } from '../../hooks/useCanvasResize';
import { useTemplateDrop } from '../../hooks/useTemplateDrop';
import { useEditPageObject } from '../../hooks/useEditPageObject';
import { RotateHandle } from './RotateHandle';
import React, { useRef, useEffect, useMemo } from 'react';
import { useMoleculeStore } from '../../store/moleculeStore';
import { useCanvasStore } from '../../store/canvasStore';
import { useUIStore } from '../../store/uiStore';
import { useMechanismStore } from '../../store/mechanismStore';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useCanvasInteraction } from '../../hooks/useCanvasInteraction';
import { useContextMenu } from '../../hooks/useContextMenu';
import { CanvasRenderer } from './CanvasRenderer';
import { Tool } from '../../store/types';

import { useReactionSchemeStore } from '../../store/reactionSchemeStore';

export function MoleculeCanvas({ onOpenSidebar }: { onOpenSidebar?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Lives in canvasStore, not local state — centerViewOnLoad (triggered
  // from renderer.tsx's fresh-document load sites) needs to read it
  // regardless of which component last measured the canvas.
  const canvasSize = useCanvasStore((s) => s.canvasSize);
  const pendingCenter = useCanvasStore((s) => s.pendingCenter);
  const centerViewOnLoad = useCanvasStore((s) => s.centerViewOnLoad);

  // Hooks
  useKeyboard(onOpenSidebar);
  const interactionHandlers = useCanvasInteraction(onOpenSidebar);
  const { handleContextMenu } = useContextMenu(onOpenSidebar);
  const editPageObject = useEditPageObject();

  // Get state directly to avoid selector infinite loops
  const molecule = useMoleculeStore((s) => s.molecule);
  // These are render inputs, so subscribe to them rather than reading a
  // one-off snapshot. Without a selector subscription, hit-test updates
  // changed the store but never re-painted the hover affordance.
  const hoverAtomId = useCanvasStore((s) => s.hoverAtomId);
  const guides = useCanvasStore((s) => s.guides);
  const hoverBondId = useCanvasStore((s) => s.hoverBondId);
  const offset = useCanvasStore((s) => s.offset);
  const zoom = useCanvasStore((s) => s.zoom);
  const activeTool = useCanvasStore((s) => s.activeTool);
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const bondDragPos = useCanvasStore((s) => s.bondDragPos);
  const bondDragFrom = useCanvasStore((s) => s.bondDragFrom);
  const activeSidebarPanel = useUIStore((s) => s.activeSidebarPanel);
  const mechanismArrows = useMechanismStore((s) => s.arrows);
  const selectedArrowId = useMechanismStore((s) => s.selectedArrowId);
  const hoverArrowId = useMechanismStore((s) => s.hoverArrowId);
  const scheme = useReactionSchemeStore((s) => s.scheme);
  const getCurrentStep = useReactionSchemeStore((s) => s.getCurrentStep);
  const schemeLayout = useReactionSchemeStore((s) => s.schemeLayout);
  const selectedStepIndex = useReactionSchemeStore((s) => s.selectedStepIndex);
  const hoveredStepIndex = useReactionSchemeStore((s) => s.hoveredStepIndex);
  const recalculateLayout = useReactionSchemeStore((s) => s.recalculateLayout);

  const selectedAtomIds = useMemo(() =>
    molecule.atoms.filter((a) => a.selected).map((a) => a.id),
    [molecule]
  );
  const selectedBondIds = useMemo(() =>
    molecule.bonds.filter((b) => b.selected).map((b) => b.id),
    [molecule]
  );

  // If in a reaction scheme, show current step's products; otherwise show the molecule
  const displayMolecule = useMemo(() => {
    if (scheme && scheme.steps.length > 0) {
      const currentStep = getCurrentStep();
      if (currentStep && currentStep.products.length > 0) {
        // Show first product of current step
        return currentStep.products[0];
      }
    }
    return molecule;
  }, [scheme, getCurrentStep, molecule]);

  const atomCount = displayMolecule.atoms.length;
  const bondCount = displayMolecule.bonds.length;
  const visibleFormulaSummary = useFormulaSummary(displayMolecule);
  const notes = useAtomNotes(displayMolecule);
  const problemAtoms = useStructureProblems(displayMolecule);

  const canvasLabel =
    scheme?.viewMode === 'scheme' && scheme.steps.length > 0
      ? `Reaction scheme canvas: ${scheme.steps.length} step${scheme.steps.length === 1 ? '' : 's'}`
      : atomCount === 0
      ? 'Molecular structure canvas, empty'
      : `Molecular structure: ${visibleFormulaSummary}${atomCount} atom${atomCount === 1 ? '' : 's'}, ${bondCount} bond${bondCount === 1 ? '' : 's'}`;
  const schemeCanvasDescription = scheme?.viewMode === 'scheme' && scheme.steps.length > 0
    ? scheme.steps.map((step, index) => `Step ${index + 1}: ${step.reactants.length} reactant${step.reactants.length === 1 ? '' : 's'}, ${step.products.length} product${step.products.length === 1 ? '' : 's'}`).join('; ')
    : '';

  useCanvasResize(canvasRef);

  // Center a freshly-loaded document (initial sample, file open, crash
  // recovery restore — flagged via requestCenterOnLoad from renderer.tsx)
  // once the canvas has actually been measured. Runs on both canvasSize
  // and pendingCenter changes so it doesn't matter which becomes true
  // first: the resize effect above measures the canvas independently of
  // when a document load happens to land.
  useEffect(() => {
    if (pendingCenter && canvasSize.width > 0) {
      centerViewOnLoad(molecule);
    }
  }, [pendingCenter, canvasSize, molecule, centerViewOnLoad]);

  // Recalculate layout when scheme or canvas size changes
  useEffect(() => {
    if (scheme) {
      recalculateLayout();
    }
  }, [scheme, canvasSize, recalculateLayout]);

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderer = new CanvasRenderer(ctx, canvas.width, canvas.height);
    const canvasState = { offset, zoom };

    renderer.clear(theme);

    // Check if we should render full scheme or single step
    if (scheme && scheme.viewMode === 'scheme' && schemeLayout) {
      // Draw full reaction scheme
      renderer.drawReactionScheme(scheme, schemeLayout, {
        theme,
        selectedStepIndex,
        hoveredStepIndex,
      });
    } else {
      // Draw single step (existing code)
      renderer.drawGrid(canvasState, theme);
      const renderMol = displayMolecule || molecule;
      renderer.drawMolecule(renderMol, canvasState, {
        theme,
        hoverAtomId,
        hoverBondId,
        selectedAtomIds,
        selectedBondIds,
        bondDragFrom,
        bondDragPos,
      });
      renderer.drawNotes(notes, canvasState, theme);
      renderer.drawProblems(renderMol, problemAtoms, canvasState, theme);
      renderer.drawGuides(guides, canvasState);

      // Draw step indicator if in scheme
      if (scheme && scheme.steps.length > 0) {
        ctx.fillStyle = theme === 'dark' ? '#90caf9' : '#1976d2';
        ctx.font = '12px sans-serif';
        ctx.fillText(
          `Step ${scheme.currentStepIndex + 1}/${scheme.steps.length} - Products`,
          10,
          20
        );
      }
    }

    // Draw mechanism arrows if panel is active
    if (activeSidebarPanel === 'mechanism' && mechanismArrows.length > 0) {
      renderer.drawMechanismArrows(molecule, mechanismArrows, canvasState, {
        theme,
        selectedArrowId,
        hoverArrowId,
      });
    }
  }, [guides, notes, problemAtoms, displayMolecule, molecule, theme, offset, zoom, hoverAtomId, hoverBondId, selectedAtomIds, selectedBondIds, bondDragPos, bondDragFrom, activeSidebarPanel, mechanismArrows, selectedArrowId, hoverArrowId, scheme, schemeLayout, selectedStepIndex, hoveredStepIndex, canvasSize]);

  // Handle zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    const { zoom, zoomAt } = useCanvasStore.getState();
    const rect = e.currentTarget.getBoundingClientRect();
    zoomAt(zoom * delta, e.clientX - rect.left, e.clientY - rect.top);
  };

  const getCursor = () => {
    if (activeTool === Tool.Select) return 'default';
    if (activeTool === Tool.Eraser) return 'not-allowed';
    return 'crosshair';
  };

  const { handleDragOver, handleDrop } = useTemplateDrop(canvasRef);

  return (
    <div
      data-testid="molecule-canvas-shell"
      style={{ flex: 1, minWidth: 0, minHeight: 0, position: 'relative', display: 'flex' }}
    >
      <canvas
        ref={canvasRef}
        data-testid="molecule-canvas"
        role="img"
        aria-label={canvasLabel}
        aria-describedby={schemeCanvasDescription ? 'reaction-scheme-canvas-description' : undefined}
        tabIndex={0}
        onFocus={interactionHandlers.onFocus}
        onKeyDown={interactionHandlers.onKeyDown}
        style={{
          flex: 1,
          // Canvas is a replaced element — its `width`/`height` attributes
          // become its intrinsic size. Keep the canvas shrinkable inside its
          // shell so the sidebar retains its configured width.
          minWidth: 0,
          minHeight: 0,
          width: '100%',
          height: '100%',
          cursor: getCursor(),
          touchAction: 'none',
          backgroundColor: theme === 'dark' ? '#1e1e1e' : '#ffffff',
        }}
        onWheel={handleWheel}
        onPointerDown={(event) => {
          if (!event.isPrimary) return;
          if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture(event.pointerId);
          interactionHandlers.onMouseDown(event);
        }}
        onPointerMove={(event) => {
          if (event.isPrimary) interactionHandlers.onMouseMove(event);
        }}
        onPointerUp={(event) => {
          if (event.isPrimary) interactionHandlers.onMouseUp(event);
        }}
        onPointerCancel={interactionHandlers.onPointerCancel}
        onPointerLeave={interactionHandlers.onPointerLeave}
        onDoubleClick={editPageObject}
        onContextMenu={handleContextMenu}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
      />
      {schemeCanvasDescription && (
        <div
          id="reaction-scheme-canvas-description"
          style={{ position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }}
        >
          {schemeCanvasDescription}
        </div>
      )}
      {interactionHandlers.lasso && (
        <svg aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
          <polygon points={interactionHandlers.lasso.join(' ')} fill="rgba(77, 141, 255, 0.12)" stroke="#4d8dff" strokeDasharray="4 3" />
        </svg>
      )}
      <RotateHandle />
      {interactionHandlers.selectionRect && (
        <div
          data-testid="selection-rectangle"
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: interactionHandlers.selectionRect.left,
            top: interactionHandlers.selectionRect.top,
            width: interactionHandlers.selectionRect.right - interactionHandlers.selectionRect.left,
            height: interactionHandlers.selectionRect.bottom - interactionHandlers.selectionRect.top,
            border: '1px solid #4d8dff',
            backgroundColor: 'rgba(77, 141, 255, 0.16)',
            pointerEvents: 'none',
          }}
        />
      )}
      <CanvasGuides theme={theme} language={language} isEmpty={atomCount === 0} />
    </div>
  );
}
