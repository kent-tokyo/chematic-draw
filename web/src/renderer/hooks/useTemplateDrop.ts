import React from 'react';
import { useMoleculeStore } from '../store/moleculeStore';
import { useCanvasStore } from '../store/canvasStore';
import { useUIStore } from '../store/uiStore';
import { useReactionSchemeStore } from '../store/reactionSchemeStore';
import { MoleculeDto } from '../store/types';
import { mergeTemplateIntoMolecule } from '../lib/templateMerge';
import { createExtensionHost } from '../lib/documentCommands';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';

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

/** Dropping a template from the sidebar onto the canvas. */
export function useTemplateDrop(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const scheme = useReactionSchemeStore((s) => s.scheme);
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

  return { handleDragOver, handleDrop };
}
