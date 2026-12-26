/**
 * @jest-environment jsdom
 *
 * Shapes and formatted text are drawn in figures, and formatting applies to the
 * characters chosen.
 */
import * as path from 'path';
import { updateDrawingItem, addDrawingItem } from '../../../packages/chematic-contract/src/index';
import { pagePrimitives } from '../renderer/lib/pageObjects';
import { toggleStyle, setRunValue } from '../renderer/lib/textRuns';
import { svgToPdf } from '../renderer/lib/svgToPdf';
import type { MoleculeDto } from '../renderer/store/types';

// The WASM glue needs these, which jsdom leaves out.
Object.assign(global, { TextDecoder: require('util').TextDecoder, TextEncoder: require('util').TextEncoder }); // eslint-disable-line @typescript-eslint/no-require-imports

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));

const text = { id: 'text-1', x: 0, y: 0, text: 'trans-2-ene' };

describe('text formatting', () => {
  it('splits the text at the chosen characters and joins them again', () => {
    const italic = toggleStyle(text, 0, 5, 'italic')!;
    expect(italic).toEqual([{ text: 'trans', face: 2 }, { text: '-2-ene' }]);
    expect(toggleStyle({ ...text, runs: italic }, 0, 5, 'italic')).toBeUndefined();
    expect(setRunValue(text, 0, 0, 'color', '#d32f2f')).toEqual([{ text: text.text, color: '#d32f2f' }]);
  });

  it('keeps sub and superscript apart', () => {
    const sub = toggleStyle(text, 6, 7, 'sub')!;
    expect(toggleStyle({ ...text, runs: sub }, 6, 7, 'sup')![1]).toEqual({ text: '2', face: 64 });
  });
});

describe('figures', () => {
  const molecule = (): MoleculeDto => {
    let drawn = wasm.parse_any('CC') as MoleculeDto;
    drawn = addDrawingItem(drawn, 'shapes', { kind: 'rectangle', x1: -50, y1: -50, x2: 90, y2: 50, line: 'dashed', color: '#1a4fd6' });
    drawn = addDrawingItem(drawn, 'shapes', { kind: 'orbital', x1: 0, y1: 0, x2: 0, y2: -20, orbital: 'p' });
    drawn = addDrawingItem(drawn, 'texts', { x: 0, y: 70, text: 'trans-2-ene' });
    return updateDrawingItem(drawn, 'text-1', { runs: [{ text: 'trans', face: 2 }, { text: '-2-ene', face: 1 }] });
  };

  it.each(['to_svg', 'to_svg_acs'])('draw them in %s and in its PDF', (figure) => {
    const drawn = molecule();
    const svg: string = wasm[figure]({ ...drawn, page: pagePrimitives(drawn) });
    expect(svg).toContain('stroke="#1a4fd6"');
    expect(svg).toContain('stroke-dasharray');
    expect(svg.match(/<polygon/g)).toHaveLength(3);
    expect(svg).toMatch(/<tspan[^>]*font-style="italic"[^>]*>trans<\/tspan>/);
    const pdf = String.fromCharCode(...svgToPdf(svg));
    expect(pdf).toContain('/Helvetica-Oblique');
    expect(pdf).toContain('/Helvetica-Bold ');
    expect(pdf).toContain('(trans) Tj');
  });
});
