import { itemPrimitives, itemsOf } from '../../lib/pageObjects';
import { bondLengthOf } from '../../lib/drawing';
import type { AtomNote } from '../../lib/atomNotes';
import { MoleculeDto, AtomDto, BondDto } from '../../store/types';
import { ATOM_LABEL_FONT_SIZE, ATOM_RADIUS, atomLabelText, withDerivedLabels } from '../../lib/atomLabel';
import { sruBrackets } from '../../lib/sru';
import { directionMarks } from '../../lib/wedges';
import { CanvasState } from '../../store/types';
import { CanvasState as ArrowCanvasState } from '../../lib/arrowGeometry';
import { MechanismArrow } from '../../store/types';
import { SchemeLayout } from '../../lib/schemeLayout';
import { ReactionSchemeContext } from '../../store/types';
import type { RenderOptions } from './renderOptions';
export type { RenderOptions };
import { COLORS } from './canvasColors';
import { drawMechanismArrows } from './mechanismArrowRenderer';
import { drawReactionScheme } from './schemeRenderer';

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
      else this.ctx.strokeStyle = bond.color ?? colors.bond;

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

  /** A dashed red circle round each atom with a mistake. */
  drawProblems(molecule: MoleculeDto, atomIds: ReadonlySet<number>, state: Pick<CanvasState, 'offset' | 'zoom'>, theme: 'dark' | 'light') {
    if (atomIds.size === 0) return;
    this.ctx.save();
    this.ctx.strokeStyle = theme === 'dark' ? '#ff6b6b' : '#d32f2f';
    this.ctx.lineWidth = 1.5;
    this.ctx.setLineDash([4, 3]);
    for (const atom of molecule.atoms) {
      if (!atomIds.has(atom.id)) continue;
      this.ctx.beginPath();
      this.ctx.arc(atom.x * state.zoom + state.offset.x, atom.y * state.zoom + state.offset.y, Math.max(8, 13 * state.zoom), 0, Math.PI * 2);
      this.ctx.stroke();
    }
    this.ctx.restore();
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
    if (!molecule.sru?.length && !molecule.sgroups?.length) return;
    this.ctx.save();
    this.ctx.strokeStyle = COLORS[theme].bond;
    this.ctx.fillStyle = COLORS[theme].atomLabel;
    this.ctx.lineWidth = bondLineWidth(state.zoom);
    this.ctx.font = `italic ${ATOM_LABEL_FONT_SIZE * state.zoom}px Arial`;
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'middle';
    const superatoms = (molecule.sgroups ?? []).filter((group) => group.type === 'SUP');
    for (const unit of [...(molecule.sru ?? []), ...superatoms]) {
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
    // A data field has no brackets: its value is written beside its atoms.
    for (const group of molecule.sgroups ?? []) {
      if (group.type !== 'DAT') continue;
      const members = molecule.atoms.filter((atom) => group.atoms.includes(atom.id));
      if (!members.length) continue;
      const x = Math.max(...members.map((atom) => atom.x)) + 14;
      const y = Math.min(...members.map((atom) => atom.y)) - 14;
      this.ctx.fillText(group.field ? `${group.field}: ${group.label}` : group.label, x * state.zoom + state.offset.x, y * state.zoom + state.offset.y);
    }
    this.ctx.restore();
  }

  drawGuides(guides: { x?: number; y?: number }, state: Pick<CanvasState, 'offset' | 'zoom'>) {
    if (guides.x === undefined && guides.y === undefined) return;
    const { width, height } = this.ctx.canvas;
    this.ctx.save();
    this.ctx.strokeStyle = '#4d8dff';
    this.ctx.lineWidth = 1;
    this.ctx.setLineDash([4, 4]);
    this.ctx.beginPath();
    if (guides.x !== undefined) {
      const x = guides.x * state.zoom + state.offset.x;
      this.ctx.moveTo(x, 0);
      this.ctx.lineTo(x, height);
    }
    if (guides.y !== undefined) {
      const y = guides.y * state.zoom + state.offset.y;
      this.ctx.moveTo(0, y);
      this.ctx.lineTo(width, y);
    }
    this.ctx.stroke();
    this.ctx.restore();
  }

  private drawDocumentGraphics(
    molecule: MoleculeDto,
    state: Pick<CanvasState, 'offset' | 'zoom'>,
    theme: 'dark' | 'light'
  ) {
    const drawing = molecule.drawing;
    if (!drawing) return;
    const point = (x: number, y: number): [number, number] => [x * state.zoom + state.offset.x, y * state.zoom + state.offset.y];
    const length = bondLengthOf(molecule);
    this.ctx.save();
    this.ctx.lineWidth = bondLineWidth(state.zoom);
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'alphabetic';
    for (const item of itemsOf(drawing)) {
      const color = item.selected ? COLORS[theme].selected : COLORS[theme].bond;
      this.ctx.strokeStyle = color;
      this.ctx.fillStyle = color;
      const { lines, polygons, texts, paths } = itemPrimitives(item, length);
      for (const path of paths) {
        this.ctx.save();
        if (!item.selected && path.color) this.ctx.strokeStyle = this.ctx.fillStyle = path.color;
        if (path.dashed) this.ctx.setLineDash([6 * state.zoom, 4 * state.zoom]);
        if (path.bold) this.ctx.lineWidth = bondLineWidth(state.zoom) * 3;
        this.ctx.beginPath();
        path.points.forEach(([x, y], i) => this.ctx[i ? 'lineTo' : 'moveTo'](...point(x, y)));
        if (path.closed) this.ctx.closePath();
        if (path.fill) {
          this.ctx.globalAlpha = path.fill;
          this.ctx.fill();
          this.ctx.globalAlpha = 1;
        }
        this.ctx.stroke();
        this.ctx.restore();
      }
      this.ctx.beginPath();
      for (const [x1, y1, x2, y2] of lines) {
        this.ctx.moveTo(...point(x1, y1));
        this.ctx.lineTo(...point(x2, y2));
      }
      this.ctx.stroke();
      for (const corners of polygons) {
        this.ctx.beginPath();
        corners.forEach(([x, y], i) => this.ctx[i ? 'lineTo' : 'moveTo'](...point(x, y)));
        this.ctx.closePath();
        this.ctx.fill();
      }
      for (const text of texts) {
        if (!text.spans) {
          this.ctx.font = `${text.size * state.zoom}px Arial`;
          this.ctx.fillText(text.text, ...point(text.x, text.y));
          continue;
        }
        const [left, y] = point(text.x, text.y);
        let x = left;
        for (const span of text.spans) {
          const face = span.face ?? 0;
          const script = (face & 96) === 32 ? 'sub' : (face & 96) === 64 ? 'sup' : null;
          const size = (span.size ?? text.size) * state.zoom * (script ? 0.7 : 1);
          const shift = script === 'sub' ? size * 0.3 : script === 'sup' ? -size * 0.55 : 0;
          this.ctx.fillStyle = !item.selected && span.color ? span.color : color;
          this.ctx.font = `${face & 2 ? 'italic ' : ''}${face & 1 ? 'bold ' : ''}${size}px Arial`;
          this.ctx.fillText(span.text, x, y + shift);
          const width = this.ctx.measureText(span.text).width;
          if (face & 4) this.ctx.fillRect(x, y + shift + size * 0.12, width, Math.max(1, size * 0.06));
          x += width;
        }
      }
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
      } else if (bond.style) {
        this.drawStyledBond(x1, y1, x2, y2, zoom, bond.style);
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

  private drawStyledBond(x1: number, y1: number, x2: number, y2: number, zoom: number, style: NonNullable<BondDto['style']>) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
    this.ctx.save();
    this.ctx.beginPath();
    if (style === 'bold') this.ctx.lineWidth *= 3;
    if (style === 'dashed') this.ctx.setLineDash([5 * zoom, 4 * zoom]);
    this.ctx.moveTo(x1, y1);
    if (style === 'wavy') {
      // Half waves of about a third of a bond's width each, to alternate sides.
      const count = Math.max(4, Math.round(length / (6 * zoom)));
      for (let i = 1; i <= count; i++) {
        const middle = (i - 0.5) / count;
        const side = (i % 2 ? 1 : -1) * 4 * zoom;
        this.ctx.quadraticCurveTo(x1 + (x2 - x1) * middle - uy * side, y1 + (y2 - y1) * middle + ux * side, x1 + (x2 - x1) * (i / count), y1 + (y2 - y1) * (i / count));
      }
    } else {
      this.ctx.lineTo(x2, y2);
    }
    this.ctx.stroke();
    if (style === 'dative') {
      // The head stops short of the atom the pair is given to, clear of its label.
      const [tx, ty] = [x2 - ux * 8 * zoom, y2 - uy * 8 * zoom];
      this.ctx.fillStyle = this.ctx.strokeStyle;
      this.ctx.beginPath();
      this.ctx.moveTo(tx, ty);
      this.ctx.lineTo(tx - ux * 9 * zoom - uy * 4.5 * zoom, ty - uy * 9 * zoom + ux * 4.5 * zoom);
      this.ctx.lineTo(tx - ux * 9 * zoom + uy * 4.5 * zoom, ty - uy * 9 * zoom - ux * 4.5 * zoom);
      this.ctx.closePath();
      this.ctx.fill();
    }
    this.ctx.restore();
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
      this.ctx.fillStyle = atom.color ?? ELEMENT_LABEL_COLORS[options.theme][atom.element] ?? colors.atomLabel;
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(label, x, y);
    }

    const markerColor = atom.color ?? ELEMENT_LABEL_COLORS[options.theme][atom.element] ?? colors.atomLabel;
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
    drawMechanismArrows(this.ctx, molecule, arrows, state, options);
  }

  drawReactionScheme(
    scheme: ReactionSchemeContext,
    layout: SchemeLayout,
    options: RenderOptions & { selectedStepIndex?: number; hoveredStepIndex?: number }
  ) {
    drawReactionScheme(this.ctx, (molecule, state, o) => this.drawMolecule(molecule, state, o), scheme, layout, options);
  }
}
