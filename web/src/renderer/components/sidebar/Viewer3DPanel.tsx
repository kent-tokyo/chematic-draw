import React, { useRef, useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import type { Coords3dDto } from '../../wasm/wasmBridge';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { formatCoordsAsXyz } from '../../lib/xyzExport';
import { downloadFile } from '../../lib/download';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { atomAt, measure } from '../../lib/view3d';

const COORDS_TIMEOUT_MS = 60_000;
// Force-field optimisation grows steeply with size; give up and keep the first shape.
const OPTIMIZE_TIMEOUT_MS = 30_000;
// Past this size an edit is not followed by itself: building the shape takes too long.
const AUTO_UPDATE_ATOMS = 100;
const SELECTION_COLOR = '#ffb020';

interface Viewer3dState {
  angleX: number;
  angleY: number;
  zoom: number;
}

export function Viewer3DPanel() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const molecule = useMoleculeStore((s) => s.molecule);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [viewerState, setViewerState] = useState<Viewer3dState>({
    angleX: 0.3,
    angleY: 0.5,
    zoom: 1.0,
  });
  const [coords3d, setCoords3d] = useState<Coords3dDto | null>(null);
  const [coords3dMoleculeKey, setCoords3dMoleculeKey] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // Pointer coordinates are event bookkeeping, not rendered state. Keeping
  // them in a ref avoids an extra React render for every mousemove; the
  // rotation state below remains the only render-driving update.
  const lastMouseRef = useRef({ x: 0, y: 0 });
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUnoptimized, setIsUnoptimized] = useState(false);
  const generationRef = useRef<AbortController | null>(null);
  // Once a shape has been asked for, edits to the structure rebuild it.
  const followRef = useRef(false);
  const drawnRef = useRef<{ id: number; x: number; y: number; radius: number }[]>([]);
  const pressRef = useRef({ x: 0, y: 0 });

  const moleculeKey = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  // Keep generated coordinates tied to the molecule that produced them. This
  // derives the visible result during render instead of clearing state from
  // an effect after a molecule edit, avoiding a one-render stale 3D preview.
  const displayCoords3d = coords3dMoleculeKey === moleculeKey ? coords3d : null;

  // A structure that changed, or a closed panel, no longer needs the running job.
  useEffect(() => () => generationRef.current?.abort(), [moleculeKey]);

  const bgColor = theme === 'dark' ? '#1a1f2a' : '#ffffff';
  const labelColor = theme === 'dark' ? '#a0a8b8' : '#555555';
  const accentColor = '#4d8dff';
  const isJapanese = language === 'ja';

  // Generate 3D coordinates off the main thread: a large molecule takes seconds.
  const handleGenerate3d = async () => {
    if (molecule.atoms.length === 0) return;
    generationRef.current?.abort();
    const run = new AbortController();
    generationRef.current = run;
    const current = () => generationRef.current === run && !run.signal.aborted;
    const inWorker = (operation: 'coords-3d' | 'minimize-3d', timeoutMs: number, coords?: Coords3dDto) =>
      runAnalysisInWorker(operation, molecule, run.signal, undefined, undefined, { coords, timeoutMs }) as Promise<Coords3dDto>;
    setIsGenerating(true);
    setGenerationError(null);
    setIsUnoptimized(false);
    let shown = false;
    try {
      const raw3d = await inWorker('coords-3d', COORDS_TIMEOUT_MS);
      if (!current()) return;
      // Show the first shape while it is being optimised.
      setCoords3d(raw3d);
      setCoords3dMoleculeKey(moleculeKey);
      setIsUnoptimized(true);
      shown = true;
      const optimized = await inWorker('minimize-3d', OPTIMIZE_TIMEOUT_MS, raw3d);
      if (!current()) return;
      setCoords3d(optimized);
      setIsUnoptimized(false);
    } catch (err) {
      // Stopping or a failed optimisation keeps the shape already on screen.
      if (!current() || shown) return;
      // Clear any stale result rather than leaving a previous (possibly
      // different molecule's) 3D structure displayed as if it were current.
      setCoords3d(null);
      setCoords3dMoleculeKey(null);
      setGenerationError(err instanceof Error ? err.message : String(err));
    } finally {
      if (generationRef.current === run) setIsGenerating(false);
    }
  };

  const generateRef = useRef(handleGenerate3d);
  useEffect(() => { generateRef.current = handleGenerate3d; });
  useEffect(() => {
    if (!followRef.current || molecule.atoms.length > AUTO_UPDATE_ATOMS) return undefined;
    const timer = window.setTimeout(() => void generateRef.current(), 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a structure change rebuilds
  }, [moleculeKey]);

  // 3D atom i is atom i of the drawing.
  const atomPoints = new Map((displayCoords3d?.atoms ?? []).map((atom, index) => [molecule.atoms[index]?.id, atom]));
  const selectedIds = molecule.atoms.filter((atom) => atom.selected).map((atom) => atom.id);
  const measured = measure(selectedIds, molecule.bonds, atomPoints);

  const handleStop = () => {
    followRef.current = false;
    generationRef.current?.abort();
    setIsGenerating(false);
  };

  // Mouse interaction
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsDragging(true);
    lastMouseRef.current = { x: e.clientX, y: e.clientY };
    pressRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDragging) return;
    const deltaX = e.clientX - lastMouseRef.current.x;
    const deltaY = e.clientY - lastMouseRef.current.y;
    lastMouseRef.current = { x: e.clientX, y: e.clientY };

    setViewerState((prev) => ({
      ...prev,
      angleY: prev.angleY + deltaX * 0.01,
      angleX: prev.angleX + deltaY * 0.01,
    }));
  };

  const handleCanvasMouseUp = () => {
    setIsDragging(false);
  };

  // A click that did not turn the model selects the atom, here and in the drawing.
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (Math.hypot(e.clientX - pressRef.current.x, e.clientY - pressRef.current.y) > 4) return;
    const box = e.currentTarget.getBoundingClientRect();
    const id = atomAt(drawnRef.current,
      (e.clientX - box.left) * (e.currentTarget.width / box.width),
      (e.clientY - box.top) * (e.currentTarget.height / box.height));
    const store = useMoleculeStore.getState();
    if (id === null) store.deselectAll();
    else store.selectAtom(id, e.shiftKey || e.ctrlKey || e.metaKey);
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const scroll = e.deltaY > 0 ? 1 : -1;
    setViewerState((prev) => ({
      ...prev,
      zoom: Math.max(0.1, Math.min(8.0, prev.zoom * (1.0 + scroll * 0.1))),
    }));
  };

  // Render 3D scene using Canvas 2D API
  useEffect(() => {
    if (!canvasRef.current || !displayCoords3d) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Clear canvas
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);

    const { angleX, angleY, zoom } = viewerState;
    const sinX = Math.sin(angleX);
    const cosX = Math.cos(angleX);
    const sinY = Math.sin(angleY);
    const cosY = Math.cos(angleY);
    const center = { x: width / 2, y: height / 2 };

    // Centre on the centroid and fit the model's bounding sphere into the
    // viewport. A fixed 60 px/Å scale around the coordinate origin pushed
    // anything larger than ~6 Å (e.g. cholesterol, ~17 Å long) off-canvas.
    const atoms = displayCoords3d.atoms;
    const n = Math.max(1, atoms.length);
    const cx = atoms.reduce((sum, a) => sum + a.x, 0) / n;
    const cy = atoms.reduce((sum, a) => sum + a.y, 0) / n;
    const cz = atoms.reduce((sum, a) => sum + a.z, 0) / n;
    const extent = atoms.reduce((max, a) => Math.max(max, Math.hypot(a.x - cx, a.y - cy, a.z - cz)), 0) + 1.0;
    const scale = zoom * (Math.min(width, height) * 0.48) / Math.max(extent, 1.5);

    // Project atoms to 2D
    interface Proj {
      id: number | undefined;
      selected: boolean;
      screen: { x: number; y: number };
      z: number;
      element: string;
      radius: number;
      pos: [number, number, number];
    }

    const projs: Proj[] = atoms.map((atom, index) => {
      const [x, y, z] = rotate(atom.x - cx, atom.y - cy, atom.z - cz, sinX, cosX, sinY, cosY);
      // Ball-and-stick: balls at ~25% of the van der Waals radius.
      const radius = vdwRadius(atom.element) * 0.25 * scale;
      return {
        id: molecule.atoms[index]?.id,
        selected: molecule.atoms[index]?.selected === true,
        screen: {
          x: center.x + x * scale,
          y: center.y - y * scale,
        },
        z,
        element: atom.element,
        radius: Math.max(2, Math.min(40, radius)),
        pos: [atom.x, atom.y, atom.z],
      };
    });

    // Draw bonds between atoms within covalent distance (in Å, not screen
    // px, so the bond set does not change with zoom).
    ctx.strokeStyle = '#999999';
    ctx.lineWidth = Math.max(1.5, 0.12 * scale);
    ctx.lineCap = 'round';
    for (let i = 0; i < projs.length; i++) {
      for (let j = i + 1; j < projs.length; j++) {
        const [xi, yi, zi] = projs[i].pos;
        const [xj, yj, zj] = projs[j].pos;
        const dist = Math.hypot(xi - xj, yi - yj, zi - zj);
        const limit = (covalentRadius(projs[i].element) + covalentRadius(projs[j].element)) * 1.25;
        if (dist > 0.4 && dist <= limit) {
          ctx.beginPath();
          ctx.moveTo(projs[i].screen.x, projs[i].screen.y);
          ctx.lineTo(projs[j].screen.x, projs[j].screen.y);
          const [a, b] = [projs[i].id, projs[j].id];
          ctx.strokeStyle = molecule.bonds.some((bond) => bond.selected && ((bond.from === a && bond.to === b) || (bond.from === b && bond.to === a))) ? SELECTION_COLOR : '#999999';
          ctx.stroke();
        }
      }
    }

    // Sort by Z (back to front)
    projs.sort((a, b) => a.z - b.z);

    // Draw atoms
    for (const proj of projs) {
      const color = elementColor(proj.element, (proj.z / extent + 1.0) / 2.0);

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.arc(proj.screen.x + 2, proj.screen.y + 2, proj.radius, 0, Math.PI * 2);
      ctx.fill();

      // Atom
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(proj.screen.x, proj.screen.y, proj.radius, 0, Math.PI * 2);
      ctx.fill();

      if (proj.selected) {
        ctx.strokeStyle = SELECTION_COLOR;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(proj.screen.x, proj.screen.y, proj.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Label
      if (proj.element !== 'C' && proj.element !== 'H' && proj.radius > 8) {
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(proj.radius * 0.7)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(proj.element, proj.screen.x, proj.screen.y);
      }
    }

    drawnRef.current = projs.flatMap((proj) => proj.id === undefined ? [] : [{ id: proj.id, x: proj.screen.x, y: proj.screen.y, radius: proj.radius }]);

    // Instructions
    ctx.fillStyle = labelColor;
    ctx.font = '26px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(isJapanese ? 'ドラッグで回転｜スクロールでズーム' : 'Drag to rotate  |  Scroll to zoom', 16, 16);
  }, [displayCoords3d, viewerState, bgColor, labelColor, isJapanese, molecule]);

  // Download XYZ
  const handleExportXyz = () => {
    if (!displayCoords3d) return;
    const xyz = formatCoordsAsXyz(displayCoords3d);
    downloadFile('molecule_3d.xyz', xyz, 'text/plain');
  };

  return (
    <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Canvas */}
      <div
        style={{
          border: `1px solid #3a4a57`,
          borderRadius: '4px',
          overflow: 'hidden',
          backgroundColor: bgColor,
          aspectRatio: '4 / 3',
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="viewer-3d-canvas"
          role="img"
          aria-label={isJapanese ? '3D分子ビューア。ドラッグで回転、スクロールでズーム' : '3D molecule viewer. Drag to rotate, scroll to zoom'}
          width={800}
          height={600}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
          onMouseUp={handleCanvasMouseUp}
          onMouseLeave={handleCanvasMouseUp}
          onClick={handleCanvasClick}
          onWheel={handleCanvasWheel}
          style={{ display: 'block', width: '100%', height: '100%', cursor: isDragging ? 'grabbing' : 'grab' }}
        />
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          onClick={() => { followRef.current = true; void handleGenerate3d(); }}
          disabled={isGenerating || molecule.atoms.length === 0}
          style={{
            flex: 1,
            padding: '8px',
            backgroundColor: accentColor,
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px',
            fontWeight: 'bold',
            opacity: isGenerating || molecule.atoms.length === 0 ? 0.5 : 1,
          }}
        >
          {isGenerating ? (isJapanese ? '生成中…' : 'Generating...') : '3D 生成'}
        </button>
        <button
          onClick={handleExportXyz}
          disabled={!displayCoords3d}
          style={{
            flex: 1,
            padding: '8px',
            backgroundColor: accentColor,
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px',
            fontWeight: 'bold',
            opacity: !displayCoords3d ? 0.5 : 1,
          }}
        >
          {isJapanese ? 'XYZを出力' : 'XYZ エクスポート'}
        </button>
      </div>

      {measured && (
        <div role="status" data-testid="viewer-3d-measure" style={{ fontSize: '12px', fontWeight: 'bold' }}>
          {measured.kind === 'distance'
            ? `${isJapanese ? '距離' : 'Distance'} ${measured.value.toFixed(3)} Å`
            : `${measured.kind === 'angle' ? (isJapanese ? '角度' : 'Angle') : (isJapanese ? '二面角' : 'Dihedral')} ${measured.value.toFixed(1)}°`}
        </div>
      )}

      {isGenerating && (
        <button type="button" onClick={handleStop}>{isJapanese ? '中止' : 'Stop'}</button>
      )}
      {isUnoptimized && displayCoords3d && (
        <div role="status">
          {isGenerating
            ? (isJapanese ? '形を最適化しています…（大きな分子は時間がかかります）' : 'Optimising the shape… (large molecules take a while)')
            : (isJapanese ? '最適化していない形を表示しています' : 'Showing the shape before optimisation')}
        </div>
      )}

      {generationError && (
        <div style={{ fontSize: '10px', color: '#f26d6d', padding: '8px', backgroundColor: theme === 'dark' ? '#3a2a2a' : '#fdecea', borderRadius: '4px' }}>
          3D 座標を生成できませんでした: {generationError}
        </div>
      )}

      {/* Info */}
      <div style={{ fontSize: '9px', color: labelColor, lineHeight: '1.4' }}>
        <div>{isJapanese ? '分子から3D座標を生成し、MMFF94力場で最適化します。' : 'Generate 3D coordinates from the molecule and optimize them with the MMFF94 force field.'}</div>
        <div>{isJapanese ? '原子をクリックすると図でも選ばれます（Shiftで追加、2〜4原子で距離と角度）。' : 'Click an atom to select it in the drawing too (Shift adds; 2 to 4 atoms measure distance and angles).'}</div>
      </div>
    </div>
  );
}

function rotate(x: number, y: number, z: number, sinX: number, cosX: number, sinY: number, cosY: number): [number, number, number] {
  const x1 = x * cosY + z * sinY;
  const z1 = -x * sinY + z * cosY;
  const y2 = y * cosX - z1 * sinX;
  const z2 = y * sinX + z1 * cosX;
  return [x1, y2, z2];
}

function covalentRadius(elem: string): number {
  const radii: { [key: string]: number } = {
    H: 0.31, C: 0.76, N: 0.71, O: 0.66, F: 0.57, P: 1.07, S: 1.05,
    Cl: 1.02, Br: 1.2, I: 1.39, B: 0.84, Si: 1.11,
  };
  return radii[elem] || 1.2;
}

function vdwRadius(elem: string): number {
  const vdwRadii: { [key: string]: number } = {
    H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47, P: 1.8, S: 1.8,
    Cl: 1.75, Br: 1.85, I: 1.98, B: 1.92, Si: 2.1,
  };
  return vdwRadii[elem] || 1.5;
}

function elementColor(elem: string, depth: number): string {
  const brightnessFactor = Math.max(0.3, Math.min(1.0, depth * 0.6 + 0.4));
  const colors: { [key: string]: [number, number, number] } = {
    C: [128, 128, 128], N: [70, 130, 180], O: [255, 0, 0], F: [144, 224, 254],
    P: [255, 165, 0], S: [255, 200, 124], Cl: [144, 224, 80], Br: [165, 42, 42],
    I: [148, 0, 211], H: [240, 240, 240], B: [255, 200, 124],
  };
  const rgb = colors[elem] || [200, 200, 200];
  const adjusted = rgb.map((c) => Math.round(c * brightnessFactor)) as [number, number, number];
  return `rgb(${adjusted.join(',')})`;
}
