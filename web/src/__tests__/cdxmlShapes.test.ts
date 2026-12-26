/**
 * @jest-environment node
 *
 * Formatted text, lines, boxes, ellipses, arcs and orbitals of ChemDraw files
 * come back the same after saving as CDXML.
 */
import * as fs from 'fs';
import * as path from 'path';
import { parseCdxmlDrawing } from '../renderer/lib/cdxmlDrawing';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import type { MoleculeDrawing } from '../../../packages/chematic-contract/src/index';

const corpus = path.join(__dirname, 'fixtures/chemdraw-cdxml');
const files = fs.readdirSync(corpus).filter((name) => name.endsWith('.cdxml'));

const round = (value: unknown): unknown => (typeof value === 'number' ? Math.round(value * 100) / 100 : value);
const shapesOf = (drawing: MoleculeDrawing) => (drawing.shapes ?? []).map((shape) => JSON.stringify(shape, (key, value) => (key === 'id' ? undefined : round(value)))).sort();
const textsOf = (drawing: MoleculeDrawing) => drawing.texts.map(({ text, runs }) => JSON.stringify({ text, runs })).sort();
const resaved = (drawing: MoleculeDrawing) => parseCdxmlDrawing(exportCdxml({ atoms: [], bonds: [], drawing }));

describe('shapes and formatted text of the ChemDraw corpus', () => {
  const drawings = files.map((name) => [name, parseCdxmlDrawing(fs.readFileSync(path.join(corpus, name), 'utf8'))] as const);

  it('is found', () => {
    const having = (test: (drawing: MoleculeDrawing) => boolean) => drawings.filter(([, drawing]) => test(drawing)).length;
    const kind = (name: string) => having((drawing) => (drawing.shapes ?? []).some((shape) => shape.kind === name));
    const counts = {
      text: having((drawing) => drawing.texts.some((text) => text.runs)),
      line: kind('line'), rectangle: kind('rectangle'), ellipse: kind('ellipse'), arc: kind('arc'), orbital: kind('orbital'),
    };
    process.stdout.write(`corpus shapes ${JSON.stringify(counts)}\n`);
    expect(counts.rectangle).toBe(8);
    expect(counts.orbital).toBe(5);
  });

  it.each(drawings)('%s', (_name, drawing) => {
    const again = resaved(drawing);
    expect(shapesOf(again)).toEqual(shapesOf(drawing));
    expect(textsOf(again)).toEqual(textsOf(drawing));
    expect(again.arrows).toHaveLength(drawing.arrows.length);
  });
});
