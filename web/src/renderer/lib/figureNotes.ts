/** Adds the captions the user chose to show to a molecule about to be drawn. */
import type { MoleculeDto } from '../store/types';
import { useUIStore } from '../store/uiStore';
import { assignCip } from '../wasm/wasmBridge';
import { atomNotes, CipLabel } from './atomNotes';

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
  return notes.length === 0 ? molecule : { ...molecule, notes } as MoleculeDto;
}
