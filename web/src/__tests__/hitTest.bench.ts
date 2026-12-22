import { hitTestAtom, hitTestBond } from '../renderer/lib/geometry';

const view = { offset: { x: 0, y: 0 }, zoom: 1 };

function grid(count: number) {
  const atoms = Array.from({ length: count }, (_, id) => ({
    id, element: 'C', x: (id % 100) * 60, y: Math.floor(id / 100) * 60, charge: 0, atom_map: 0,
  }));
  const bonds = atoms.slice(1).map((atom, id) => ({ id, from: id, to: atom.id, order: 1, stereo: 0 }));
  return { atoms, bonds };
}

function medianMicros(run: () => void): number {
  for (let i = 0; i < 2000; i += 1) run();
  const batches = Array.from({ length: 21 }, () => {
    const start = performance.now();
    for (let i = 0; i < 200; i += 1) run();
    return ((performance.now() - start) * 1000) / 200;
  });
  return batches.sort((a, b) => a - b)[10];
}

describe('hit test speed', () => {
  // Limits are loose on purpose: shared CI runners are slow and noisy.
  it.each([[1000, 500], [5000, 2500]])('%i atoms: a miss stays under %i µs', (count, limit) => {
    const mol = grid(count);
    const atom = medianMicros(() => { hitTestAtom(mol, -500, -500, view); });
    const bond = medianMicros(() => { hitTestBond(mol, -500, -500, view); });
    process.stdout.write(`hit test ${count} atoms: atom ${atom.toFixed(2)} µs, bond ${bond.toFixed(2)} µs\n`);
    expect(atom).toBeLessThan(limit);
    expect(bond).toBeLessThan(limit);
  });
});
