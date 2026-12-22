/**
 * @jest-environment node
 *
 * The depiction used for SVG, PNG and PDF figures.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
const anthranilic = () => wasm.parse_any('OC(=O)c1ccccc1N');

it('draws no dashed aromatic lines and no discs behind atoms', () => {
  for (const svg of [wasm.to_svg(anthranilic()), wasm.to_svg_acs(anthranilic())]) {
    expect(svg).not.toContain('stroke-dasharray');
    expect(svg).not.toContain('<circle');
  }
});

it('sizes an ACS figure so that a bond prints at 14.4 pt with 0.6 pt lines and 10 pt labels', () => {
  const svg: string = wasm.to_svg_acs(anthranilic());
  const width = Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)![1]);
  const viewWidth = Number(/viewBox="\S+ \S+ ([\d.]+)/.exec(svg)![1]);
  const pointsPerUnit = (width / viewWidth) * 0.75;
  const line = /<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/.exec(svg)!.slice(1).map(Number);
  expect(Math.hypot(line[2] - line[0], line[3] - line[1]) * pointsPerUnit).toBeCloseTo(14.4, 0);
  expect(12 * pointsPerUnit).toBeCloseTo(10, 1);
  expect(Number(/stroke-width="([\d.]+)"/.exec(svg)![1]) * pointsPerUnit).toBeCloseTo(0.6, 1);
  expect(svg).not.toMatch(/fill="#(?!000000)[0-9A-Fa-f]{6}"/);
});
