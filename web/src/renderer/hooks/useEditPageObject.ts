import type React from 'react';
import { hitTestDrawing } from '../lib/hitTestDrawing';
import { ARROW_KINDS } from '../lib/pageObjects';
import { useCanvasStore } from '../store/canvasStore';
import { useMoleculeStore } from '../store/moleculeStore';
import { useUIStore } from '../store/uiStore';
import { Tool } from '../store/types';

const KIND_NAMES = { forward: ['reaction', '反応'], equilibrium: ['equilibrium', '平衡'], retro: ['retrosynthetic', '逆合成'] };

/** Double-click rewrites a text, or changes an arrow to the next kind. */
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
      store.pushUndo();
      store.updateDrawingItem(text.id, { text: next });
    } else if (arrow) {
      const kind = ARROW_KINDS[(ARROW_KINDS.indexOf(arrow.kind) + 1) % ARROW_KINDS.length];
      store.pushUndo();
      store.updateDrawingItem(arrow.id, { kind });
      const { language, setStatus } = useUIStore.getState();
      setStatus(language === 'ja' ? `${KIND_NAMES[kind][1]}の矢印にしました` : `Changed to a ${KIND_NAMES[kind][0]} arrow`);
    }
  };
}
