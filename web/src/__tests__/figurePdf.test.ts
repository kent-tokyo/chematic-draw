/**
 * @jest-environment node
 *
 * The embedding converter on the editor's own figure output.
 */
import * as fs from 'fs';
import * as path from 'path';

const font = (name: string, file: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, '../../node_modules/@expo-google-fonts', name, '400Regular', file)));

describe('figure PDF with embedded fonts', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const chem = require('../renderer/wasm/pkg-node/chem_wasm');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdf = require('../renderer/wasm/pdf-node/pdf_wasm');
  const arimo = font('arimo', 'Arimo_400Regular.ttf');
  const mplus = font('m-plus-1p', 'MPLUS1p_400Regular.ttf');
  const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');

  it('embeds the font for a structure figure', () => {
    const out = text(pdf.svg_to_pdf_embedded(chem.to_svg_acs(chem.parse_any('NCC(=O)[O-]')), arimo));
    expect(out.startsWith('%PDF-')).toBe(true);
    expect(out).toContain('/FontFile2');
  });

  it('refuses characters the font lacks, and draws Japanese with the second font', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="20"><text x="0" y="10" font-size="10">酢酸 H₂SO₄</text></svg>';
    expect(() => pdf.svg_to_pdf_embedded(svg, arimo)).toThrow(/酢酸/);
    expect(text(pdf.svg_to_pdf_embedded(svg, mplus))).toContain('/FontFile2');
  });
});
