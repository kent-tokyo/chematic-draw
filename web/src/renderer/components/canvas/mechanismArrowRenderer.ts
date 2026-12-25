import { MoleculeDto, MechanismArrow } from '../../store/types';
import { calculateArrowPath, getArrowHeadPoints, getLabelPosition, CanvasState as ArrowCanvasState } from '../../lib/arrowGeometry';
import { COLORS } from './canvasColors';
import type { RenderOptions } from './CanvasRenderer';

export function drawMechanismArrows(
  ctx: CanvasRenderingContext2D,
  molecule: MoleculeDto,
  arrows: MechanismArrow[],
  state: ArrowCanvasState,
  options: RenderOptions
) {
  const colors = COLORS[options.theme];

  for (const arrow of arrows) {
    const path = calculateArrowPath(molecule, arrow, state);
    if (!path) continue;

    const isSelected = options.selectedArrowId === arrow.id;
    const isHover = options.hoverArrowId === arrow.id;

    let arrowColor = colors.bond;
    if (arrow.type === 'forward') {
      arrowColor = '#4d8dff';
    } else if (arrow.type === 'retro') {
      arrowColor = '#ff6b6b';
    } else if (arrow.type === 'resonance') {
      arrowColor = '#51cf66';
    }

    if (isSelected) arrowColor = colors.selected;
    else if (isHover) arrowColor = colors.accent;

    ctx.strokeStyle = arrowColor;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Main arrow line
    ctx.beginPath();
    ctx.moveTo(path.startX, path.startY);
    ctx.quadraticCurveTo(path.controlX, path.controlY, path.endX, path.endY);
    ctx.stroke();

    const headPoints = getArrowHeadPoints(path.endX, path.endY, path.endAngle);
    ctx.fillStyle = arrowColor;
    ctx.beginPath();
    ctx.moveTo(headPoints.x1, headPoints.y1);
    ctx.lineTo(headPoints.x2, headPoints.y2);
    ctx.lineTo(headPoints.x3, headPoints.y3);
    ctx.closePath();
    ctx.fill();

    if (arrow.type === 'retro') {
      ctx.strokeStyle = arrowColor;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(path.startX, path.startY);
      ctx.quadraticCurveTo(path.controlX, path.controlY, path.endX, path.endY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (arrow.type === 'resonance') {
      ctx.strokeStyle = arrowColor;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(path.startX, path.startY);
      ctx.quadraticCurveTo(path.controlX, path.controlY, path.endX, path.endY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Draw arrow labels
  const LABEL_FONT_SIZE = 11;
  const LABEL_PADDING = 4;

  for (const arrow of arrows) {
    if (!arrow.label || arrow.label.trim() === '') continue;

    const path = calculateArrowPath(molecule, arrow, state);
    if (!path) continue;

    const labelPos = getLabelPosition(path, 8);

    // Save canvas state for text rendering
    ctx.save();

    // Calculate text metrics
    ctx.font = `${LABEL_FONT_SIZE}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textMetrics = ctx.measureText(arrow.label);
    const textWidth = textMetrics.width;
    const textHeight = LABEL_FONT_SIZE + 2;

    // Draw background box
    const bgX = labelPos.x - textWidth / 2 - LABEL_PADDING;
    const bgY = labelPos.y - textHeight / 2 - LABEL_PADDING;
    const bgWidth = textWidth + LABEL_PADDING * 2;
    const bgHeight = textHeight + LABEL_PADDING * 2;

    ctx.fillStyle = options.theme === 'dark' ? '#2a2a2a' : '#ffffff';
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(bgX, bgY, bgWidth, bgHeight, 3);
    } else {
      ctx.rect(bgX, bgY, bgWidth, bgHeight);
    }
    ctx.fill();
    ctx.globalAlpha = 1.0;

    // Draw border
    ctx.strokeStyle = arrow.type === 'forward'
      ? '#4d8dff'
      : arrow.type === 'retro'
      ? '#ff6b6b'
      : '#51cf66';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Draw text
    ctx.fillStyle = options.theme === 'dark' ? '#e8e8e8' : '#333333';
    ctx.fillText(arrow.label, labelPos.x, labelPos.y);

    ctx.restore();
  }
}
