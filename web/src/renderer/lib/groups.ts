/**
 * Group abbreviations typed on an atom (Ph, OMe, Boc) are expanded into real
 * atoms, so every export and property sees the whole structure.
 */
import type { MoleculeDto } from '../store/types';
import { adjustEditedHydrogens } from '../../../../packages/chematic-contract/src/index';
import { ATOMIC_NUMBERS_BY_ELEMENT } from './chemicalElements';
import { bondLengthOf, sproutAngle, sproutBond } from './drawing';

/** SMILES of each group; the first atom is the one that bonds to the rest. */
export const GROUPS: Readonly<Record<string, string>> = {
  Me: 'C', Et: 'CC', Pr: 'CCC', nPr: 'CCC', iPr: 'C(C)C', Bu: 'CCCC', nBu: 'CCCC', iBu: 'CC(C)C', sBu: 'C(C)CC', tBu: 'C(C)(C)C',
  Cy: 'C1CCCCC1', Ph: 'c1ccccc1', Bn: 'Cc1ccccc1', PMB: 'Cc1ccc(OC)cc1', Vinyl: 'C=C', Allyl: 'CC=C',
  Ac: 'C(C)=O', Bz: 'C(=O)c1ccccc1', CHO: 'C=O', COOH: 'C(=O)O', CO2H: 'C(=O)O', CO2Me: 'C(=O)OC', CO2Et: 'C(=O)OCC', CONH2: 'C(N)=O',
  Boc: 'C(=O)OC(C)(C)C', Cbz: 'C(=O)OCc1ccccc1', Fmoc: 'C(=O)OCC1c2ccccc2-c2ccccc12', MOM: 'COC',
  OMe: 'OC', OEt: 'OCC', OPh: 'Oc1ccccc1', OBn: 'OCc1ccccc1', OAc: 'OC(C)=O', OTs: 'OS(=O)(=O)c1ccc(C)cc1', OMs: 'OS(C)(=O)=O', OTf: 'OS(=O)(=O)C(F)(F)F', OTBS: 'O[Si](C)(C)C(C)(C)C',
  NHMe: 'NC', NMe2: 'N(C)C', NHAc: 'NC(C)=O', NHBoc: 'NC(=O)OC(C)(C)C', NO2: '[N+](=O)[O-]', CN: 'C#N',
  CF3: 'C(F)(F)F', CCl3: 'C(Cl)(Cl)Cl', SO3H: 'S(=O)(=O)O',
  TMS: '[Si](C)(C)C', TES: '[Si](CC)(CC)CC', TBS: '[Si](C)(C)C(C)(C)C', TBDMS: '[Si](C)(C)C(C)(C)C', TIPS: '[Si](C(C)C)(C(C)C)C(C)C',
  Ts: 'S(=O)(=O)c1ccc(C)cc1', Ms: 'S(C)(=O)=O', Tf: 'S(=O)(=O)C(F)(F)F',
};

/** The group a typed name means; exact case wins, then an unambiguous other case. */
export function findGroup(name: string): string | null {
  if (Object.hasOwn(GROUPS, name)) return name;
  const matches = Object.keys(GROUPS).filter((key) => key.toLowerCase() === name.toLowerCase());
  return matches.length === 1 ? matches[0] : null;
}

type Parse = (smiles: string) => MoleculeDto;
type Point = { x: number; y: number };

/**
 * Put a group on an atom (which becomes the group's first atom) or at a free
 * point. Returns null when the atom has more than one bond: a group has a
 * single attachment point.
 */
export function placeGroup(
  molecule: MoleculeDto,
  target: { atomId: number } | { point: Point },
  name: string,
  parse: Parse,
): MoleculeDto | null {
  const smiles = GROUPS[name];
  if (!smiles) return null;
  const atomId = 'atomId' in target ? target.atomId : null;
  const anchor = atomId === null ? null : molecule.atoms.find((atom) => atom.id === atomId);
  if (atomId !== null && !anchor) return null;
  const bonds = atomId === null ? [] : molecule.bonds.filter((bond) => bond.from === atomId || bond.to === atomId);
  if (bonds.length > 1) return null;

  // The group is laid out with a stand-in carbon where the rest of the
  // molecule is, which gives the direction of the attachment bond.
  const laidOut = parse(`C${smiles}`);
  const [standIn, first, ...others] = laidOut.atoms;
  const scale = bondLengthOf(molecule) / bondLengthOf(laidOut);
  const origin: Point = anchor ?? (target as { point: Point }).point;

  let outward: number;
  if (anchor && bonds.length === 1) {
    const other = molecule.atoms.find((atom) => atom.id === (bonds[0].from === atomId ? bonds[0].to : bonds[0].from))!;
    outward = Math.atan2(anchor.y - other.y, anchor.x - other.x);
  } else {
    outward = anchor ? sproutAngle(molecule, anchor.id) : 0;
  }
  const turn = outward - Math.atan2(first.y - standIn.y, first.x - standIn.x);
  const place = (atom: Point): Point => {
    const dx = (atom.x - first.x) * scale;
    const dy = (atom.y - first.y) * scale;
    return { x: origin.x + dx * Math.cos(turn) - dy * Math.sin(turn), y: origin.y + dx * Math.sin(turn) + dy * Math.cos(turn) };
  };

  let nextAtom = molecule.atoms.reduce((max, atom) => Math.max(max, atom.id), 0) + 1;
  let nextBond = molecule.bonds.reduce((max, bond) => Math.max(max, bond.id), 0) + 1;
  const ids = new Map<number, number>([[first.id, anchor ? anchor.id : nextAtom++]]);
  for (const atom of others) ids.set(atom.id, nextAtom++);

  // The parsed labels count the stand-in as a neighbour; the canvas derives its own.
  const added = (anchor ? others : [first, ...others]).map((atom) => {
    const copy = { ...atom, ...place(atom), id: ids.get(atom.id)! };
    delete copy.display_label;
    // With nothing to bond to, the first atom takes a hydrogen instead.
    if (!anchor && atom === first && !copy.charge) delete copy.hydrogen_count;
    return copy;
  });
  const replaced = anchor && {
    id: anchor.id, element: first.element, x: anchor.x, y: anchor.y, charge: first.charge, atom_map: anchor.atom_map,
    ...(anchor.selected ? { selected: true } : {}),
  };
  const groupBonds = laidOut.bonds
    .filter((bond) => bond.from !== standIn.id && bond.to !== standIn.id)
    .map((bond) => ({ ...bond, id: nextBond++, from: ids.get(bond.from)!, to: ids.get(bond.to)! }));

  return adjustEditedHydrogens(molecule, {
    ...molecule,
    atoms: [...molecule.atoms.map((atom) => (replaced && atom.id === replaced.id ? replaced : atom)), ...added],
    bonds: [...molecule.bonds, ...groupBonds],
  });
}

/**
 * A group on an atom: it takes the atom's place at the end of a chain, and
 * hangs from a new bond where the atom already joins two or more.
 */
export function attachGroup(molecule: MoleculeDto, atomId: number, name: string, parse: Parse): MoleculeDto | null {
  const direct = placeGroup(molecule, { atomId }, name, parse);
  if (direct) return direct;
  const grown = sproutBond(molecule, atomId, { order: 1, stereo: 0 });
  return placeGroup(grown.molecule, { atomId: grown.atomId }, name, parse);
}

/**
 * Apply what was typed for an atom or an empty spot: a group abbreviation or
 * an element symbol. A string result says why nothing changed.
 */
export function applyLabel(
  molecule: MoleculeDto,
  target: { atomId: number } | { point: Point },
  text: string,
  parse: Parse,
): MoleculeDto | string {
  const element = text ? text[0].toUpperCase() + text.slice(1).toLowerCase() : '';
  // "Ac" and "Pr" mean the group, as in ChemDraw; otherwise elements come first.
  const group = Object.hasOwn(GROUPS, text) ? text : Object.hasOwn(ATOMIC_NUMBERS_BY_ELEMENT, element) ? null : findGroup(text);
  if (group) return placeGroup(molecule, target, group, parse) ?? `${group} needs an atom with at most one bond.`;
  if (!Object.hasOwn(ATOMIC_NUMBERS_BY_ELEMENT, element)) return `Unknown element or group: ${text}`;
  if ('atomId' in target) {
    return adjustEditedHydrogens(molecule, {
      ...molecule,
      atoms: molecule.atoms.map((atom) => (atom.id === target.atomId
        ? { ...atom, element, wildcard: false, wildcard_label: null, display_label: undefined }
        : atom)),
    });
  }
  const id = molecule.atoms.reduce((max, atom) => Math.max(max, atom.id), 0) + 1;
  return { ...molecule, atoms: [...molecule.atoms, { id, element, ...target.point, charge: 0, atom_map: 0 }] };
}

/** Ask for a label and apply it. Returns the new document, or a message. */
export function promptLabel(
  molecule: MoleculeDto,
  target: { atomId: number } | { point: Point },
  parse: Parse,
): { molecule?: MoleculeDto; message: string } | null {
  const text = window.prompt('Element or group (Cl, Ph, OMe, Boc)', 'Ph')?.trim();
  if (!text) return null;
  const result = applyLabel(molecule, target, text, parse);
  return typeof result === 'string' ? { message: result } : { molecule: result, message: `Set ${text}.` };
}
