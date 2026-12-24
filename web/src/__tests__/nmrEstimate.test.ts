import { shiftLine, skippedReason, splittingText } from '../renderer/lib/nmrEstimate';

describe('NMR estimate', () => {
  it('writes the lines a chemist compares with a spectrum', () => {
    const signals = [{ atoms: [0], nuclei: 1, shift: 171.04, uncertainty: 3 }, { atoms: [1, 2], nuclei: 2, shift: 14.2, uncertainty: 2 }];
    expect(shiftLine('13C', signals)).toBe('13C NMR (estimated) δ 171.0, 14.2 (2C)');
    expect(shiftLine('1H', [{ atoms: [0], nuclei: 3, shift: 1.2, uncertainty: 0.2 }])).toBe('1H NMR (estimated) δ 1.20 (3H)');
    const triplet = { atoms: [0], nuclei: 3, shift: 1.2, uncertainty: 0.2, multiplicity: 't', couplings: [{ kind: 'vicinal', hydrogens: 2, j_min: 6, j_max: 8 }] };
    expect(shiftLine('1H', [triplet])).toBe('1H NMR (estimated) δ 1.20 (t, 3H)');
    expect(splittingText(triplet)).toBe('t, J 6-8 Hz');
    expect(splittingText({ ...triplet, multiplicity: 'm' })).toBe('m');
    expect(skippedReason('heteroatom_hydrogen', false)).toContain('solvent');
  });
});
