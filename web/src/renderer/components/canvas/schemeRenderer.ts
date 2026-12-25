import { MoleculeDto, ReactionSchemeContext, MechanismStep } from '../../store/types';
import type { CanvasState } from '../../store/types';
import { SchemeLayout, StepBox, StepArrow } from '../../lib/schemeLayout';
import { COLORS } from './canvasColors';
import type { RenderOptions } from './CanvasRenderer';

type DrawMolecule = (molecule: MoleculeDto, state: Pick<CanvasState, 'offset' | 'zoom'>, options: RenderOptions) => void;

const STEP_BOX_PADDING = 10;
const STEP_BOX_BORDER_WIDTH = 2;
const STEP_BOX_SELECTED_BORDER_WIDTH = 3;
const STEP_ARROW_WIDTH = 2;
const TEXT_LINE_HEIGHT = 16;

/**
 * Draw complete reaction scheme with all steps
 */
export function drawReactionScheme(
  ctx: CanvasRenderingContext2D,
  drawMolecule: DrawMolecule,
  scheme: ReactionSchemeContext,
  layout: SchemeLayout,
  options: RenderOptions & { selectedStepIndex?: number; hoveredStepIndex?: number }
) {
  const colors = COLORS[options.theme];

  // Draw step arrows first (behind boxes)
  for (const arrow of layout.stepArrows) {
    drawStepConnectorArrow(ctx, arrow, colors.bond, scheme.steps[arrow.fromIndex]?.arrowType ?? 'single');
  }

  // Draw step boxes
  for (const box of layout.stepBoxes) {
    const step = scheme.steps[box.stepIndex];
    if (step) {
      const isSelected = box.stepIndex === options.selectedStepIndex;
      const isHovered = box.stepIndex === options.hoveredStepIndex;
      drawStepBox(ctx, drawMolecule, step, box, isSelected, isHovered, options.theme);
    }
  }
}

/**
 * Draw a single step box with content
 */
function drawStepBox(
  ctx: CanvasRenderingContext2D,
  drawMolecule: DrawMolecule,
  step: MechanismStep,
  box: StepBox,
  selected: boolean,
  hovered: boolean,
  theme: string
) {
  const colors = COLORS[theme as 'dark' | 'light'];
  const bgColor = hovered ? (theme === 'dark' ? '#2a3a5a' : '#f0f4f8') : (theme === 'dark' ? '#1e2a3a' : '#ffffff');
  const borderColor = selected ? '#4d8dff' : colors.bond;
  const borderWidth = selected ? STEP_BOX_SELECTED_BORDER_WIDTH : STEP_BOX_BORDER_WIDTH;
  const textColor = colors.atom;

  // Draw background
  ctx.fillStyle = bgColor;
  ctx.fillRect(box.x, box.y, box.width, box.height);

  // Draw border
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = borderWidth;
  ctx.strokeRect(box.x, box.y, box.width, box.height);

  // Draw content with padding
  let yPos = box.y + STEP_BOX_PADDING;
  const xStart = box.x + STEP_BOX_PADDING;
  ctx.fillStyle = textColor;
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`Step ${box.stepIndex + 1}`, xStart, yPos);
  yPos += TEXT_LINE_HEIGHT;

  // Draw divider
  ctx.strokeStyle = colors.bond;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(xStart, yPos);
  ctx.lineTo(box.x + box.width - STEP_BOX_PADDING, yPos);
  ctx.stroke();
  yPos += 8;

  // Draw reactants
  ctx.font = '10px sans-serif';
  ctx.fillStyle = textColor;
  ctx.fillText('Reactants:', xStart, yPos);
  yPos += TEXT_LINE_HEIGHT;

  for (const reactant of step.reactants) {
    const formula = getSimplifiedFormula(reactant);
    ctx.fillStyle = '#666';
    ctx.font = '9px sans-serif';
    ctx.fillText(`• ${formula}`, xStart + 8, yPos);
    yPos += TEXT_LINE_HEIGHT;
  }

  // Keep the compact formula summary for keyboard/pixel-stable scanning,
  // but also show the actual structures in scheme view. A formula alone is
  // insufficient to distinguish constitutional or stereochemical changes
  // between steps, which made the overview materially less useful than the
  // molecule editor and publication SVG.
  drawMiniMoleculeRow(ctx, drawMolecule, step.reactants, box.x + 155, box.y + 34, box.width - 165, 44, theme);

  yPos += 4;

  // Draw arrows count
  ctx.fillStyle = '#4CAF50';
  ctx.font = '10px sans-serif';
  ctx.fillText(`Mechanism: ${step.arrows.length} arrow${step.arrows.length !== 1 ? 's' : ''}`, xStart, yPos);
  yPos += TEXT_LINE_HEIGHT * 1.5;

  // Draw products
  ctx.fillStyle = textColor;
  ctx.font = '10px sans-serif';
  ctx.fillText('Products:', xStart, yPos);
  yPos += TEXT_LINE_HEIGHT;

  for (const product of step.products) {
    const formula = getSimplifiedFormula(product);
    ctx.fillStyle = '#666';
    ctx.font = '9px sans-serif';
    ctx.fillText(`• ${formula}`, xStart + 8, yPos);
    yPos += TEXT_LINE_HEIGHT;
  }
  drawMiniMoleculeRow(ctx, drawMolecule, step.products, box.x + 155, box.y + 138, box.width - 165, 44, theme);
}

/** Draw a bounded, non-interactive structure preview inside a scheme box. */
function drawMiniMoleculeRow(
  ctx: CanvasRenderingContext2D,
  drawMolecule: DrawMolecule,
  molecules: MoleculeDto[],
  x: number,
  y: number,
  width: number,
  height: number,
  theme: string,
) {
  if (molecules.length === 0 || width <= 0 || height <= 0) return;
  const slotWidth = width / molecules.length;
  for (const [index, molecule] of molecules.entries()) {
    if (molecule.atoms.length === 0) continue;
    const xs = molecule.atoms.map((atom) => atom.x);
    const ys = molecule.atoms.map((atom) => atom.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const scale = Math.min((slotWidth - 12) / spanX, (height - 12) / spanY, 1);
    const offset = {
      x: x + index * slotWidth + (slotWidth - spanX * scale) / 2 - minX * scale,
      y: y + (height - spanY * scale) / 2 + maxY * scale,
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + index * slotWidth, y, slotWidth, height);
    ctx.clip();
    drawMolecule(molecule, { offset, zoom: scale }, {
      theme: theme as 'dark' | 'light',
      selectedAtomIds: [],
      selectedBondIds: [],
      bondDragFrom: null,
      bondDragPos: null,
    });
    ctx.restore();
  }
}

/**
 * Draw connector arrow between two steps
 */
function drawStepConnectorArrow(ctx: CanvasRenderingContext2D, arrow: StepArrow, color: string, arrowType: NonNullable<MechanismStep['arrowType']> = 'single') {
  ctx.strokeStyle = color;
  ctx.lineWidth = STEP_ARROW_WIDTH;
  ctx.lineCap = 'round';
  const dx = arrow.x2 - arrow.x1;
  const dy = arrow.y2 - arrow.y1;
  const length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length * 4;
  const ny = dx / length * 4;
  const draw = (x1: number, y1: number, x2: number, y2: number, head: boolean) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (!head) return;
    const headlen = 12;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headlen * Math.cos(angle - Math.PI / 6), y2 - headlen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headlen * Math.cos(angle + Math.PI / 6), y2 - headlen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  };
  if (arrowType === 'equilibrium') {
    draw(arrow.x1 + nx, arrow.y1 + ny, arrow.x2 + nx, arrow.y2 + ny, true);
    draw(arrow.x2 - nx, arrow.y2 - ny, arrow.x1 - nx, arrow.y1 - ny, true);
  } else if (arrowType === 'double') {
    draw(arrow.x1 + nx, arrow.y1 + ny, arrow.x2 + nx, arrow.y2 + ny, true);
    draw(arrow.x1 - nx, arrow.y1 - ny, arrow.x2 - nx, arrow.y2 - ny, false);
  } else if (arrowType === 'retro') {
    draw(arrow.x2, arrow.y2, arrow.x1, arrow.y1, true);
  } else {
    draw(arrow.x1, arrow.y1, arrow.x2, arrow.y2, true);
  }
}

/**
 * Get simplified formula for molecule (first 3 elements)
 */
function getSimplifiedFormula(mol: MoleculeDto): string {
  if (mol.atoms.length === 0) return '(empty)';

  // Count atoms by element
  const counts: Record<string, number> = {};
  mol.atoms.forEach((a) => {
    counts[a.element] = (counts[a.element] || 0) + 1;
  });

  // Build formula string (simplified)
  const elements = Object.keys(counts).slice(0, 3); // First 3 elements
  const formula = elements.map((el) => {
    const count = counts[el];
    return count > 1 ? `${el}${count}` : el;
  }).join('');

  return formula || '(unknown)';
}
