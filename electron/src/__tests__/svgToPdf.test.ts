import { parseColor, splitScripts, svgToPdf } from '../../../web/src/renderer/lib/svgToPdf';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="144" viewBox="-20.00 -89.28 220.00 143.92">
  <rect x="-20.00" y="-89.28" width="220.00" height="143.92" fill="white"/>
  <circle cx="60.00" cy="34.64" r="16" fill="#3050F8" opacity="0.5"/>
  <line x1="40.00" y1="-0.00" x2="60.00" y2="34.64" stroke="black" stroke-width="1.5" fill="none"/>
  <g transform="translate(5,5)"><polygon points="0,0 10,0 5,8" fill="#000"/></g>
  <text x="60.00" y="34.64" font-family="sans-serif" font-size="12" text-anchor="middle" dominant-baseline="central" fill="#3050F8">NH₂</text>
  <text x="180.00" y="-0.00" font-family="sans-serif" font-size="12" text-anchor="middle" dominant-baseline="central" fill="#000000">Na⁺ (x)</text>
</svg>`;

const decode = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

describe('svgToPdf', () => {
  const pdf = decode(svgToPdf(SVG));

  it('writes a one-page PDF sized like the SVG (px -> pt)', () => {
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf).toContain('/MediaBox [0 0 165 108]');
    expect(pdf).toContain('/BaseFont /Helvetica');
  });

  it('keeps labels as text with sub/superscripts and escapes parentheses', () => {
    expect(pdf).toContain('(NH) Tj');
    expect(pdf).toContain('(2) Tj');
    expect(pdf).toContain('(Na) Tj');
    expect(pdf).toContain('(+) Tj');
    expect(pdf).toContain('( \\(x\\)) Tj');
  });

  it('draws vector shapes and transparency', () => {
    expect(pdf).toMatch(/ l\nS\nQ/); // stroked bond line
    expect(pdf).toMatch(/ c h\nf\nQ/); // filled circle
    expect(pdf).toContain('/ca 0.5');
    expect(pdf).toMatch(/ h\nf\nQ/); // polygon
  });

  it('has a cross-reference table whose offsets point at each object', () => {
    const xrefAt = Number(/startxref\n(\d+)/.exec(pdf)![1]);
    expect(pdf.slice(xrefAt, xrefAt + 4)).toBe('xref');
    const offsets = [...pdf.slice(xrefAt).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(6);
    offsets.forEach((offset, i) => expect(pdf.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
    const length = Number(/\/Length (\d+) >>\nstream\n/.exec(pdf)![1]);
    const start = pdf.indexOf('stream\n') + 'stream\n'.length;
    expect(pdf.slice(start + length, start + length + '\nendstream'.length)).toBe('\nendstream');
  });

  it('rejects non-SVG input', () => {
    expect(() => svgToPdf('<html></html>')).toThrow('Not an SVG document');
  });
});

describe('svgToPdf helpers', () => {
  it('parses hex, short hex, rgb() and named colours', () => {
    expect(parseColor('#ff0000')).toEqual([1, 0, 0]);
    expect(parseColor('#fff')).toEqual([1, 1, 1]);
    expect(parseColor('rgb(0, 0, 255)')).toEqual([0, 0, 1]);
    expect(parseColor('black')).toEqual([0, 0, 0]);
    expect(parseColor('none')).toBeNull();
  });

  it('splits unicode sub/superscripts into runs', () => {
    expect(splitScripts('CH₃')).toEqual([{ text: 'CH', shift: 'base' }, { text: '3', shift: 'sub' }]);
    expect(splitScripts('O⁻')).toEqual([{ text: 'O', shift: 'base' }, { text: '-', shift: 'sup' }]);
  });
});
