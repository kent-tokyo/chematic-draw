import type { AtomNote } from '../../lib/atomNotes';
import { MoleculeDto, AtomDto, BondDto } from '../../store/types';
import { ATOM_LABEL_FONT_SIZE, ATOM_RADIUS, atomLabelText, withDerivedLabels } from '../../lib/atomLabel';
import { sruBrackets } from '../../lib/sru';
import { directionMarks } from '../../lib/wedges';
import { CanvasState } from '../../store/types';
import { calculateArrowPath, getArrowHeadPoints, CanvasState as ArrowCanvasState } from '../../lib/arrowGeometry';
import { getLabelPosition } from '../../lib/arrowGeometry';
import { MechanismArrow } from '../../store/types';
import { SchemeLayout, StepBox, StepArrow } from '../../lib/schemeLayout';
import { ReactionSchemeContext, MechanismStep } from '../../store/types';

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

const BOND_WIDTH = 2;
/** World-unit margin around the canvas so labels, charges and wedges of
 * atoms just outside it are still drawn. */
const CULL_MARGIN = 120;
const GRID_SIZE = 40;

/** Bond stroke width in screen px; scales with zoom like the geometry. */
function bondLineWidth(zoom: number): number {
  return Math.max(1, Math.min(6, BOND_WIDTH * zoom * 0.8));
}

/** Half the width of a wedge/hash at its wide end, in screen px. */
function wedgeHalfWidth(zoom: number): number {
  return Math.max(3, 5 * zoom);
}

const COLORS = {
  dark: {
    bg: '#1e1e1e',
    grid: '#3a3a3a',
    bond: '#e0e0e0',
    atom: '#ffffff',
    // Labels sit directly on the canvas background (ChemDraw-style
    // knockout), so they must contrast with the dark background itself.
    atomLabel: '#f0f0f0',
    accent: '#4d8dff',
    selected: '#ffaa00',
    snap: '#00d4aa',
  },
  light: {
    bg: '#ffffff',
    grid: '#e0e0e0',
    bond: '#333333',
    atom: '#ffffff',
    atomLabel: '#1a1a1a',
    accent: '#2f6fe8',
    selected: '#ff8800',
    snap: '#00a88c',
  },
};

// Heteroatom label colors per theme. Earlier versions put every atom on a
// light CPK disc with a fixed black label: on the dark canvas that made
// skeletal structures look like bead chains and multi-character labels
// (CH3, OH) overflowed their 8 px disc, leaving black text on the dark
// background. Each tone here has >= 4.5:1 contrast against its theme's bg.
const ELEMENT_LABEL_COLORS: Record<'dark' | 'light', Record<string, string>> = {
  dark: {
    N: '#8ab4f8', O: '#ff8a80', F: '#a5d6a7', P: '#ffab40', S: '#ffd54f',
    Cl: '#81c784', Br: '#d7a07a', I: '#ce93d8', B: '#ffccbc', Si: '#d7ccc8',
    Se: '#ffb74d', Li: '#ce93d8', Na: '#ce93d8', K: '#ce93d8', Ca: '#a5d6a7',
    Fe: '#ff8a65', Cu: '#ffb289', Zn: '#b0bec5',
  },
  light: {
    N: '#1a4fd6', O: '#c62828', F: '#2e7d32', P: '#b45309', S: '#8a6d00',
    Cl: '#2e7d32', Br: '#8d4a1f', I: '#7b1fa2', B: '#a14a2c', Si: '#5d4037',
    Se: '#a15c00', Li: '#7b1fa2', Na: '#7b1fa2', K: '#7b1fa2', Ca: '#2e7d32',
    Fe: '#c43e1c', Cu: '#a0522d', Zn: '#455a64',
  },
};

const STEP_BOX_PADDING = 10;
const STEP_BOX_BORDER_WIDTH = 2;
const STEP_BOX_SELECTED_BORDER_WIDTH = 3;
const STEP_ARROW_WIDTH = 2;
const TEXT_LINE_HEIGHT = 16;

export class CanvasRenderer {
  constructor(private ctx: CanvasRenderingContext2D, private width: number, private height: number) {}

  clear(theme: 'dark' | 'light') {
    const colors = COLORS[theme];
    this.ctx.fillStyle = colors.bg;
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  drawGrid(state: Pick<CanvasState, 'offset' | 'zoom'>, theme: 'dark' | 'light') {
    const colors = COLORS[theme];
    const gridSize = GRID_SIZE * state.zoom;

    if (gridSize < 8) return; // Hide when too small

    this.ctx.strokeStyle = colors.grid;
    this.ctx.lineWidth = 0.5;
    this.ctx.beginPath();

    // offset is already a screen-space translation. Reduce it to one grid
    // period and draw in screen coordinates; applying the full offset again
    // shortened the grid to only part of the canvas after Fit/center-on-load.
    const startX = ((state.offset.x % gridSize) + gridSize) % gridSize;
    const startY = ((state.offset.y % gridSize) + gridSize) % gridSize;

    for (let x = startX; x < this.width; x += gridSize) {
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, this.height);
    }

    for (let y = startY; y < this.height; y += gridSize) {
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(this.width, y);
    }
    this.ctx.stroke();
  }

  drawMolecule(
    molecule: MoleculeDto,
    state: Pick<CanvasState, 'offset' | 'zoom'>,
    options: RenderOptions
  ) {
    const colors = COLORS[options.theme];
    const atoms = withDerivedLabels(molecule);
    const atomById = new Map(atoms.map((atom) => [atom.id, atom]));
    const selectedAtomIds = new Set(options.selectedAtomIds ?? []);
    const selectedBondIds = new Set(options.selectedBondIds ?? []);

    // Draw bonds first (behind atoms)
    this.ctx.strokeStyle = colors.bond;
    this.ctx.lineWidth = bondLineWidth(state.zoom);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';

    // Only what can show on the canvas is drawn.
    const left = -state.offset.x / state.zoom - CULL_MARGIN;
    const right = (this.width - state.offset.x) / state.zoom + CULL_MARGIN;
    const top = -state.offset.y / state.zoom - CULL_MARGIN;
    const bottom = (this.height - state.offset.y) / state.zoom + CULL_MARGIN;

    const marks = directionMarks(molecule);
    for (const bond of molecule.bonds) {
      const from = atomById.get(bond.from);
      const to = atomById.get(bond.to);
      if (!from || !to) continue;
      if (
        (from.x < left && to.x < left) || (from.x > right && to.x > right) ||
        (from.y < top && to.y < top) || (from.y > bottom && to.y > bottom)
      ) continue;

      const isSelected = selectedBondIds.has(bond.id);
      const isHover = bond.id === options.hoverBondId;

      if (isSelected) this.ctx.strokeStyle = colors.selected;
      else if (isHover) this.ctx.strokeStyle = colors.accent;
      else this.ctx.strokeStyle = colors.bond;

      this.drawBond(from, to, marks.has(bond.id) ? { ...bond, stereo: 0 } : bond, state);
    }

    // Draw ghost bond if dragging
    if (options.bondDragFrom !== null && options.bondDragPos) {
      const from = atomById.get(options.bondDragFrom);
      if (from) {
        this.ctx.strokeStyle = colors.accent;
        this.ctx.globalAlpha = 0.6;
        this.ctx.beginPath();
        this.ctx.moveTo(from.x * state.zoom + state.offset.x, from.y * state.zoom + state.offset.y);
        this.ctx.lineTo(options.bondDragPos.x, options.bondDragPos.y);
        this.ctx.stroke();
        this.ctx.globalAlpha = 1.0;
      }
    }

    // Draw atoms
    for (const atom of atoms) {
      if (atom.x < left || atom.x > right || atom.y < top || atom.y > bottom) continue;
      const isSelected = selectedAtomIds.has(atom.id);
      const isHover = atom.id === options.hoverAtomId;

      this.drawAtom(atom, state, {
        theme: options.theme,
        selected: isSelected,
        hover: isHover,
      });
    }

    this.drawRepeatUnits(molecule, state, options.theme);
    this.drawDocumentGraphics(molecule, state, options.theme);
  }

  drawNotes(notes: AtomNote[], state: Pick<CanvasState, 'offset' | 'zoom'>, theme: 'dark' | 'light') {
    this.ctx.font = `${ATOM_LABEL_FONT_SIZE * 0.75 * state.zoom}px Arial`;
    this.ctx.fillStyle = COLORS[theme].atomLabel;
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    for (const note of notes) {
      this.ctx.fillText(note.text, note.x * state.zoom + state.offset.x, note.y * state.zoom + state.offset.y);
    }
  }

  private drawRepeatUnits(molecule: MoleculeDto, state: Pick<CanvasState, 'offset' | 'zoom'>, theme: 'dark' | 'light') {
    if (!molecule.sru?.length) return;
    this.ctx.save();
    this.ctx.strokeStyle = COLORS[theme].bond;
    this.ctx.fillStyle = COLORS[theme].atomLabel;
    this.ctx.lineWidth = bondLineWidth(state.zoom);
    this.ctx.font = `italic ${ATOM_LABEL_FONT_SIZE * state.zoom}px Arial`;
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'middle';
    for (const unit of molecule.sru) {
      const brackets = sruBrackets(molecule, unit);
      if (!brackets) continue;
      for (const line of brackets.lines) {
        this.ctx.beginPath();
        line.forEach(([x, y], i) => {
          this.ctx[i ? 'lineTo' : 'moveTo'](x * state.zoom + state.offset.x, y * state.zoom + state.offset.y);
        });
        this.ctx.stroke();
      }
      this.ctx.fillText(unit.label, brackets.label[0] * state.zoom + state.offset.x, brackets.label[1] * state.zoom + state.offset.y);
    }
    this.ctx.restore();
  }

  private drawDocumentGraphics(
    molecule: MoleculeDto,
    state: Pick<CanvasState, 'offset' | 'zoom'>,
    theme: 'dark' | 'light'
  ) {
    const drawing = molecule.drawing;
    if (!drawing) return;
    const color = COLORS[theme].bond;
    const point = (x: number, y: number) => ({ x: x * state.zoom + state.offset.x, y: y * state.zoom + state.offset.y });
    this.ctx.save();
    this.ctx.strokeStyle = color;
    this.ctx.fillStyle = color;
    this.ctx.lineWidth = 2;
    this.ctx.font = `${Math.max(11, 14 * state.zoom)}px sans-serif`;

    for (const item of drawing.texts) {
      const p = point(item.x, item.y);
      this.ctx.fillText(item.text, p.x, p.y);
    }

    for (const item of drawing.arrows) {
      const from = point(item.x1, item.y1);
      const to = point(item.x2, item.y2);
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const head = 10;
      this.ctx.beginPath();
      this.ctx.moveTo(from.x, from.y);
      this.ctx.lineTo(to.x, to.y);
      this.ctx.moveTo(to.x, to.y);
      this.ctx.lineTo(to.x - head * Math.cos(angle - Math.PI / 6), to.y - head * Math.sin(angle - Math.PI / 6));
      this.ctx.moveTo(to.x, to.y);
      this.ctx.lineTo(to.x - head * Math.cos(angle + Math.PI / 6), to.y - head * Math.sin(angle + Math.PI / 6));
      this.ctx.stroke();
    }

    for (const item of drawing.brackets) {
      const a = point(item.x1, item.y1);
      const b = point(item.x2, item.y2);
      const cap = 9;
      this.ctx.beginPath();
      this.ctx.moveTo(a.x + cap, a.y);
      this.ctx.lineTo(a.x, a.y);
      this.ctx.lineTo(a.x, b.y);
      this.ctx.lineTo(a.x + cap, b.y);
      this.ctx.moveTo(b.x - cap, a.y);
      this.ctx.lineTo(b.x, a.y);
      this.ctx.lineTo(b.x, b.y);
      this.ctx.lineTo(b.x - cap, b.y);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  private drawBond(from: AtomDto, to: AtomDto, bond: BondDto, state: Pick<CanvasState, 'offset' | 'zoom'>) {
    const x1 = from.x * state.zoom + state.offset.x;
    const y1 = from.y * state.zoom + state.offset.y;
    const x2 = to.x * state.zoom + state.offset.x;
    const y2 = to.y * state.zoom + state.offset.y;
    if (x1 === x2 && y1 === y2) return;

    const order = bond.order;
    const stereo = bond.stereo;
    const zoom = state.zoom;
    this.ctx.lineWidth = bondLineWidth(zoom);

    if (order === 1) {
      // A stereo bond is drawn only as its wedge/hash: stroking the plain
      // line first hid the hashed bond under a solid one, so a molecule with
      // eight stereocentres appeared to have just its solid wedges.
      if (stereo === 1) {
        this.drawWedgeUp(x1, y1, x2, y2, zoom);
      } else if (stereo === 2) {
        this.drawWedgeDown(x1, y1, x2, y2, zoom);
      } else {
        this.ctx.beginPath();
        this.ctx.moveTo(x1, y1);
        this.ctx.lineTo(x2, y2);
        this.ctx.stroke();
      }
    } else if (order === 0) {
      // Hydrogen bond
      this.ctx.save();
      this.ctx.setLineDash([3 * zoom, 3 * zoom]);
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
      this.ctx.stroke();
      this.ctx.restore();
    } else if (order === 2) {
      // Double bond
      this.drawDoubleBond(x1, y1, x2, y2, zoom);
    } else if (order === 3) {
      // Triple bond
      this.drawTripleBond(x1, y1, x2, y2, zoom);
    } else if (order === 4) {
      // Aromatic
      this.drawAromaticBond(x1, y1, x2, y2, zoom);
    }
  }

  private drawWedgeUp(x1: number, y1: number, x2: number, y2: number, zoom = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const half = wedgeHalfWidth(zoom);
    const px = (dy / len) * half;
    const py = -(dx / len) * half;

    this.ctx.fillStyle = this.ctx.strokeStyle;
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2 + px, y2 + py);
    this.ctx.lineTo(x2 - px, y2 - py);
    this.ctx.closePath();
    this.ctx.fill();
  }

  /** Hashed wedge: rungs that widen from the stereocentre (`from`) outward. */
  private drawWedgeDown(x1: number, y1: number, x2: number, y2: number, zoom = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const half = wedgeHalfWidth(zoom);
    const nx = dy / len;
    const ny = -dx / len;
    const spacing = Math.max(2.5, 3.2 * zoom);
    const rungs = Math.max(3, Math.floor(len / spacing));
    const lineWidth = this.ctx.lineWidth;
    this.ctx.lineWidth = Math.max(0.8, lineWidth * 0.7);
    this.ctx.lineCap = 'butt';
    this.ctx.beginPath();
    for (let i = 1; i <= rungs; i++) {
      const t = i / rungs;
      const cx = x1 + dx * t;
      const cy = y1 + dy * t;
      const w = Math.max(0.6, half * t);
      this.ctx.moveTo(cx - nx * w, cy - ny * w);
      this.ctx.lineTo(cx + nx * w, cy + ny * w);
    }
    this.ctx.stroke();
    this.ctx.lineWidth = lineWidth;
    this.ctx.lineCap = 'round';
  }

  private drawDoubleBond(x1: number, y1: number, x2: number, y2: number, zoom = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const offset = 3 * zoom;
    const px = (dy / len) * offset;
    const py = -(dx / len) * offset;

    this.ctx.beginPath();
    this.ctx.moveTo(x1 + px, y1 + py);
    this.ctx.lineTo(x2 + px, y2 + py);
    this.ctx.stroke();

    this.ctx.beginPath();
    this.ctx.moveTo(x1 - px, y1 - py);
    this.ctx.lineTo(x2 - px, y2 - py);
    this.ctx.stroke();
  }

  private drawTripleBond(x1: number, y1: number, x2: number, y2: number, zoom = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const offset = 4 * zoom;
    const px = (dy / len) * offset;
    const py = -(dx / len) * offset;

    // Middle line
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();

    // Upper line
    this.ctx.beginPath();
    this.ctx.moveTo(x1 + px, y1 + py);
    this.ctx.lineTo(x2 + px, y2 + py);
    this.ctx.stroke();

    // Lower line
    this.ctx.beginPath();
    this.ctx.moveTo(x1 - px, y1 - py);
    this.ctx.lineTo(x2 - px, y2 - py);
    this.ctx.stroke();
  }

  private drawAromaticBond(x1: number, y1: number, x2: number, y2: number, zoom = 1) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const offset = 3 * zoom;
    const px = (dy / len) * offset;
    const py = -(dx / len) * offset;

    // Solid line
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();

    // Dashed line
    this.ctx.setLineDash([3, 3]);
    this.ctx.beginPath();
    this.ctx.moveTo(x1 + px, y1 + py);
    this.ctx.lineTo(x2 + px, y2 + py);
    this.ctx.stroke();
    this.ctx.setLineDash([]);
  }

  private drawAtom(
    atom: AtomDto,
    state: Pick<CanvasState, 'offset' | 'zoom'>,
    options: { theme: 'dark' | 'light'; selected: boolean; hover: boolean }
  ) {
    const colors = COLORS[options.theme];
    const zoom = state.zoom;
    const x = atom.x * zoom + state.offset.x;
    const y = atom.y * zoom + state.offset.y;

    // `display_label` is the cosmetic, derived form ("" suppresses a
    // skeletal interior carbon's label entirely) and must be respected
    // as-is; only undefined/null falls back to `element`.
    const label = atomLabelText(atom);
    const fontSize = ATOM_LABEL_FONT_SIZE * zoom;
    this.ctx.font = `bold ${fontSize}px Arial`;
    const textWidth = label === '' ? 0 : this.ctx.measureText(label).width;
    const halfW = label === '' ? ATOM_RADIUS * Math.max(0.6, zoom) * 0.6 : textWidth / 2 + 2 * zoom;
    const halfH = label === '' ? halfW : fontSize * 0.6 + zoom;

    // Selection / hover highlight behind the atom.
    if (options.selected || options.hover) {
      const r = Math.max(halfW, halfH, ATOM_RADIUS * Math.max(0.75, zoom)) + 2 * Math.max(1, zoom);
      this.ctx.fillStyle = options.selected ? colors.selected : colors.accent;
      this.ctx.globalAlpha = options.selected ? 0.55 : 0.35;
      this.ctx.beginPath();
      this.ctx.arc(x, y, r, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.globalAlpha = 1;
    }

    if (label !== '') {
      // ChemDraw-style knockout: clear the bond ends under the label with
      // the canvas background, then draw the label in a theme-aware color.
      if (!options.selected && !options.hover) {
        this.ctx.fillStyle = colors.bg;
        this.ctx.fillRect(x - halfW, y - halfH, halfW * 2, halfH * 2);
      }
      this.ctx.fillStyle = ELEMENT_LABEL_COLORS[options.theme][atom.element] ?? colors.atomLabel;
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(label, x, y);
    }

    const markerColor = ELEMENT_LABEL_COLORS[options.theme][atom.element] ?? colors.atomLabel;
    const corner = Math.max(halfW, ATOM_RADIUS * zoom * 0.6);
    // Draw charge if present
    if (atom.charge !== 0) {
      const magnitude = Math.abs(atom.charge);
      const chargeStr = `${magnitude > 1 ? magnitude : ''}${atom.charge > 0 ? '+' : '−'}`;
      this.ctx.font = `${10 * zoom}px Arial`;
      this.ctx.fillStyle = markerColor;
      this.ctx.textAlign = 'left';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(chargeStr, x + corner + zoom, y - halfH);
    }

    // Draw isotope mass number if present, mirroring charge's position on
    // the opposite corner (a true stacked superscript prefix would need
    // per-glyph width measurement; this simplified adjacent-label placement
    // matches what several other 2D editors do for the same reason).
    if (atom.isotope !== undefined && atom.isotope !== null) {
      this.ctx.font = `${10 * zoom}px Arial`;
      this.ctx.fillStyle = markerColor;
      this.ctx.textAlign = 'right';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(`${atom.isotope}`, x - corner - zoom, y - halfH);
    }
    this.ctx.textAlign = 'center';
  }

  drawMechanismArrows(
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

      this.ctx.strokeStyle = arrowColor;
      this.ctx.lineWidth = 2.0;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';

      // Main arrow line
      this.ctx.beginPath();
      this.ctx.moveTo(path.startX, path.startY);
      this.ctx.quadraticCurveTo(path.controlX, path.controlY, path.endX, path.endY);
      this.ctx.stroke();

      const headPoints = getArrowHeadPoints(path.endX, path.endY, path.endAngle);
      this.ctx.fillStyle = arrowColor;
      this.ctx.beginPath();
      this.ctx.moveTo(headPoints.x1, headPoints.y1);
      this.ctx.lineTo(headPoints.x2, headPoints.y2);
      this.ctx.lineTo(headPoints.x3, headPoints.y3);
      this.ctx.closePath();
      this.ctx.fill();

      if (arrow.type === 'retro') {
        this.ctx.strokeStyle = arrowColor;
        this.ctx.lineWidth = 2;
        this.ctx.setLineDash([5, 3]);
        this.ctx.beginPath();
        this.ctx.moveTo(path.startX, path.startY);
        this.ctx.quadraticCurveTo(path.controlX, path.controlY, path.endX, path.endY);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
      }

      if (arrow.type === 'resonance') {
        this.ctx.strokeStyle = arrowColor;
        this.ctx.lineWidth = 1.5;
        this.ctx.setLineDash([3, 3]);
        this.ctx.beginPath();
        this.ctx.moveTo(path.startX, path.startY);
        this.ctx.quadraticCurveTo(path.controlX, path.controlY, path.endX, path.endY);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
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
      this.ctx.save();

      // Calculate text metrics
      this.ctx.font = `${LABEL_FONT_SIZE}px sans-serif`;
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      const textMetrics = this.ctx.measureText(arrow.label);
      const textWidth = textMetrics.width;
      const textHeight = LABEL_FONT_SIZE + 2;

      // Draw background box
      const bgX = labelPos.x - textWidth / 2 - LABEL_PADDING;
      const bgY = labelPos.y - textHeight / 2 - LABEL_PADDING;
      const bgWidth = textWidth + LABEL_PADDING * 2;
      const bgHeight = textHeight + LABEL_PADDING * 2;

      this.ctx.fillStyle = options.theme === 'dark' ? '#2a2a2a' : '#ffffff';
      this.ctx.globalAlpha = 0.95;
      this.ctx.beginPath();
      if (typeof this.ctx.roundRect === 'function') {
        this.ctx.roundRect(bgX, bgY, bgWidth, bgHeight, 3);
      } else {
        this.ctx.rect(bgX, bgY, bgWidth, bgHeight);
      }
      this.ctx.fill();
      this.ctx.globalAlpha = 1.0;

      // Draw border
      this.ctx.strokeStyle = arrow.type === 'forward'
        ? '#4d8dff'
        : arrow.type === 'retro'
        ? '#ff6b6b'
        : '#51cf66';
      this.ctx.lineWidth = 1;
      this.ctx.stroke();

      // Draw text
      this.ctx.fillStyle = options.theme === 'dark' ? '#e8e8e8' : '#333333';
      this.ctx.fillText(arrow.label, labelPos.x, labelPos.y);

      this.ctx.restore();
    }
  }

  /**
   * Draw complete reaction scheme with all steps
   */
  drawReactionScheme(
    scheme: ReactionSchemeContext,
    layout: SchemeLayout,
    options: RenderOptions & { selectedStepIndex?: number; hoveredStepIndex?: number }
  ) {
    const colors = COLORS[options.theme];

    // Draw step arrows first (behind boxes)
    for (const arrow of layout.stepArrows) {
      this.drawStepConnectorArrow(arrow, colors.bond, scheme.steps[arrow.fromIndex]?.arrowType ?? 'single');
    }

    // Draw step boxes
    for (const box of layout.stepBoxes) {
      const step = scheme.steps[box.stepIndex];
      if (step) {
        const isSelected = box.stepIndex === options.selectedStepIndex;
        const isHovered = box.stepIndex === options.hoveredStepIndex;
        this.drawStepBox(step, box, isSelected, isHovered, options.theme);
      }
    }
  }

  /**
   * Draw a single step box with content
   */
  private drawStepBox(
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
    this.ctx.fillStyle = bgColor;
    this.ctx.fillRect(box.x, box.y, box.width, box.height);

    // Draw border
    this.ctx.strokeStyle = borderColor;
    this.ctx.lineWidth = borderWidth;
    this.ctx.strokeRect(box.x, box.y, box.width, box.height);

    // Draw content with padding
    let yPos = box.y + STEP_BOX_PADDING;
    const xStart = box.x + STEP_BOX_PADDING;
    this.ctx.fillStyle = textColor;
    this.ctx.font = 'bold 12px sans-serif';
    this.ctx.fillText(`Step ${box.stepIndex + 1}`, xStart, yPos);
    yPos += TEXT_LINE_HEIGHT;

    // Draw divider
    this.ctx.strokeStyle = colors.bond;
    this.ctx.lineWidth = 1;
    this.ctx.beginPath();
    this.ctx.moveTo(xStart, yPos);
    this.ctx.lineTo(box.x + box.width - STEP_BOX_PADDING, yPos);
    this.ctx.stroke();
    yPos += 8;

    // Draw reactants
    this.ctx.font = '10px sans-serif';
    this.ctx.fillStyle = textColor;
    this.ctx.fillText('Reactants:', xStart, yPos);
    yPos += TEXT_LINE_HEIGHT;

    for (const reactant of step.reactants) {
      const formula = this.getSimplifiedFormula(reactant);
      this.ctx.fillStyle = '#666';
      this.ctx.font = '9px sans-serif';
      this.ctx.fillText(`• ${formula}`, xStart + 8, yPos);
      yPos += TEXT_LINE_HEIGHT;
    }

    // Keep the compact formula summary for keyboard/pixel-stable scanning,
    // but also show the actual structures in scheme view. A formula alone is
    // insufficient to distinguish constitutional or stereochemical changes
    // between steps, which made the overview materially less useful than the
    // molecule editor and publication SVG.
    this.drawMiniMoleculeRow(step.reactants, box.x + 155, box.y + 34, box.width - 165, 44, theme);

    yPos += 4;

    // Draw arrows count
    this.ctx.fillStyle = '#4CAF50';
    this.ctx.font = '10px sans-serif';
    this.ctx.fillText(`Mechanism: ${step.arrows.length} arrow${step.arrows.length !== 1 ? 's' : ''}`, xStart, yPos);
    yPos += TEXT_LINE_HEIGHT * 1.5;

    // Draw products
    this.ctx.fillStyle = textColor;
    this.ctx.font = '10px sans-serif';
    this.ctx.fillText('Products:', xStart, yPos);
    yPos += TEXT_LINE_HEIGHT;

    for (const product of step.products) {
      const formula = this.getSimplifiedFormula(product);
      this.ctx.fillStyle = '#666';
      this.ctx.font = '9px sans-serif';
      this.ctx.fillText(`• ${formula}`, xStart + 8, yPos);
      yPos += TEXT_LINE_HEIGHT;
    }
    this.drawMiniMoleculeRow(step.products, box.x + 155, box.y + 138, box.width - 165, 44, theme);
  }

  /** Draw a bounded, non-interactive structure preview inside a scheme box. */
  private drawMiniMoleculeRow(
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
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.rect(x + index * slotWidth, y, slotWidth, height);
      this.ctx.clip();
      this.drawMolecule(molecule, { offset, zoom: scale }, {
        theme: theme as 'dark' | 'light',
        selectedAtomIds: [],
        selectedBondIds: [],
        bondDragFrom: null,
        bondDragPos: null,
      });
      this.ctx.restore();
    }
  }

  /**
   * Draw connector arrow between two steps
   */
  private drawStepConnectorArrow(arrow: StepArrow, color: string, arrowType: NonNullable<MechanismStep['arrowType']> = 'single') {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = STEP_ARROW_WIDTH;
    this.ctx.lineCap = 'round';
    const dx = arrow.x2 - arrow.x1;
    const dy = arrow.y2 - arrow.y1;
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length * 4;
    const ny = dx / length * 4;
    const draw = (x1: number, y1: number, x2: number, y2: number, head: boolean) => {
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(x2, y2);
      this.ctx.stroke();
      if (!head) return;
      const headlen = 12;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      this.ctx.fillStyle = color;
      this.ctx.beginPath();
      this.ctx.moveTo(x2, y2);
      this.ctx.lineTo(x2 - headlen * Math.cos(angle - Math.PI / 6), y2 - headlen * Math.sin(angle - Math.PI / 6));
      this.ctx.lineTo(x2 - headlen * Math.cos(angle + Math.PI / 6), y2 - headlen * Math.sin(angle + Math.PI / 6));
      this.ctx.closePath();
      this.ctx.fill();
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
  private getSimplifiedFormula(mol: MoleculeDto): string {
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
}
