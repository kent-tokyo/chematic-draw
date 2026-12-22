import * as fs from 'fs';
import * as path from 'path';
import { parseCdxmlDrawing } from '../renderer/lib/cdxmlDrawing';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import type { MoleculeDrawing } from '../../../packages/chematic-contract/src/index';

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, 'fixtures', 'chemdraw-cdxml', name), 'utf8');
const shape = (d: MoleculeDrawing) => ({
  texts: d.texts.map(({ x, y, text }) => [x, y, text]),
  arrows: d.arrows.map(({ x1, y1, x2, y2, kind }) => [x1, y1, x2, y2, kind]),
  brackets: d.brackets.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]),
});

describe('CDXML page annotations', () => {
  it('reads ChemDraw page text but not labels inside structures or object tags', () => {
    const texts = parseCdxmlDrawing(fixture('rxn1.cdxml')).texts.map((t) => t.text);
    expect(texts).toContain('(I)');
    expect(texts).not.toContain('Rxn');
  });

  it('reads ChemDraw arrows once, not their superseded graphic too', () => {
    const source = fixture('chemdraw_template7.cdxml');
    const arrows = parseCdxmlDrawing(source).arrows;
    expect(arrows.length).toBeGreaterThan(0);
    expect(new Set(arrows.map((a) => [a.x1, a.y1, a.x2, a.y2].join())).size).toBe(arrows.length);
  });

  it('keeps every text and arrow of the corpus through save and reopen', () => {
    const dir = path.join(__dirname, 'fixtures', 'chemdraw-cdxml');
    let texts = 0;
    let arrows = 0;
    for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.cdxml'))) {
      const drawing = parseCdxmlDrawing(fixture(name));
      const saved = exportCdxml({ atoms: [], bonds: [], drawing });
      expect([name, shape(parseCdxmlDrawing(saved))]).toEqual([name, shape(drawing)]);
      texts += drawing.texts.length;
      arrows += drawing.arrows.length;
    }
    process.stdout.write(`corpus annotations: ${texts} texts, ${arrows} arrows\n`);
    expect(texts).toBeGreaterThan(0);
    expect(arrows).toBeGreaterThan(0);
  });

  it('keeps arrow kinds, brackets and special characters', () => {
    const drawing: MoleculeDrawing = {
      texts: [{ id: 't', x: 1, y: 2, text: 'A<B & "α"\nline 2' }],
      arrows: (['forward', 'equilibrium', 'retro'] as const).map((kind, i) => ({ id: kind, x1: 0, y1: i, x2: 9, y2: i, kind })),
      brackets: [{ id: 'b', x1: 1, y1: 2, x2: 3, y2: 4 }],
    };
    expect(shape(parseCdxmlDrawing(exportCdxml({ atoms: [], bonds: [], drawing })))).toEqual(shape(drawing));
  });
});
