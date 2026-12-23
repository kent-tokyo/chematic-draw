/**
 * @jest-environment jsdom
 */
import { renderSchemeFigure } from '../renderer/lib/schemeFigure';
import { svgToPdf } from '../renderer/lib/svgToPdf';
import type { MoleculeDto, ReactionSchemeContext } from '../renderer/store/types';

const molecule: MoleculeDto = { atoms: [], bonds: [] };
const render = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -10 40 20"><rect x="-10" y="-10" width="40" height="20" fill="white"/><line x1="0" y1="0" x2="14.4" y2="0" stroke="black" stroke-width="1"/></svg>`;

const scheme: ReactionSchemeContext = {
  id: 's', title: 'Esterification', description: '', currentStepIndex: 0, viewMode: 'scheme',
  steps: [{
    id: '1', reactants: [molecule, molecule], products: [molecule], agents: [molecule], arrows: [],
    reactantCoefficients: [2, 1], mechanismType: 'sn2', arrowType: 'equilibrium',
    conditions: { catalyst: 'H2SO4', solvent: 'toluene', temperature: 'reflux', time: '4 h', yield: 87 },
  }],
};

const lines = (svg: string) => [...svg.matchAll(/<line x1="([\d.]+)"[^>]*? x2="([\d.]+)"[^>]*?stroke-width="([\d.]+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe('journal reaction figure', () => {
  const svg = renderSchemeFigure(scheme, render);

  it('shows coefficients, plus signs, reagents and conditions', () => {
    for (const label of ['Esterification', '>2<', '>+<', 'H₂SO₄', 'toluene, reflux, 4 h', '87%']) expect(svg).toContain(label);
    expect(svg).not.toContain('Atom Mapping Legend');
    expect(svg).not.toContain('transform=');
  });

  it('draws bonds at the ACS length of 14.4 pt', () => {
    // 14.4 pt is 19.2 px; agents are drawn at three quarters.
    const bondLengths = lines(svg).map(([x1, x2]) => Math.round((x2! - x1!) * 10) / 10);
    expect(bondLengths.filter((length) => length === 19.2)).toHaveLength(3);
    expect(bondLengths.filter((length) => length === 14.4)).toHaveLength(1);
  });

  it('fits a fixed page and converts to PDF', () => {
    const page = renderSchemeFigure(scheme, render, { pageSize: { width: 200, height: 300 } });
    expect(page).toContain('width="200" height="300"');
    expect(String.fromCharCode(...svgToPdf(page).slice(0, 8))).toBe('%PDF-1.4');
  });
});
