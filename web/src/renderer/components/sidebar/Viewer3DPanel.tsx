import React, { useRef, useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { readStructure3d, structureFrom3d } from '../../wasm/wasmBridge';
import { formatCoordsAsXyz } from '../../lib/xyzExport';
import { downloadFile } from '../../lib/download';
import { useCoords3d } from '../../hooks/useCoords3d';
import { useConformers } from '../../hooks/useConformers';
import { covalentRadius, drawStructure, Viewer3dState } from '../../lib/viewer3dDraw';
import { atomAt, cellEdges, connectedTo, inferBonds, measure, type Structure3d } from '../../lib/view3d';

const MAX_FILE_BYTES = 20 * 1024 * 1024;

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
  const [isDragging, setIsDragging] = useState(false);
  // Pointer coordinates are event bookkeeping, not rendered state. Keeping
  // them in a ref avoids an extra React render for every mousemove; the
  // rotation state below remains the only render-driving update.
  const lastMouseRef = useRef({ x: 0, y: 0 });
  // A structure from a file is shown beside the drawing, not turned into one.
  const [opened, setOpened] = useState<(Structure3d & {
    name: string;
    picked: number[];
    /** Drawing atom id to file atom, once a drawing was made from the file. */
    drawn?: Map<number, number>;
  }) | null>(null);
  const drawnRef = useRef<{ id: number; x: number; y: number; radius: number }[]>([]);
  const pressRef = useRef({ x: 0, y: 0 });

  const conformers = useConformers(molecule);
  const { displayCoords3d, generationError, setGenerationError, isGenerating, isUnoptimized, handleGenerate3d, handleStop } =
    useCoords3d(molecule, () => { setOpened(null); conformers.clear(); });
  const conformer = conformers.list[conformers.index];

  const bgColor = theme === 'dark' ? '#1a1f2a' : '#ffffff';
  const labelColor = theme === 'dark' ? '#a0a8b8' : '#555555';
  const accentColor = '#4d8dff';
  const isJapanese = language === 'ja';

  // Atom i of a generated shape is atom i of the drawing; a file's atoms stand alone.
  const shown = useMemo(() => opened?.atoms
    ?? (conformer?.atoms ?? displayCoords3d?.atoms)?.map((atom) => ({ ...atom, radius: covalentRadius(atom.element) })) ?? null,
  [opened?.atoms, conformer, displayCoords3d]);
  const bonds = useMemo(() => (shown ? inferBonds(shown) : []), [shown]);
  const idOf = (index: number): number | undefined => (opened ? index : molecule.atoms[index]?.id);
  const atomPoints = new Map((shown ?? []).map((atom, index) => [idOf(index), atom]));
  // Once a drawing was made from the file, its selection is the file's too.
  const inDrawing = new Set(opened?.drawn?.values());
  const picked = !opened ? [] : [
    ...opened.picked.filter((index) => !inDrawing.has(index)),
    ...molecule.atoms.flatMap((atom) => {
      const index = opened.drawn?.get(atom.id);
      return atom.selected && index !== undefined && opened.atoms[index].element === atom.element ? [index] : [];
    }),
  ];
  const selectedIds = opened ? picked : molecule.atoms.filter((atom) => atom.selected).map((atom) => atom.id);
  const measured = measure(selectedIds, opened ? bonds.map(([from, to], id) => ({ id, from, to, order: 1, stereo: 0 })) : molecule.bonds, atomPoints);

  const handleOpenFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    handleStop();
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error(isJapanese ? 'ファイルが大きすぎます（20 MBまで）' : 'The file is too large (20 MB at most)');
      const structure = readStructure3d(await file.text());
      setOpened({ ...structure, name: file.name, picked: [] });
      setGenerationError(null);
    } catch (err) {
      setGenerationError(err instanceof Error ? err.message : String(err));
    }
  };

  // Draws the whole file, or the connected part that holds the picked atom.
  const handleDraw2d = () => {
    if (!opened) return;
    try {
      const indices = picked.length > 0
        ? connectedTo(picked[0], bonds)
        : opened.atoms.map((_, index) => index);
      const { molecule: drawing, sources } = structureFrom3d(indices.map((index) => opened.atoms[index]));
      setOpened({ ...opened, picked: [], drawn: new Map(drawing.atoms.map((atom, i) => [atom.id, indices[sources[i]]])) });
      useMoleculeStore.getState().edit(() => drawing);
      setGenerationError(null);
      useUIStore.getState().setStatus(opened.atoms.some((atom) => atom.element === 'H')
        ? (isJapanese ? '3D構造から図を作りました（電荷は確認してください）' : 'Drawn from the 3D structure (check the charges)')
        : (isJapanese ? '水素のないファイルです。結合の次数は距離からの推定なので確認してください' : 'The file has no hydrogens: bond orders are guessed from distances, so check them'));
    } catch (err) {
      setGenerationError(err instanceof Error ? err.message : String(err));
    }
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
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (opened) {
      const next = id === null ? [] : !add ? [id] : picked.includes(id) ? picked.filter((other) => other !== id) : [...picked, id];
      setOpened({ ...opened, picked: next });
      if (opened.drawn) {
        const store = useMoleculeStore.getState();
        const atomId = [...opened.drawn].find(([, index]) => index === id)?.[0];
        if (id === null) store.deselectAll();
        else if (atomId !== undefined) store.selectAtom(atomId, add);
      }
      return;
    }
    const store = useMoleculeStore.getState();
    if (id === null) store.deselectAll();
    else store.selectAtom(id, add);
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
    if (!shown) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    drawnRef.current = drawStructure(ctx, canvas, {
      atoms: shown.map((atom, index) => ({
        ...atom,
        id: idOf(index),
        selected: opened ? picked.includes(index) : molecule.atoms[index]?.selected === true,
      })),
      bonds,
      bondSelected: (a, b) => !opened && molecule.bonds.some((bond) => bond.selected && ((bond.from === a && bond.to === b) || (bond.from === b && bond.to === a))),
      edges: opened?.cell ? cellEdges(opened.cell) : [],
    }, viewerState, {
      background: bgColor,
      label: labelColor,
      hint: isJapanese ? 'ドラッグで回転｜スクロールでズーム' : 'Drag to rotate  |  Scroll to zoom',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- idOf reads only opened and molecule
  }, [shown, bonds, opened, viewerState, bgColor, labelColor, isJapanese, molecule]);

  // Download XYZ
  const handleExportXyz = () => {
    if (!shown) return;
    const xyz = formatCoordsAsXyz({ atoms: shown.map((atom, id) => ({ ...atom, id })) });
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
          onClick={() => void handleGenerate3d()}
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
          {isGenerating ? (isJapanese ? '生成中…' : 'Generating...') : (isJapanese ? '3D 生成' : 'Generate 3D')}
        </button>
        <button
          onClick={handleExportXyz}
          disabled={!shown}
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
            opacity: !shown ? 0.5 : 1,
          }}
        >
          {isJapanese ? 'XYZを出力' : 'Export XYZ'}
        </button>
      </div>

      <button type="button" data-testid="viewer-3d-conformers" disabled={conformers.busy || molecule.atoms.length === 0} onClick={() => { setOpened(null); void conformers.search(); }}>
        {conformers.busy ? (isJapanese ? '配座を探しています…' : 'Searching conformers…') : (isJapanese ? '配座を探す' : 'Find conformers')}
      </button>
      {conformer && !opened && (
        <div data-testid="viewer-3d-conformer" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
          <button type="button" aria-label={isJapanese ? '前の配座' : 'Previous conformer'} disabled={conformers.index === 0} onClick={() => conformers.select(conformers.index - 1)}>‹</button>
          <span role="status" style={{ flex: 1, textAlign: 'center' }}>{`${conformers.index + 1} / ${conformers.list.length}: +${conformer.energy.toFixed(1)} kcal/mol`}</span>
          <button type="button" aria-label={isJapanese ? '次の配座' : 'Next conformer'} disabled={conformers.index >= conformers.list.length - 1} onClick={() => conformers.select(conformers.index + 1)}>›</button>
        </div>
      )}
      {conformers.error && <div role="alert" style={{ fontSize: '10px', color: '#f26d6d' }}>{conformers.error}</div>}

      <label style={{ fontSize: '11px' }}>
        {isJapanese ? '3D構造ファイルを開く（PDB・mmCIF・CIF・XYZ）' : 'Open a 3D structure (PDB, mmCIF, CIF, XYZ)'}
        <input type="file" data-testid="viewer-3d-file" accept=".pdb,.ent,.cif,.mmcif,.xyz" onChange={(event) => void handleOpenFile(event)} style={{ display: 'block', marginTop: '4px', width: '100%' }} />
      </label>
      {opened && (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '12px' }}>
          <span data-testid="viewer-3d-opened">{`${opened.name}: ${opened.format}, ${opened.atoms.length} ${isJapanese ? '原子' : 'atoms'}${opened.cell ? (isJapanese ? '（単位格子）' : ' (unit cell)') : ''}`}</span>
          <button type="button" onClick={() => setOpened(null)}>{isJapanese ? '閉じる' : 'Close'}</button>
        </div>
      )}

      {opened && (
        <button type="button" data-testid="viewer-3d-draw-2d" onClick={handleDraw2d}>
          {isJapanese ? '2Dの図にする' : 'Draw in 2D'}
        </button>
      )}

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
          {isJapanese ? '3D表示できませんでした' : 'Could not show in 3D'}: {generationError}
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
