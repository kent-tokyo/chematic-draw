import { elementalLine, formatFormula, hrmsLine, ions, MassAnalysis } from '../renderer/lib/massReport';

const aspirin: MassAnalysis = {
  formula: 'C9H8O4', charge: 0, molecular_weight: 180.159, exact_mass: 180.042259, isotopes: [],
  elements: [
    { symbol: 'C', count: 9, percent: 60.0 },
    { symbol: 'H', count: 8, percent: 4.476 },
    { symbol: 'O', count: 4, percent: 35.52 },
  ],
};

describe('mass report', () => {
  it('writes the ions and lines a paper reports', () => {
    expect(ions(aspirin).map(hrmsLine)).toEqual([
      'HRMS (ESI) m/z: [M+H]+ calcd for C9H9O4 181.0495',
      'HRMS (ESI) m/z: [M+Na]+ calcd for C9H8NaO4 203.0315',
      'HRMS (ESI) m/z: [M-H]- calcd for C9H7O4 179.0350',
    ]);
    expect(elementalLine(aspirin)).toBe('Anal. Calcd for C9H8O4: C, 60.00; H, 4.48.');
  });

  it('reports a charged drawing as drawn and orders formulas without carbon alphabetically', () => {
    const [anion] = ions({ ...aspirin, charge: -1 });
    expect(anion).toMatchObject({ label: '[M]-', formula: 'C9H8O4' });
    // The extra electron weighs 0.00055.
    expect(anion.mz).toBeCloseTo(180.042808, 6);
    expect(formatFormula(new Map([['O', 4], ['H', 2], ['S', 1]]))).toBe('H2O4S');
  });
});
