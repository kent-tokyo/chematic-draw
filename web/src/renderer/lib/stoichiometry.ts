/** The reagent table of a reaction: who takes part, and how much of each. */
import type { MoleculeDto } from '../store/types';
import { bondLengthOf } from './drawing';

export type Role = 'reactant' | 'agent' | 'product';

/** A reaction has a handful of reagents; a drawing with more pieces gets no table. */
export const MAX_COMPONENTS = 50;
export interface Component { role: Role; molecule: MoleculeDto; }
type Fragment = { molecule: MoleculeDto; charge: number; x: number; y: number; left: number; right: number; top: number; bottom: number };

function fragmentsOf(molecule: MoleculeDto): Fragment[] {
  const parent = new Map(molecule.atoms.map((atom) => [atom.id, atom.id]));
  const root = (id: number): number => {
    let at = id;
    while (parent.get(at) !== at) {
      parent.set(at, parent.get(parent.get(at)!)!);
      at = parent.get(at)!;
    }
    return at;
  };
  molecule.bonds.forEach((bond) => parent.set(root(bond.from), root(bond.to)));
  const groups = new Map<number, MoleculeDto>();
  molecule.atoms.forEach((atom) => {
    const key = root(atom.id);
    const group = groups.get(key);
    if (group) group.atoms.push(atom); else groups.set(key, { atoms: [atom], bonds: [] });
  });
  molecule.bonds.forEach((bond) => groups.get(root(bond.from))?.bonds.push(bond));
  return [...groups.values()].map(describe);
}

function describe(molecule: MoleculeDto): Fragment {
  const xs = molecule.atoms.map((atom) => atom.x);
  const ys = molecule.atoms.map((atom) => atom.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const charge = molecule.atoms.reduce((sum, atom) => sum + atom.charge, 0);
  return { molecule, charge, x: (left + right) / 2, y: (top + bottom) / 2, left, right, top, bottom };
}

/** Ions drawn side by side are one reagent: NaOH is not two rows. */
function joinIons(fragments: Fragment[], reach: number): Fragment[] {
  const result = [...fragments];
  const near = (a: Fragment, b: Fragment) =>
    Math.max(a.left - b.right, b.left - a.right, 0) <= reach && Math.max(a.top - b.bottom, b.top - a.bottom, 0) <= reach;
  for (let i = 0; i < result.length; i += 1) {
    for (let j = i + 1; j < result.length && result[i].charge !== 0; j += 1) {
      const [a, b] = [result[i], result[j]];
      if (a.charge * b.charge < 0 && near(a, b)) {
        result[i] = describe({ atoms: [...a.molecule.atoms, ...b.molecule.atoms], bonds: [...a.molecule.bonds, ...b.molecule.bonds] });
        result.splice(j, 1);
        j = i;
      }
    }
  }
  return result;
}

/**
 * Splits the canvas at its first reaction arrow: structures before the tail are
 * reactants, past the head are products, above or below the shaft are agents.
 * Returns null when nothing is drawn around an arrow.
 */
export function componentsFromCanvas(molecule: MoleculeDto): Component[] | null {
  const arrow = molecule.drawing?.arrows.find((item) => item.kind !== 'retro');
  if (!arrow || molecule.atoms.length === 0) return null;
  const dx = arrow.x2 - arrow.x1;
  const dy = arrow.y2 - arrow.y1;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return null;
  const order: Record<Role, number> = { reactant: 0, agent: 1, product: 2 };
  const fragments = fragmentsOf(molecule);
  // Pairing ions compares every pair, so it is skipped far beyond the table's size.
  const reagents = fragments.length > MAX_COMPONENTS * 4 ? fragments : joinIons(fragments, bondLengthOf(molecule) * 2);
  return reagents
    .map((fragment) => {
      const along = ((fragment.x - arrow.x1) * dx + (fragment.y - arrow.y1) * dy) / lengthSquared;
      const role: Role = along < 0 ? 'reactant' : along > 1 ? 'product' : 'agent';
      return { role, molecule: fragment.molecule, along };
    })
    .sort((a, b) => order[a.role] - order[b.role] || a.along - b.along)
    .map(({ role, molecule: part }) => ({ role, molecule: part }));
}

/** What the user typed for one row. */
export interface RowInput { equivalents: string; density: string; actualMass: string; purity?: string; concentration?: string; }
export interface Amounts { mmol: number | null; mass: number | null; volume: number | null; yield: number | null; }

const positive = (text: string): number | null => {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(value) && value > 0 ? value : null;
};

/** The fraction of a weighed mass that is the compound; blank means all of it. */
const fraction = (purity: string | undefined): number | null => {
  if (!purity?.trim()) return 1;
  const value = positive(purity);
  return value === null || value > 100 ? null : value / 100;
};

/**
 * mmol of the reference reagent from its mass in mg or from mmol.
 */
export function referenceAmount(value: string, unit: 'mg' | 'mmol', molecularWeight: number, purity?: string): number | null {
  const amount = positive(value);
  if (amount === null || !(molecularWeight > 0)) return null;
  if (unit === 'mmol') return amount;
  const pure = fraction(purity);
  return pure === null ? null : (amount * pure) / molecularWeight;
}

/**
 * mg = mmol × g/mol, ÷ purity for what is weighed; µL from a solution's
 * concentration, else from the density. A product's mass is its theoretical
 * yield, and the purity of what was isolated counts against its yield.
 */
export function amounts(reference: number | null, molecularWeight: number, row: RowInput, product = false): Amounts {
  const equivalents = positive(row.equivalents || '1');
  const pure = fraction(row.purity);
  if (reference === null || equivalents === null || pure === null) return { mmol: null, mass: null, volume: null, yield: null };
  const mmol = reference * equivalents;
  const theory = mmol * molecularWeight;
  const mass = product ? theory : theory / pure;
  const concentration = positive(row.concentration ?? '');
  const density = positive(row.density);
  const actual = positive(row.actualMass);
  return {
    mmol,
    mass,
    volume: concentration !== null ? (mmol / concentration) * 1000 : density === null ? null : mass / density,
    yield: actual === null ? null : (100 * actual * pure) / theory,
  };
}

/** Four significant figures, without exponent notation. */
export function figures(value: number | null): string {
  if (value === null) return '';
  return Math.abs(value) >= 1000 ? value.toFixed(0) : String(Number(value.toPrecision(4)));
}
