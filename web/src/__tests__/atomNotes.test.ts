import { atomNotes } from '../renderer/lib/atomNotes';

const atom = (id: number, x: number, y: number) => ({ id, element: 'C', x, y, charge: 0, atom_map: 0 });
const bond = (id: number, from: number, to: number, order = 1) => ({ id, from, to, order, stereo: 0 });

describe('atomNotes', () => {
  const butene = {
    atoms: [atom(1, 0, 40), atom(2, 40, 20), atom(3, 80, 20), atom(4, 120, 40)],
    bonds: [bond(1, 1, 2), bond(2, 2, 3, 2), bond(3, 3, 4)],
  };

  it('numbers atoms on their open side', () => {
    const notes = atomNotes(butene, true, []);
    expect(notes.map((note) => note.text)).toEqual(['1', '2', '3', '4']);
    expect(notes[0].x).toBeLessThan(0);
    expect(notes[1].y).toBeLessThan(20);
  });

  it('puts E/Z beside the double bond and R/S beside its atom', () => {
    const [ez] = atomNotes(butene, false, [{ atom_id: 2, code: 'Z' }]);
    expect(ez).toMatchObject({ x: 60, text: '(Z)' });
    expect(ez.y).toBeGreaterThan(20);
    expect(atomNotes(butene, false, [{ atom_id: 4, code: 'R' }])[0].x).toBeGreaterThan(120);
    expect(atomNotes(butene, false, [])).toEqual([]);
  });
});
