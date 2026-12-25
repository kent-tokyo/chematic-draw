export interface RenderOptions {
  theme: 'dark' | 'light';
  hoverAtomId?: number | null;
  hoverBondId?: number | null;
  selectedAtomIds?: number[];
  selectedBondIds?: number[];
  bondDragFrom?: number | null;
  bondDragPos?: { x: number; y: number } | null;
  selectedArrowId?: string | null;
  hoverArrowId?: string | null;
}
