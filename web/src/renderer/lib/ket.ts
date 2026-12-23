/**
 * Ketcher's KET format: molecules, reaction arrows and plain text. KET has a
 * bond length of 1 and y pointing up; the editor uses 40 units and y down.
 */
import type { Molecule, MoleculeAtom, MoleculeBond, MoleculeDrawing } from '../../../../packages/chematic-contract/src/index';
import { ATOMIC_NUMBERS_BY_ELEMENT, IMPLICIT_HYDROGEN_ELEMENTS } from './chemicalElements';
import { directionMarks } from './wedges';

const BOND_LENGTH = 40;
const WILDCARDS = new Set(['*', 'A', 'AH', 'Q', 'QH', 'M', 'MH', 'X', 'XH', 'R']);
/** KET stereo codes for a wedge and a hash; `from` is the narrow end in both formats. */
/** Elements outside the core's implicit-hydrogen set that KET readers still fill. */
const OTHER_VALENCES: Readonly<Record<string, number>> = { Si: 4, Ge: 4, As: 3, Se: 2 };
const RADICAL_VALENCES: Readonly<Record<string, number>> = { ...OTHER_VALENCES, B: 3, C: 4, N: 3, O: 2, P: 3, S: 2, F: 1, Cl: 1, Br: 1, I: 1 };
const KET_UP = 1;
const KET_DOWN = 6;
/** A double bond whose cis/trans is left open. */
const KET_EITHER_DOUBLE = 3;

interface KetAtom { label?: string; type?: string; location?: number[]; charge?: number; isotope?: number; radical?: number; mapping?: number; implicitHCount?: number }
interface KetBond { type: number; atoms: number[]; stereo?: number }
interface KetPoint { x: number; y: number }
interface KetNode { $ref?: string; type?: string; data?: { pos?: KetPoint[]; content?: string; position?: KetPoint; mode?: string } }

export function isKet(text: string): boolean {
  return /^\s*\{/.test(text) && /"root"\s*:/.test(text) && /"nodes"\s*:/.test(text);
}

export function parseKet(text: string): Molecule {
  const document = JSON.parse(text) as { root?: { nodes?: KetNode[] } } & Record<string, unknown>;
  const nodes = document.root?.nodes;
  if (!Array.isArray(nodes)) throw new Error('KET file has no root node list');
  const atoms: MoleculeAtom[] = [];
  const bonds: MoleculeBond[] = [];
  const drawing: MoleculeDrawing = { texts: [], arrows: [], brackets: [] };
  const toX = (x: number) => x * BOND_LENGTH;
  const toY = (y: number) => (y === 0 ? 0 : -y * BOND_LENGTH);

  for (const node of nodes) {
    if (node.$ref !== undefined) {
      const molecule = document[node.$ref] as { type?: string; atoms?: KetAtom[]; bonds?: KetBond[] } | undefined;
      if (molecule?.type !== 'molecule') throw new Error(`KET ${molecule?.type ?? 'object'} is not supported`);
      const offset = atoms.length;
      const count = molecule.atoms?.length ?? 0;
      for (const atom of molecule.atoms ?? []) {
        const written = atom.label ?? atom.type ?? '?';
        const hydrogenIsotope = written === 'D' ? 2 : written === 'T' ? 3 : undefined;
        const label = hydrogenIsotope ? 'H' : written;
        const wildcard = WILDCARDS.has(label);
        if (!wildcard && ATOMIC_NUMBERS_BY_ELEMENT[label] === undefined) throw new Error(`KET atom "${label}" is not supported`);
        const [x = 0, y = 0] = atom.location ?? [];
        atoms.push({
          id: atoms.length, element: wildcard ? 'C' : label, x: toX(x), y: toY(y),
          charge: atom.charge ?? 0, atom_map: atom.mapping ?? 0,
          ...(wildcard ? { wildcard: true, wildcard_label: label, display_label: label } : {}),
          ...(atom.isotope || hydrogenIsotope ? { isotope: atom.isotope || hydrogenIsotope } : {}),
          ...(atom.implicitHCount !== undefined ? { hydrogen_count: atom.implicitHCount } : {}),
          // KET: 1 singlet, 2 doublet, 3 triplet. The editor counts unpaired electrons.
          ...(atom.radical ? { radical: atom.radical === 2 ? 1 : 2 } : {}),
        });
      }
      for (const bond of molecule.bonds ?? []) {
        const [from, to] = bond.atoms;
        if (![1, 2, 3, 4].includes(bond.type)) throw new Error(`KET query bond type ${bond.type} is not supported`);
        if (!(from >= 0 && from < count && to >= 0 && to < count)) throw new Error('KET bond refers to a missing atom');
        bonds.push({
          id: bonds.length, from: offset + from, to: offset + to, order: bond.type,
          stereo: bond.stereo === KET_UP ? 1 : bond.stereo === KET_DOWN ? 2 : 0,
          ...(bond.type === 2 && bond.stereo === KET_EITHER_DOUBLE ? { either: true } : {}),
        });
      }
    } else if (node.type === 'arrow' && node.data?.pos?.length === 2) {
      const [start, end] = node.data.pos;
      const mode = node.data.mode ?? '';
      drawing.arrows.push({
        id: `arrow-${drawing.arrows.length + 1}`, x1: toX(start.x), y1: toY(start.y), x2: toX(end.x), y2: toY(end.y),
        kind: mode.includes('equilibrium') ? 'equilibrium' : mode === 'retrosynthetic' ? 'retro' : 'forward',
      });
    } else if (node.type === 'text' && node.data?.content && node.data.position) {
      const content = JSON.parse(node.data.content) as { blocks?: Array<{ text?: string }> };
      const value = (content.blocks ?? []).map((block) => block.text ?? '').join('\n');
      if (value) drawing.texts.push({ id: `text-${drawing.texts.length + 1}`, x: toX(node.data.position.x), y: toY(node.data.position.y), text: value });
    }
  }
  // The core has no radical field: a radical is an atom with fewer hydrogens.
  for (const atom of atoms) {
    if (atom.hydrogen_count !== undefined || atom.wildcard || atom.charge) continue;
    const valence = atom.radical ? RADICAL_VALENCES[atom.element] : OTHER_VALENCES[atom.element];
    if (valence === undefined) continue;
    const used = bonds.filter((bond) => bond.from === atom.id || bond.to === atom.id).reduce((sum, bond) => sum + bond.order, 0);
    atom.hydrogen_count = Math.max(0, valence - used - (atom.radical ?? 0));
  }
  // Bond ids must not collide with atom ids, as in molecules from the core.
  bonds.forEach((bond) => { bond.id += atoms.length; });
  const annotated = drawing.texts.length + drawing.arrows.length > 0;
  return { atoms, bonds, ...(annotated ? { drawing } : {}) };
}

interface KetMolecule { atoms?: Array<{ stereoLabel?: string }>; bonds?: KetBond[]; sgroups?: unknown[] }

/** S-groups, enhanced stereo labels (ABS, AND, OR) and bond stereo codes other than a wedge, a hash or "either" on a double bond. */
function moleculeDropsContent(molecule: KetMolecule | undefined): boolean {
  return Boolean(molecule?.sgroups?.length)
    || Boolean(molecule?.atoms?.some((atom) => atom.stereoLabel))
    || Boolean(molecule?.bonds?.some((bond) => bond.stereo
      && !(bond.type === 1 && (bond.stereo === KET_UP || bond.stereo === KET_DOWN))
      && !(bond.type === 2 && bond.stereo === KET_EITHER_DOUBLE)));
}

/** Whether a KET file holds content the editor does not keep. */
export function ketDropsContent(text: string): boolean {
  try {
    const document = JSON.parse(text) as { root?: { nodes?: KetNode[] } } & Record<string, unknown>;
    return (document.root?.nodes ?? []).some((node) => (node.$ref !== undefined
      ? moleculeDropsContent(document[node.$ref] as KetMolecule | undefined)
      : node.type !== 'arrow' && node.type !== 'text'));
  } catch {
    return false;
  }
}

export function writeKet(molecule: Molecule): string {
  const toX = (x: number) => x / BOND_LENGTH;
  const toY = (y: number) => (y === 0 ? 0 : -y / BOND_LENGTH);
  const index = new Map(molecule.atoms.map((atom, i) => [atom.id, i]));
  const aromatic = new Set(molecule.bonds.filter((bond) => bond.order === 4).flatMap((bond) => [bond.from, bond.to]));
  const atoms: KetAtom[] = molecule.atoms.map((atom) => {
    // Only state hydrogens that a reader would not infer by itself.
    const inferred = IMPLICIT_HYDROGEN_ELEMENTS.has(atom.element) && !(aromatic.has(atom.id) && atom.element !== 'C') && !atom.radical;
    return {
      label: atom.wildcard ? (atom.wildcard_label && WILDCARDS.has(atom.wildcard_label) ? atom.wildcard_label : 'A') : atom.element,
      location: [toX(atom.x), toY(atom.y), 0],
      ...(atom.charge ? { charge: atom.charge } : {}),
      ...(atom.isotope !== undefined ? { isotope: atom.isotope } : {}),
      ...(atom.radical ? { radical: atom.radical === 1 ? 2 : 1 } : {}),
      ...(atom.atom_map ? { mapping: atom.atom_map } : {}),
      ...(!atom.wildcard && !inferred && atom.hydrogen_count !== undefined && atom.hydrogen_count !== null && (atom.hydrogen_count > 0 || atom.radical)
        ? { implicitHCount: atom.hydrogen_count } : {}),
    };
  });
  const marks = directionMarks(molecule);
  const bonds: KetBond[] = molecule.bonds.map((bond) => ({
    type: bond.order,
    atoms: [index.get(bond.from)!, index.get(bond.to)!],
    ...((bond.stereo === 1 || bond.stereo === 2) && !marks.has(bond.id) ? { stereo: bond.stereo === 1 ? KET_UP : KET_DOWN } : {}),
    ...(bond.order === 2 && bond.either ? { stereo: KET_EITHER_DOUBLE } : {}),
  }));
  const arrows: KetNode[] = (molecule.drawing?.arrows ?? []).map((arrow) => ({
    type: 'arrow',
    data: {
      mode: arrow.kind === 'equilibrium' ? 'equilibrium-filled-half-bow' : arrow.kind === 'retro' ? 'retrosynthetic' : 'open-angle',
      pos: [{ x: toX(arrow.x1), y: toY(arrow.y1) }, { x: toX(arrow.x2), y: toY(arrow.y2) }].map((point) => ({ ...point, z: 0 })),
    },
  }));
  const texts: KetNode[] = (molecule.drawing?.texts ?? []).map((item, i) => {
    const position = { x: toX(item.x), y: toY(item.y), z: 0 };
    const blocks = item.text.split('\n').map((line, row) => ({
      key: `t${i}-${row}`, text: line, type: 'unstyled', depth: 0, inlineStyleRanges: [], entityRanges: [], data: {},
    }));
    return { type: 'text', data: { content: JSON.stringify({ blocks, entityMap: {} }), position } };
  });
  return JSON.stringify({
    root: { nodes: [...(atoms.length ? [{ $ref: 'mol0' }] : []), ...arrows, ...texts] },
    ...(atoms.length ? { mol0: { type: 'molecule', atoms, bonds } } : {}),
  }, null, 2);
}
