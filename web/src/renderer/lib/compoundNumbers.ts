/**
 * Bold numbers under each separate structure, in reading order: the way
 * compounds are numbered in a paper.
 */
import type { DrawingText } from '../../../../packages/chematic-contract/src/index';
import type { MoleculeDto } from '../store/types';
import { bondLengthOf } from './drawing';
import { PAGE_TEXT_SIZE, textWidth } from './pageObjects';

/** A bold number on its own: what this puts there, also after a save as CDXML. */
const isNumber = (text: DrawingText) => /^\d+$/.test(text.text) && text.runs?.length === 1 && ((text.runs[0].face ?? 0) & 1) === 1;

/** The atoms of each separate structure. */
function components(molecule: MoleculeDto): MoleculeDto['atoms'][] {
  const parent = new Map(molecule.atoms.map((atom) => [atom.id, atom.id]));
  const root = (id: number): number => {
    let at = id;
    while (parent.get(at) !== at) {
      parent.set(at, parent.get(parent.get(at)!)!);
      at = parent.get(at)!;
    }
    return at;
  };
  for (const bond of molecule.bonds) {
    if (parent.has(bond.from) && parent.has(bond.to)) parent.set(root(bond.from), root(bond.to));
  }
  const groups = new Map<number, MoleculeDto['atoms']>();
  for (const atom of molecule.atoms) {
    const key = root(atom.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(atom);
  }
  return [...groups.values()];
}

/** Numbers every structure again from 1, replacing the numbers put before. */
export function numberCompounds(molecule: MoleculeDto): MoleculeDto {
  const boxes = components(molecule).map((atoms) => {
    const xs = atoms.map((atom) => atom.x);
    const ys = atoms.map((atom) => atom.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  });
  // Structures whose heights overlap are on one row, read left to right.
  const rows: (typeof boxes)[] = [];
  for (const box of [...boxes].sort((a, b) => a.top - b.top)) {
    const row = rows.find((items) => items.some((item) => box.top <= item.bottom && box.bottom >= item.top));
    if (row) row.push(box);
    else rows.push([box]);
  }
  const ordered = rows.flatMap((row) => row.sort((a, b) => a.left - b.left));
  const gap = bondLengthOf(molecule) * 0.5 + PAGE_TEXT_SIZE;
  const drawing = molecule.drawing ?? { texts: [], arrows: [], brackets: [] };
  const kept = drawing.texts.filter((text) => !isNumber(text));
  const taken = new Set(kept.map((text) => text.id));
  const numbers = ordered.map((box, i): DrawingText => {
    const text = String(i + 1);
    let id = `compound-${i + 1}`;
    while (taken.has(id)) id += 'n';
    return { id, x: (box.left + box.right) / 2 - textWidth(text) / 2, y: box.bottom + gap, text, runs: [{ text, face: 1 }] };
  });
  return { ...molecule, drawing: { ...drawing, texts: [...kept, ...numbers] } };
}
