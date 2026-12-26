import type React from 'react';
import { hitTestDrawing } from '../lib/hitTestDrawing';
import { ARROW_KINDS, ARROW_SWEEPS, canBend } from '../lib/pageObjects';
import { useCanvasStore } from '../store/canvasStore';
import { updateDrawingItem } from '../../../../packages/chematic-contract/src/index';
import { useMoleculeStore } from '../store/moleculeStore';
import { useUIStore } from '../store/uiStore';
import { Tool } from '../store/types';

const KIND_NAMES = {
  forward: ['reaction', '反応'], equilibrium: ['equilibrium', '平衡'], retro: ['retrosynthetic', '逆合成'],
  resonance: ['resonance', '共鳴'], failed: ['failed reaction', '反応が進まない'], fishhook: ['fishhook', '片鉤'],
};

/** Double-click rewrites a text, or changes an arrow to the next kind; with Alt it bends the arrow. */
export function useEditPageObject() {
  return (event: React.MouseEvent<HTMLCanvasElement>) => {
    const { activeTool, offset, zoom } = useCanvasStore.getState();
    if (activeTool !== Tool.Select) return;
    const store = useMoleculeStore.getState();
    const box = event.currentTarget.getBoundingClientRect();
    const id = hitTestDrawing(store.molecule, event.clientX - box.left, event.clientY - box.top, { offset, zoom });
    const text = store.molecule.drawing?.texts.find((item) => item.id === id);
    const arrow = store.molecule.drawing?.arrows.find((item) => item.id === id);
    if (text) {
      const next = window.prompt('Text', text.text)?.trim();
      if (!next || next === text.text) return;
      store.edit((current) => updateDrawingItem(current, text.id, { text: next }));
    } else if (arrow && event.altKey) {
      const { language, setStatus } = useUIStore.getState();
      if (!canBend(arrow.kind)) {
        setStatus(language === 'ja' ? 'この種類の矢印は曲げられません' : 'This kind of arrow stays straight');
        return;
      }
      const sweep = ARROW_SWEEPS[(ARROW_SWEEPS.indexOf(arrow.sweep ?? 0) + 1) % ARROW_SWEEPS.length];
      store.edit((current) => updateDrawingItem(current, arrow.id, { sweep }));
    } else if (arrow) {
      const kind = ARROW_KINDS[(ARROW_KINDS.indexOf(arrow.kind) + 1) % ARROW_KINDS.length];
      store.edit((current) => updateDrawingItem(current, arrow.id, { kind }));
      const { language, setStatus } = useUIStore.getState();
      setStatus(language === 'ja' ? `${KIND_NAMES[kind][1]}の矢印にしました` : `Changed to a ${KIND_NAMES[kind][0]} arrow`);
    }
  };
}
