/** Atomic symbols shared by CDXML import, export, and rich-document patching. */
const ELEMENT_SYMBOLS = [
  '', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne',
  'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca',
  'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn',
  'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Y', 'Zr',
  'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn',
  'Sb', 'Te', 'I', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd',
  'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb',
  'Lu', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg',
  'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn', 'Fr', 'Ra', 'Ac', 'Th',
  'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm',
  'Md', 'No', 'Lr', 'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds',
  'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og',
] as const;

export const ELEMENTS_BY_ATOMIC_NUMBER: Readonly<Record<number, string>> = Object.fromEntries(
  Array.from(ELEMENT_SYMBOLS.entries())
    .filter(([atomicNumber, symbol]) => atomicNumber > 0 && symbol.length > 0)
    .map(([atomicNumber, symbol]) => [atomicNumber, symbol]),
);

export const ATOMIC_NUMBERS_BY_ELEMENT: Readonly<Record<string, number>> = Object.fromEntries(
  Array.from(ELEMENT_SYMBOLS.entries())
    .filter(([atomicNumber, symbol]) => atomicNumber > 0 && symbol.length > 0)
    .map(([atomicNumber, symbol]) => [symbol, atomicNumber]),
);

/** Elements whose missing hydrogens the engine and CDXML readers infer from the valence. */
export const IMPLICIT_HYDROGEN_ELEMENTS: ReadonlySet<string> = new Set(['B', 'C', 'N', 'O', 'F', 'P', 'S', 'Cl', 'Br', 'I']);
