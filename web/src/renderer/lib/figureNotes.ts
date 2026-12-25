/** Adds what a figure shows besides the structure: captions, and the page's text and arrows. */
import type { MoleculeDto } from '../store/types';
import { useUIStore } from '../store/uiStore';
import { assignCip } from '../wasm/wasmBridge';
import { atomNotes, CipLabel } from './atomNotes';
import { pagePrimitives } from './pageObjects';

export function withAtomNotes(molecule: MoleculeDto): MoleculeDto {
  const { atomNumbers, stereoLabels } = useUIStore.getState();
  let labels: CipLabel[] = [];
  if (stereoLabels) {
    try {
      labels = assignCip(molecule);
    } catch {
      // A structure the engine cannot rank is drawn without stereo labels.
    }
  }
  const notes = atomNotes(molecule, atomNumbers, labels);
  const page = pagePrimitives(molecule);
  return notes.length === 0 && !page ? molecule : { ...molecule, notes, ...(page && { page }) } as MoleculeDto;
}
