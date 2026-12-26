jest.unmock('../renderer/store/moleculeStore');
import { formulaText, mapSelected, pagePrimitives, selectDrawing, selectedPoints } from '../renderer/lib/pageObjects';
import { parseCdxmlDrawing, renderCdxmlDrawing } from '../renderer/lib/cdxmlDrawing';
import { moleculeForClipboard, duplicateMoleculeSelection } from '../renderer/lib/clipboard';
import { pasteInto, removeSelected } from '../renderer/lib/drawing';
import { useMoleculeStore } from '../renderer/store/moleculeStore';

const atom = (id: number, x: number) => ({ id, element: 'C', x, y: 0, charge: 0, atom_map: 0 });
const page = () => ({
  atoms: [atom(1, 0), atom(2, 40)],
  bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 0 }],
  drawing: {
    texts: [{ id: 't', x: 100, y: 0, text: 'heat\nreflux' }],
    arrows: [{ id: 'a', x1: 60, y1: 0, x2: 140, y2: 0, kind: 'forward' as const }],
    brackets: [{ id: 'b', x1: 0, y1: -20, x2: 40, y2: 20 }],
  },
});

describe('page objects', () => {
  it('move with the atoms; a bracket keeps upright when turned', () => {
    const all = selectDrawing({ ...page(), atoms: page().atoms.map((a) => ({ ...a, selected: true })) }, () => true);
    expect(selectedPoints(all)).toHaveLength(7);
    const turned = mapSelected(all, (p) => ({ x: -p.y, y: p.x }));
    expect(turned.drawing!.arrows[0]).toMatchObject({ x1: -0, y1: 60, x2: -0, y2: 140 });
    expect(turned.drawing!.brackets[0]).toMatchObject({ x1: -20, y1: 0, x2: 20, y2: 40 });
  });

  it('draws an arrow of each kind differently', () => {
    const shapes = (kind: 'forward' | 'equilibrium' | 'retro') => {
      const p = pagePrimitives({ atoms: [], bonds: [], drawing: { texts: [], brackets: [], arrows: [{ id: 'a', x1: 0, y1: 0, x2: 80, y2: 0, kind }] } })!;
      return [p.lines.length, p.polygons.length];
    };
    expect(shapes('forward')).toEqual([1, 1]);
    expect(shapes('equilibrium')).toEqual([2, 2]);
    expect(shapes('retro')).toEqual([4, 0]);
    expect(pagePrimitives(page())!.texts.map((t) => t.text)).toEqual(['heat', 'reflux']);
  });

  it('copy, paste and duplicate keep them', () => {
    const picked = selectDrawing(page(), (item) => item.id === 't');
    const copied = moleculeForClipboard(picked);
    expect(copied.atoms).toHaveLength(0);
    expect(copied.drawing!.texts).toHaveLength(1);
    expect(copied.drawing!.arrows).toHaveLength(0);
    const pasted = pasteInto(page(), copied);
    expect(pasted.drawing!.texts).toHaveLength(2);
    expect(pasted.drawing!.texts[1]).toMatchObject({ selected: true, x: 120 });
    const doubled = duplicateMoleculeSelection({ ...page(), atoms: page().atoms.map((a) => ({ ...a, selected: true })) })!;
    expect(doubled.drawing!.texts).toHaveLength(1);
  });

  it('are selected, nudged and removed through the store', () => {
    const store = useMoleculeStore.getState();
    store.setMolecule(page());
    store.selectAll();
    store.edit((molecule) => mapSelected(molecule, (point) => ({ x: point.x + 5, y: point.y })));
    expect(useMoleculeStore.getState().molecule.drawing!.texts[0].x).toBe(105);
    store.selectDrawingItem('a', false);
    expect(useMoleculeStore.getState().molecule.atoms.some((a) => a.selected)).toBe(false);
    store.edit(removeSelected);
    expect(useMoleculeStore.getState().molecule.drawing!.arrows).toHaveLength(0);
    expect(useMoleculeStore.getState().molecule.drawing!.texts).toHaveLength(1);
  });
});

describe('reaction arrows and formulas', () => {
  const arrow = (kind: 'forward' | 'resonance' | 'failed' | 'fishhook', extra = {}) =>
    ({ atoms: [], bonds: [], drawing: { texts: [], brackets: [], arrows: [{ id: 'a', x1: 0, y1: 0, x2: 80, y2: 0, kind, ...extra }] } });

  it('draws each kind with its own heads', () => {
    expect(pagePrimitives(arrow('resonance'))!.polygons).toHaveLength(2);
    expect(pagePrimitives(arrow('failed'))!.lines).toHaveLength(3);
    const hook = pagePrimitives(arrow('fishhook'))!.polygons[0];
    expect(Math.min(...hook.map(([, y]) => y))).toBeLessThan(0);
    expect(Math.max(...hook.map(([, y]) => y))).toBe(0);
  });

  it('bends from tail to head on a circle', () => {
    // A positive sweep turns clockwise on screen, so from left to right it passes above.
    const lines = pagePrimitives(arrow('forward', { sweep: 180 }))!.lines;
    expect(Math.min(...lines.map((line) => line[1]))).toBeCloseTo(-40, 0);
    for (const [x, y] of lines) expect(Math.hypot(x - 40, y)).toBeCloseTo(40);
  });

  it('keeps kinds and bends through CDXML', () => {
    const arrows = [
      { id: '1', x1: 0, y1: 0, x2: 80, y2: 0, kind: 'resonance' as const },
      { id: '2', x1: 0, y1: 20, x2: 80, y2: 20, kind: 'failed' as const },
      { id: '3', x1: 0, y1: 40, x2: 80, y2: 40, kind: 'fishhook' as const, sweep: -90, half: 'right' as const },
      { id: '4', x1: 0, y1: 60, x2: 80, y2: 60, kind: 'equilibrium' as const },
      { id: '5', x1: 0, y1: 80, x2: 80, y2: 80, kind: 'retro' as const },
    ];
    let id = 1;
    const xml = `<CDXML><page id="1">${renderCdxmlDrawing({ texts: [], brackets: [], arrows }, () => ++id).join('')}</page></CDXML>`;
    const read = parseCdxmlDrawing(xml).arrows.map(({ kind, sweep, half }) => ({ kind, sweep, half }));
    expect(read).toEqual(arrows.map((item) => ({ kind: item.kind, sweep: item.sweep, half: item.half })));
  });

  it('sets the counts of formulas low and leaves other numbers alone', () => {
    expect(formulaText('H2SO4, 80 °C, 2 h')).toBe('H₂SO₄, 80 °C, 2 h');
    expect(formulaText('Pd(PPh3)4 (5 mol%)')).toBe('Pd(PPh₃)₄ (5 mol%)');
    expect(formulaText('SN2 / Step2 / K2CO3')).toBe('SN2 / Step2 / K₂CO₃');
  });
});
