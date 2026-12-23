/**
 * A reaction scheme as it is printed in a paper: the molecules of each step
 * with plus signs and coefficients, and the arrow with reagents above and
 * conditions below. Coordinates are written out in full (no transforms), so
 * the SVG also converts to PDF.
 */
import type { MechanismStep, MoleculeDto, ReactionSchemeContext } from '../store/types';

/** Depiction of one molecule as SVG, with coordinates in points. */
export type RenderMolecule = (molecule: MoleculeDto) => string;

interface Drawing { width: number; height: number; draw: (x: number, y: number) => string; }

const FONT = 'Arial, Helvetica, sans-serif';
const INK = '#000000';
const FONT_SIZE = 13.33;
const LINE_HEIGHT = 17;
const GAP = 12;
const ARROW_MIN = 90;
const AGENT_SCALE = 0.75;

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] ?? c));
const round = (value: number) => Number(value.toFixed(2));
// Average Arial advance, enough to reserve room around a label.
const textWidth = (value: string, size: number) => value.length * size * 0.56;

function text(x: number, y: number, value: string, size: number): string {
  return `<text x="${round(x)}" y="${round(y)}" font-family="${FONT}" font-size="${round(size)}" text-anchor="middle" dominant-baseline="central" fill="${INK}">${escapeXml(value)}</text>`;
}

/** Subscript the counts of formulas in reagent text, such as H2SO4 or CH2Cl2. */
function formulas(value: string): string {
  return value.replace(/[A-Za-z0-9()]+/g, (word) => (
    /^(?:[A-Z][a-z]?\d*|[()]\d*)+$/.test(word) && (/[A-Z].*[A-Z]/.test(word) || /^(?:H|N|O|F|Cl|Br|I)2$/.test(word))
      ? word.replace(/(?<=[A-Za-z)])\d+/g, (digits) => [...digits].map((digit) => '₀₁₂₃₄₅₆₇₈₉'[Number(digit)]).join(''))
      : word));
}

function line(x1: number, y1: number, x2: number, y2: number): string {
  return `<line x1="${round(x1)}" y1="${round(y1)}" x2="${round(x2)}" y2="${round(y2)}" stroke="${INK}" stroke-width="1.33"/>`;
}

/** Place a depiction at `factor` times its printed size, rewriting its coordinates. */
function embed(svg: string, factor: number): Drawing {
  const box = /viewBox="([^"]*)"/.exec(svg)?.[1]?.trim().split(/\s+/).map(Number) ?? [0, 0, 0, 0];
  const [minX = 0, minY = 0, width = 0, height = 0] = box;
  // The root's width is the printed size in CSS px of the viewBox.
  const printed = Number(/<svg\b[^>]*?\bwidth="([\d.]+)"/.exec(svg)?.[1] ?? width);
  const scale = width > 0 ? (printed / width) * factor : factor;
  // The first rectangle is the page background.
  const body = svg.replace(/^[\s\S]*?<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<rect\b[^>]*\/>/, '');
  return {
    width: width * scale,
    height: height * scale,
    draw: (x, y) => {
      const mapX = (value: number) => round((value - minX) * scale + x);
      const mapY = (value: number) => round((value - minY) * scale + y);
      return body.replace(/\b(x|x1|x2|cx|y|y1|y2|cy|width|height|r|font-size|stroke-width)="(-?[\d.]+)"/g, (_, name: string, raw: string) => {
        const value = Number(raw);
        if (['x', 'x1', 'x2', 'cx'].includes(name)) return `${name}="${mapX(value)}"`;
        if (['y', 'y1', 'y2', 'cy'].includes(name)) return `${name}="${mapY(value)}"`;
        return `${name}="${round(value * scale)}"`;
      }).replace(/\bpoints="([^"]*)"/g, (_, raw: string) => {
        const values = raw.trim().split(/[\s,]+/).map(Number);
        return `points="${values.map((value, index) => (index % 2 ? mapY(value) : mapX(value))).join(' ')}"`;
      });
    },
  };
}

/** Molecules side by side, joined by plus signs, each with its coefficient. */
function species(molecules: MoleculeDto[], coefficients: number[] | undefined, render: RenderMolecule): Drawing {
  const items = molecules.map((molecule, index) => {
    const drawing = embed(render(molecule), 1);
    const coefficient = coefficients?.[index];
    const prefix = coefficient !== undefined && coefficient !== 1 ? String(coefficient) : '';
    return { drawing, prefix, prefixWidth: prefix ? textWidth(prefix, FONT_SIZE) + 4 : 0 };
  });
  const plusWidth = 2 * GAP + FONT_SIZE;
  const height = Math.max(LINE_HEIGHT, ...items.map((item) => item.drawing.height));
  const width = items.reduce((sum, item) => sum + item.prefixWidth + item.drawing.width, 0) + plusWidth * Math.max(0, items.length - 1);
  return {
    width,
    height,
    draw: (x, y) => {
      let cursor = x;
      return items.map((item, index) => {
        let svg = '';
        if (index > 0) {
          svg += text(cursor + plusWidth / 2, y + height / 2, '+', FONT_SIZE * 1.2);
          cursor += plusWidth;
        }
        if (item.prefix) svg += text(cursor + item.prefixWidth / 2, y + height / 2, item.prefix, FONT_SIZE);
        cursor += item.prefixWidth;
        svg += item.drawing.draw(cursor, y + (height - item.drawing.height) / 2);
        cursor += item.drawing.width;
        return svg;
      }).join('');
    },
  };
}

function arrowSvg(type: MechanismStep['arrowType'], x1: number, x2: number, y: number): string {
  const head = (tip: number, direction: 1 | -1, atY: number) =>
    `<polygon points="${round(tip)},${round(atY)} ${round(tip - direction * 9)},${round(atY - 4)} ${round(tip - direction * 9)},${round(atY + 4)}" fill="${INK}"/>`;
  if (type === 'equilibrium') {
    return line(x1, y - 3, x2, y - 3) + head(x2, 1, y - 3) + line(x1, y + 3, x2, y + 3) + head(x1, -1, y + 3);
  }
  if (type === 'retro') {
    // The open double-shafted arrow of retrosynthesis.
    return line(x1, y - 3, x2 - 6, y - 3) + line(x1, y + 3, x2 - 6, y + 3) + line(x2 - 12, y - 9, x2, y) + line(x2 - 12, y + 9, x2, y);
  }
  if (type === 'double') return line(x1, y - 3, x2 - 6, y - 3) + line(x1, y + 3, x2 - 6, y + 3) + head(x2, 1, y);
  return line(x1, y, x2, y) + head(x2, 1, y);
}

function conditionLines(step: MechanismStep): { above: string[]; below: string[] } {
  const { catalyst, solvent, temperature, time, notes } = step.conditions ?? {};
  const yieldValue = step.conditions?.yield;
  return {
    above: [catalyst].filter((value): value is string => Boolean(value)).map(formulas),
    below: [
      [solvent && formulas(solvent), temperature, time].filter(Boolean).join(', '),
      yieldValue === undefined ? '' : `${yieldValue}%`,
      formulas(notes ?? ''),
    ].filter(Boolean),
  };
}

function stepRow(step: MechanismStep, render: RenderMolecule): Drawing {
  const reactants = species(step.reactants, step.reactantCoefficients, render);
  const products = species(step.products, step.productCoefficients, render);
  const agents = (step.agents ?? []).map((molecule) => embed(render(molecule), AGENT_SCALE));
  const { above, below } = conditionLines(step);
  const agentsWidth = agents.reduce((sum, agent) => sum + agent.width + GAP, -GAP);
  const agentsHeight = Math.max(0, ...agents.map((agent) => agent.height));
  const arrowWidth = Math.max(ARROW_MIN, agentsWidth + 2 * GAP, ...[...above, ...below].map((value) => textWidth(value, FONT_SIZE) + 2 * GAP));
  const upper = agentsHeight + above.length * LINE_HEIGHT + 10;
  const lower = below.length * LINE_HEIGHT + 10;
  const half = Math.max(reactants.height / 2, products.height / 2, upper, lower);
  return {
    width: reactants.width + products.width + arrowWidth + 4 * GAP,
    height: half * 2,
    draw: (x, y) => {
      const middle = y + half;
      const start = x + reactants.width + 2 * GAP;
      const centre = start + arrowWidth / 2;
      let svg = reactants.draw(x, middle - reactants.height / 2);
      svg += arrowSvg(step.arrowType, start, start + arrowWidth, middle);
      let agentX = centre - agentsWidth / 2;
      for (const agent of agents) {
        svg += agent.draw(agentX, middle - upper);
        agentX += agent.width + GAP;
      }
      above.forEach((value, index) => { svg += text(centre, middle - 10 - (above.length - index - 0.5) * LINE_HEIGHT, value, FONT_SIZE); });
      below.forEach((value, index) => { svg += text(centre, middle + 10 + (index + 0.5) * LINE_HEIGHT, value, FONT_SIZE); });
      return svg + products.draw(start + arrowWidth + 2 * GAP, middle - products.height / 2);
    },
  };
}

export interface SchemeFigureOptions { pageSize?: { width: number; height: number }; margin?: number; }

/** One row for each step, in the authored order. */
export function renderSchemeFigure(scheme: ReactionSchemeContext, render: RenderMolecule, options: SchemeFigureOptions = {}): string {
  const margin = options.margin ?? 24;
  const rows = scheme.steps.map((step) => stepRow(step, render));
  const titleHeight = scheme.title ? 30 : 0;
  const contentWidth = Math.max(textWidth(scheme.title ?? '', 16), ...rows.map((row) => row.width), ARROW_MIN);
  const contentHeight = titleHeight + rows.reduce((sum, row) => sum + row.height + 2 * GAP, -2 * GAP);
  const page = options.pageSize;
  const width = page?.width ?? round(contentWidth + 2 * margin);
  const height = page?.height ?? round(Math.max(contentHeight, 0) + 2 * margin);
  // Shrink to fit a fixed page; never enlarge past true size.
  const fit = page ? Math.min(1, (page.width - 2 * margin) / contentWidth, (page.height - 2 * margin) / contentHeight) : 1;

  let y = margin;
  let body = '';
  if (scheme.title) body += text(margin + contentWidth / 2, y + 10, scheme.title, 16);
  y += titleHeight;
  for (const row of rows) {
    body += row.draw(margin + (contentWidth - row.width) / 2, y);
    y += row.height + 2 * GAP;
  }
  const viewWidth = fit < 1 ? round(width / fit) : width;
  const viewHeight = fit < 1 ? round(height / fit) : height;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${viewWidth} ${viewHeight}">
<rect x="0" y="0" width="${viewWidth}" height="${viewHeight}" fill="#ffffff"/>
${body}
</svg>`;
}
