import React, { useRef, useEffect, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { formatCoordsAsXyz } from '../../lib/xyzExport';
import { downloadFile } from '../../lib/download';
import { useCoords3d } from '../../hooks/useCoords3d';
import { drawMoleculeView, Viewer3dState } from '../../lib/viewer3dDraw';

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
  const { displayCoords3d, generationError, isGenerating, isUnoptimized, handleGenerate3d, handleStop } = useCoords3d(molecule);

  const bgColor = theme === 'dark' ? '#1a1f2a' : '#ffffff';
  const labelColor = theme === 'dark' ? '#a0a8b8' : '#555555';
  const accentColor = '#4d8dff';
  const isJapanese = language === 'ja';

  // Mouse interaction
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setIsDragging(true);
    lastMouseRef.current = { x: e.clientX, y: e.clientY };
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

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const scroll = e.deltaY > 0 ? 1 : -1;
    setViewerState((prev) => ({
      ...prev,
      zoom: Math.max(0.1, Math.min(8.0, prev.zoom * (1.0 + scroll * 0.1))),
    }));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !displayCoords3d) return;
    drawMoleculeView(ctx, canvas, displayCoords3d, viewerState, {
      background: bgColor,
      label: labelColor,
      hint: isJapanese ? 'ドラッグで回転｜スクロールでズーム' : 'Drag to rotate  |  Scroll to zoom',
    });
  }, [displayCoords3d, viewerState, bgColor, labelColor, isJapanese]);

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
          onWheel={handleCanvasWheel}
          style={{ display: 'block', width: '100%', height: '100%', cursor: isDragging ? 'grabbing' : 'grab' }}
        />
      </div>

      {/* Controls */}
      <div style={{ display: 'flex', gap: '8px' }}>
        <button
          onClick={handleGenerate3d}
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
          {isJapanese ? 'XYZを出力' : 'Export XYZ'}
        </button>
      </div>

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
          {isJapanese ? '3D 座標を生成できませんでした' : 'Could not generate 3D coordinates'}: {generationError}
        </div>
      )}

      {/* Info */}
      <div style={{ fontSize: '9px', color: labelColor, lineHeight: '1.4' }}>
        {isJapanese ? '分子から3D座標を生成し、MMFF94力場で最適化します。' : 'Generate 3D coordinates from the molecule and optimize them with the MMFF94 force field.'}
      </div>
    </div>
  );
}
