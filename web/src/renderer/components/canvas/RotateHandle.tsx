import { mapSelected, selectedPoints } from '../../lib/pageObjects';
import type { MoleculeDto } from '../../store/types';
import React, { useRef } from 'react';
import { useCanvasStore } from '../../store/canvasStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { useUIStore } from '../../store/uiStore';

type Drag = { centre: { x: number; y: number }; start: number; origin: MoleculeDto; moved: boolean };

/** Grip above a selection: dragging it turns the selection about their middle. */
export function RotateHandle() {
  const molecule = useMoleculeStore((s) => s.molecule);
  const zoom = useCanvasStore((s) => s.zoom);
  const offset = useCanvasStore((s) => s.offset);
  const japanese = useUIStore((s) => s.language) === 'ja';
  const drag = useRef<Drag | null>(null);
  const selected = selectedPoints(molecule);
  if (selected.length < 2) return null;

  const xs = selected.map((atom) => atom.x);
  const ys = selected.map((atom) => atom.y);
  const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const angleAt = (event: React.PointerEvent, about: Drag['centre']) => {
    const box = (event.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    return Math.atan2(event.clientY - box.top - (about.y * zoom + offset.y), event.clientX - box.left - (about.x * zoom + offset.x));
  };

  const turn = (event: React.PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    let angle = angleAt(event, current.centre) - current.start;
    // Shift snaps to steps of 15 degrees.
    if (event.shiftKey) angle = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
    if (!current.moved) {
      if (angle === 0) return;
      useMoleculeStore.getState().pushUndo();
      current.moved = true;
    }
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    useMoleculeStore.getState().setMolecule(mapSelected(current.origin, (point) => {
      const dx = point.x - current.centre.x;
      const dy = point.y - current.centre.y;
      return { x: current.centre.x + dx * c - dy * s, y: current.centre.y + dx * s + dy * c };
    }));
  };

  const label = japanese ? '選択範囲を回転（Shiftで15°刻み）' : 'Rotate selection (Shift: 15° steps)';
  return (
    <button
      type="button"
      data-testid="rotate-handle"
      aria-label={label}
      title={label}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        drag.current = { centre, start: angleAt(event, centre), origin: molecule, moved: false };
      }}
      onPointerMove={turn}
      onPointerUp={() => { drag.current = null; }}
      onPointerCancel={() => { drag.current = null; }}
      style={{
        position: 'absolute',
        left: centre.x * zoom + offset.x - 11,
        top: Math.min(...ys) * zoom + offset.y - 44,
        width: 22, height: 22, borderRadius: 11, padding: 0, lineHeight: '20px',
        border: '1px solid #4d8dff', background: '#ffffff', color: '#1d2430', cursor: 'grab', touchAction: 'none',
      }}
    >
      ↻
    </button>
  );
}
