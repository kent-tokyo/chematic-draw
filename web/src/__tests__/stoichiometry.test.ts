import { amounts, componentsFromCanvas, figures, MAX_COMPONENTS, referenceAmount } from '../renderer/lib/stoichiometry';

const atom = (id: number, x: number, y: number, element = 'C', charge = 0) => ({ id, element, x, y, charge, atom_map: 0 });

describe('stoichiometry', () => {
  it('splits the canvas at the reaction arrow and keeps a salt as one reagent', () => {
    const molecule = {
      atoms: [atom(1, 0, 0), atom(2, 40, 0), atom(3, 150, -40, 'Na', 1), atom(4, 175, -40, 'O', -1), atom(5, 320, 0), atom(6, 360, 0)],
      bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 0 }, { id: 2, from: 5, to: 6, order: 1, stereo: 0 }],
      drawing: { texts: [], brackets: [], arrows: [{ id: 'a', x1: 80, y1: 0, x2: 280, y2: 0, kind: 'forward' as const }] },
    };
    const components = componentsFromCanvas(molecule)!;
    expect(components.map((item) => [item.role, item.molecule.atoms.map((a) => a.id)])).toEqual([
      ['reactant', [1, 2]], ['agent', [3, 4]], ['product', [5, 6]],
    ]);
    expect(componentsFromCanvas({ atoms: molecule.atoms, bonds: molecule.bonds })).toBeNull();
  });

  it('matches a hand calculation: salicylic acid to aspirin', () => {
    // 1.00 g salicylic acid (138.12) = 7.240 mmol; 3 equiv Ac2O (102.09, 1.08 g/mL);
    // aspirin (180.16) theory 1304 mg, so 1.10 g is 84.3%.
    const reference = referenceAmount('1000', 'mg', 138.12)!;
    expect(figures(reference)).toBe('7.24');
    const anhydride = amounts(reference, 102.09, { equivalents: '3', density: '1.08', actualMass: '' });
    expect(figures(anhydride.mass)).toBe('2217');
    expect(figures(anhydride.volume)).toBe('2053');
    const aspirin = amounts(reference, 180.16, { equivalents: '', density: '', actualMass: '1100' });
    expect(figures(aspirin.mass)).toBe('1304');
    expect(aspirin.yield!.toFixed(1)).toBe('84.3');
    expect(referenceAmount('', 'mg', 100)).toBeNull();
  });
});

describe('a drawing of very many pieces', () => {
  it('is split in linear time and is over the table limit', () => {
    const atoms = Array.from({ length: 20_000 }, (_, i) => atom(i, (i % 100) * 200, Math.floor(i / 100) * 200));
    const start = performance.now();
    const components = componentsFromCanvas({
      atoms, bonds: [],
      drawing: { texts: [], brackets: [], arrows: [{ id: 'a', x1: 80, y1: 0, x2: 280, y2: 0, kind: 'forward' as const }] },
    })!;
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(components.length).toBeGreaterThan(MAX_COMPONENTS);
  });
});
