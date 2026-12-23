import { CanvasRenderer } from '../renderer/components/canvas/CanvasRenderer';

describe('CanvasRenderer grid', () => {
  it('covers the complete canvas after a centered document applies a large offset', () => {
    const segments: Array<{ from: [number, number]; to: [number, number] }> = [];
    let from: [number, number] = [0, 0];
    const context = {
      beginPath: jest.fn(),
      moveTo: jest.fn((x: number, y: number) => { from = [x, y]; }),
      lineTo: jest.fn((x: number, y: number) => { segments.push({ from, to: [x, y] }); }),
      stroke: jest.fn(),
      strokeStyle: '',
      lineWidth: 0,
    } as unknown as CanvasRenderingContext2D;

    new CanvasRenderer(context, 1000, 600).drawGrid({ offset: { x: 528, y: 346 }, zoom: 1 }, 'dark');

    const vertical = segments.filter(({ from: start, to: end }) => start[1] === 0 && end[1] === 600);
    const horizontal = segments.filter(({ from: start, to: end }) => start[0] === 0 && end[0] === 1000);
    expect(vertical.at(-1)?.from[0]).toBeGreaterThan(950);
    expect(horizontal.at(-1)?.from[1]).toBeGreaterThan(550);
  });
});

describe('CanvasRenderer stereo bonds and labels', () => {
  function recordingContext() {
    const strokes: number[] = [];
    let segments = 0;
    const texts: Array<{ text: string; fill: string }> = [];
    const context = {
      beginPath: jest.fn(() => { segments = 0; }),
      moveTo: jest.fn(() => { segments += 1; }),
      lineTo: jest.fn(),
      stroke: jest.fn(() => { strokes.push(segments); }),
      fill: jest.fn(),
      arc: jest.fn(),
      closePath: jest.fn(),
      fillRect: jest.fn(),
      setLineDash: jest.fn(),
      measureText: jest.fn((text: string) => ({ width: text.length * 8 })),
      fillText: jest.fn((text: string) => { texts.push({ text, fill: String(context.fillStyle) }); }),
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 0,
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D & { fillStyle: string };
    return { context, strokes, texts };
  }

  const atoms = [
    { id: 1, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0, display_label: '' },
    { id: 2, element: 'O', x: 40, y: 0, charge: 0, atom_map: 0, display_label: 'OH' },
  ];

  it('draws a hashed bond as rungs, not under a solid line', () => {
    const { context, strokes } = recordingContext();
    new CanvasRenderer(context, 400, 300).drawMolecule(
      { atoms, bonds: [{ id: 3, from: 1, to: 2, order: 1, stereo: 2 }] },
      { offset: { x: 0, y: 0 }, zoom: 1 },
      { theme: 'dark' },
    );
    // One stroke holding many rung segments, and no single-segment stroke.
    expect(strokes).toHaveLength(1);
    expect(strokes[0]).toBeGreaterThanOrEqual(3);
  });

  it('draws labels in a colour readable on the dark canvas and hides skeletal carbons', () => {
    const { context, texts } = recordingContext();
    new CanvasRenderer(context, 400, 300).drawMolecule(
      { atoms, bonds: [{ id: 3, from: 1, to: 2, order: 1, stereo: 0 }] },
      { offset: { x: 0, y: 0 }, zoom: 1 },
      { theme: 'dark' },
    );
    expect(texts.map((t) => t.text)).toEqual(['OH']);
    expect(texts[0].fill.toLowerCase()).not.toBe('#000000');
  });

  it('skips what lies outside the canvas but keeps bonds that cross it', () => {
    const { context, strokes, texts } = recordingContext();
    const far = (id: number, x: number) => ({ id, element: 'N', x, y: 0, charge: 0, atom_map: 0, display_label: 'N' });
    new CanvasRenderer(context, 400, 300).drawMolecule(
      { atoms: [far(1, -5000), far(2, 5000), far(3, 9000), far(4, 9040)], bonds: [{ id: 5, from: 1, to: 2, order: 1, stereo: 0 }, { id: 6, from: 3, to: 4, order: 1, stereo: 0 }] },
      { offset: { x: 200, y: 150 }, zoom: 1 },
      { theme: 'dark' },
    );
    expect(strokes).toHaveLength(1);
    expect(texts).toEqual([]);
  });
});
