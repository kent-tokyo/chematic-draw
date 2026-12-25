import { useEffect, useMemo, useRef, useState } from 'react';
import { MoleculeDto } from '../store/types';
import type { Coords3dDto } from '../wasm/wasmBridge';
import { moleculeStructureKey } from '../lib/moleculeKey';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';

const COORDS_TIMEOUT_MS = 60_000;
// Force-field optimisation grows steeply with size; give up and keep the first shape.
const OPTIMIZE_TIMEOUT_MS = 30_000;

/** 3D coordinates of the molecule, generated on request. */
export function useCoords3d(molecule: MoleculeDto) {
  const [coords3d, setCoords3d] = useState<Coords3dDto | null>(null);
  const [coords3dMoleculeKey, setCoords3dMoleculeKey] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUnoptimized, setIsUnoptimized] = useState(false);
  const generationRef = useRef<AbortController | null>(null);

  const moleculeKey = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  // Keep generated coordinates tied to the molecule that produced them. This
  // derives the visible result during render instead of clearing state from
  // an effect after a molecule edit, avoiding a one-render stale 3D preview.
  const displayCoords3d = coords3dMoleculeKey === moleculeKey ? coords3d : null;

  // A structure that changed, or a closed panel, no longer needs the running job.
  useEffect(() => () => generationRef.current?.abort(), [moleculeKey]);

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

  const handleStop = () => {
    generationRef.current?.abort();
    setIsGenerating(false);
  };

  return { displayCoords3d, generationError, isGenerating, isUnoptimized, handleGenerate3d, handleStop };
}
