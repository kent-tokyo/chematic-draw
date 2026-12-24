import { RotateHandle } from './RotateHandle';
import { atomNotes, CipLabel } from '../../lib/atomNotes';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import React, { useRef, useEffect, useState, useMemo } from 'react';
import { useMoleculeStore } from '../../store/moleculeStore';
import { useCanvasStore } from '../../store/canvasStore';
import { useUIStore } from '../../store/uiStore';
import { useMechanismStore } from '../../store/mechanismStore';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useCanvasInteraction } from '../../hooks/useCanvasInteraction';
import { useContextMenu } from '../../hooks/useContextMenu';
import { CanvasRenderer } from './CanvasRenderer';
import { MoleculeDto, Tool } from '../../store/types';
import { mergeTemplateIntoMolecule } from '../../lib/templateMerge';
import { createExtensionHost } from '../../lib/documentCommands';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';

const documentCommandHost = createExtensionHost();
documentCommandHost.register(
  { id: 'core', version: '1.0.0', permissions: ['document:write'] },
  [{
    id: 'template.insert',
    description: 'Insert a validated molecule template',
    requiredPermission: 'document:write',
    execute: ({ molecule, payload }) => {
      const { template, offsetX, offsetY } = payload as { template: MoleculeDto; offsetX: number; offsetY: number };
      return mergeTemplateIntoMolecule(molecule, template, offsetX, offsetY);
    },
  }]
);
import { useReactionSchemeStore } from '../../store/reactionSchemeStore';

export function MoleculeCanvas({ onOpenSidebar }: { onOpenSidebar?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showQuickStart, setShowQuickStart] = useState(true);
  // Lives in canvasStore, not local state — centerViewOnLoad (triggered
  // from renderer.tsx's fresh-document load sites) needs to read it
  // regardless of which component last measured the canvas.
  const canvasSize = useCanvasStore((s) => s.canvasSize);
  const setCanvasSize = useCanvasStore((s) => s.setCanvasSize);
  const pendingCenter = useCanvasStore((s) => s.pendingCenter);
  const centerViewOnLoad = useCanvasStore((s) => s.centerViewOnLoad);

  // Hooks
  useKeyboard(onOpenSidebar);
  const interactionHandlers = useCanvasInteraction(onOpenSidebar);
  const { handleContextMenu } = useContextMenu(onOpenSidebar);

  // Get state directly to avoid selector infinite loops
  const molecule = useMoleculeStore((s) => s.molecule);
  // These are render inputs, so subscribe to them rather than reading a
  // one-off snapshot. Without a selector subscription, hit-test updates
  // changed the store but never re-painted the hover affordance.
  const hoverAtomId = useCanvasStore((s) => s.hoverAtomId);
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

  // Accessible name for the canvas (role="img" below) — this <canvas> has no
  // DOM representation of atoms/bonds at all, so without this a screen
  // reader perceives nothing here. Atom/bond counts are free (already in
  // state); formula/MW need a WASM call, too expensive to run on every
  // drag-move frame (updateAtom fires continuously while dragging an atom),
  // so that part is debounced the same way the settings autosave above is.
  const atomCount = displayMolecule.atoms.length;
  const bondCount = displayMolecule.bonds.length;
  const [formulaSummary, setFormulaSummary] = useState('');
  const visibleFormulaSummary = atomCount === 0 ? '' : formulaSummary;
  useEffect(() => {
    if (atomCount === 0) {
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void runAnalysisInWorker('properties', displayMolecule, controller.signal)
        .then((props) => {
          const properties = props as { formula: string; molecular_weight: number };
          setFormulaSummary(`${properties.formula}, molecular weight ${properties.molecular_weight.toFixed(2)}, `);
        })
        .catch(() => {
          // Mid-edit states (e.g. a dangling bond being drawn) aren't always
          // valid molecules — leave the cheap atom/bond-count summary as-is.
          setFormulaSummary('');
        });
    }, 500);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [displayMolecule, atomCount]);

  const atomNumbers = useUIStore((s) => s.atomNumbers);
  const stereoLabels = useUIStore((s) => s.stereoLabels);
  const [cip, setCip] = useState<{ key: string; labels: CipLabel[] }>({ key: '', labels: [] });
  // Stereo labels follow the geometry, so they are asked for again after a move.
  useEffect(() => {
    if (!stereoLabels || displayMolecule.atoms.length === 0) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      void runAnalysisInWorker('cip', displayMolecule, controller.signal)
        .then((labels) => setCip({ key: moleculeStructureKey(displayMolecule), labels: labels as CipLabel[] }))
        .catch(() => setCip({ key: '', labels: [] }));
    }, 300);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [displayMolecule, stereoLabels]);
  const notes = useMemo(
    () => atomNotes(displayMolecule, atomNumbers, stereoLabels && cip.key === moleculeStructureKey(displayMolecule) ? cip.labels : []),
    [displayMolecule, atomNumbers, stereoLabels, cip],
  );

  const canvasLabel =
    scheme?.viewMode === 'scheme' && scheme.steps.length > 0
      ? `Reaction scheme canvas: ${scheme.steps.length} step${scheme.steps.length === 1 ? '' : 's'}`
      : atomCount === 0
      ? 'Molecular structure canvas, empty'
      : `Molecular structure: ${visibleFormulaSummary}${atomCount} atom${atomCount === 1 ? '' : 's'}, ${bondCount} bond${bondCount === 1 ? '' : 's'}`;
  const schemeCanvasDescription = scheme?.viewMode === 'scheme' && scheme.steps.length > 0
    ? scheme.steps.map((step, index) => `Step ${index + 1}: ${step.reactants.length} reactant${step.reactants.length === 1 ? '' : 's'}, ${step.products.length} product${step.products.length === 1 ? '' : 's'}`).join('; ')
    : '';

  // Handle canvas resize. A ResizeObserver on the canvas's own parent (not
  // window's 'resize' event) catches every layout-driven size change, not
  // just whole-window resizes — the sidebar opening/closing changes the
  // canvas's flex-allocated width without the window itself resizing, which
  // a window-level listener would silently miss, leaving the canvas at its
  // old (now wrong) pixel size and its content visually stretched.
  useEffect(() => {
    const handleResize = () => {
      if (canvasRef.current) {
        const rect = canvasRef.current.parentElement?.getBoundingClientRect();
        if (rect) {
          // Width/height assignment clears the bitmap even when the value is
          // effectively unchanged. ResizeObserver may report the same
          // fractional layout repeatedly, so normalize to canvas pixels and
          // skip no-op notifications to avoid needless store updates and
          // blank/repaint cycles.
          const width = Math.max(1, Math.round(rect.width));
          const height = Math.max(1, Math.round(rect.height));
          const storedSize = useCanvasStore.getState().canvasSize;
          const bitmapMatches = canvasRef.current.width === width && canvasRef.current.height === height;
          const storeMatches = storedSize.width === width && storedSize.height === height;
          if (bitmapMatches && storeMatches) return;
          if (!bitmapMatches) {
            canvasRef.current.width = width;
            canvasRef.current.height = height;
          }
          if (!storeMatches) setCanvasSize({ width, height });
        }
      }
    };

    handleResize();
    const parent = canvasRef.current?.parentElement;
    if (!parent) return;
    const observer = new ResizeObserver(handleResize);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [setCanvasSize]);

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
  }, [notes, displayMolecule, molecule, theme, offset, zoom, hoverAtomId, hoverBondId, selectedAtomIds, selectedBondIds, bondDragPos, bondDragFrom, activeSidebarPanel, mechanismArrows, selectedArrowId, hoverArrowId, scheme, schemeLayout, selectedStepIndex, hoveredStepIndex, canvasSize]);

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

  const setMolecule = useMoleculeStore((s) => s.setMolecule);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);
  const setStatus = useUIStore((s) => s.setStatus);

  const handleDragOver = (e: React.DragEvent<HTMLCanvasElement>) => {
    if (e.dataTransfer.types.includes('application/x-template-smiles')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLCanvasElement>) => {
    // Don't allow template drops in full scheme view
    if (scheme?.viewMode === 'scheme') {
      e.preventDefault();
      return;
    }

    e.preventDefault();
    const smiles = e.dataTransfer.getData('application/x-template-smiles');
    const name = e.dataTransfer.getData('application/x-template-name');

    if (!smiles || !canvasRef.current) return;

    try {
      // Get drop coordinates
      const { screenToWorld } = useCanvasStore.getState();
      const rect = canvasRef.current.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;
      const worldPos = screenToWorld(screenX, screenY);

      // Parse template
      const templateMol = await runAnalysisInWorker('parse', undefined, undefined, undefined, smiles) as MoleculeDto;

      // Calculate centroid
      const centroid = {
        x: templateMol.atoms.reduce((sum, a) => sum + a.x, 0) / (templateMol.atoms.length || 1),
        y: templateMol.atoms.reduce((sum, a) => sum + a.y, 0) / (templateMol.atoms.length || 1),
      };

      // Merge into molecule
      const offset = {
        x: worldPos.x - centroid.x,
        y: worldPos.y - centroid.y,
      };

      pushUndo();
      const merged = documentCommandHost.execute('core', 'template.insert', useMoleculeStore.getState().molecule, {
        template: templateMol,
        offsetX: offset.x,
        offsetY: offset.y,
      });
      setMolecule(merged);
      setStatus(`Inserted ${name}`);
    } catch (err) {
      setStatus(`Failed to insert template: ${(err as Error).message}`);
    }
  };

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
      {showQuickStart && atomCount > 0 && (
        <div
          data-testid="quick-start-guide"
          role="note"
          style={{ position: 'absolute', top: '16px', left: '16px', maxWidth: '260px', padding: '12px 14px', backgroundColor: theme === 'dark' ? '#2f3a47' : '#ffffff', color: theme === 'dark' ? '#d8deea' : '#1d2430', border: `1px solid ${theme === 'dark' ? '#52657a' : '#c9d3e0'}`, borderRadius: '6px', boxShadow: '0 4px 16px rgba(0,0,0,0.2)', fontSize: '11px', pointerEvents: 'none' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
            <strong>Start here</strong>
            <button onClick={() => setShowQuickStart(false)} aria-label="Dismiss quick start guide" title="Dismiss" style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '16px', lineHeight: 1, pointerEvents: 'auto' }}>×</button>
          </div>
          <div>{language === 'ja' ? '原子ツールを選び、キャンバスをクリックして描画します。' : 'Choose an atom tool, then click the canvas to draw.'}</div>
          <div style={{ marginTop: '4px', opacity: 0.8 }}>{language === 'ja' ? <>テンプレートから構造を選ぶか、<strong>?</strong>でショートカットを確認できます。</> : <>Use Templates for ready-made structures, or press <strong>?</strong> for shortcuts.</>}</div>
        </div>
      )}
      {atomCount === 0 && (
        <div
          data-testid="empty-canvas-guide"
          role="note"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'column',
            gap: '8px',
            color: theme === 'dark' ? '#d8deea' : '#1d2430',
            opacity: 0.72,
            pointerEvents: 'none',
            textAlign: 'center',
            padding: '24px',
          }}
        >
          <strong>{language === 'ja' ? '分子を作成' : 'Start a molecule'}</strong>
          <span>{language === 'ja' ? '原子ツールを選ぶか、C・N・O・S・Pキーを押します。' : 'Choose an atom tool, or press C, N, O, S, or P.'}</span>
          <span>{language === 'ja' ? 'Selectで原子を移動し、1〜4で結合を描画します。' : 'Choose Select to move atoms and use 1–4 to draw bonds.'}</span>
        </div>
      )}
    </div>
  );
}
