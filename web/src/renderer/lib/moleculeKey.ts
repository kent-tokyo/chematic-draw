import { AtomDto, BondDto, MoleculeDto } from '../store/types';

/**
 * A serializer that remembers the text of each object it has seen. The store
 * never changes an atom, a bond or their lists in place, so after a move only the moved atoms
 * are serialized again instead of the whole molecule on every drag frame.
 */
function cachedJson<T extends object>(toValue: (item: T) => unknown): (items: readonly T[]) => string {
  const cache = new WeakMap<T, string>();
  // Several panels ask for the same molecule, so the joined text is kept as well.
  const lists = new WeakMap<readonly T[], string>();
  return (items) => {
    let joined = lists.get(items);
    if (joined === undefined) {
      joined = `[${items.map((item) => {
        let text = cache.get(item);
        if (text === undefined) {
          text = JSON.stringify(toValue(item));
          cache.set(item, text);
        }
        return text;
      }).join(',')}]`;
      lists.set(items, joined);
    }
    return joined;
  };
}

const atomKeys = cachedJson<AtomDto>((atom) => [
  atom.id,
  atom.element,
  atom.charge,
  atom.atom_map,
  atom.isotope ?? null,
  atom.hydrogen_count ?? null,
  atom.wildcard ?? false,
  atom.wildcard_label ?? null,
  atom.display_label ?? null,
]);
const bondKeys = cachedJson<BondDto>((bond) => [bond.id, bond.from, bond.to, bond.order, bond.stereo]);
const unselectedAtoms = cachedJson<AtomDto>(({ selected: _selected, ...atom }) => atom);
const unselectedBonds = cachedJson<BondDto>(({ selected: _selected, ...bond }) => bond);

/** Everything a saved document holds: the molecule without the selection, as JSON. */
export function moleculeFingerprint(molecule: MoleculeDto): string {
  const members: string[] = [];
  for (const [name, value] of Object.entries(molecule)) {
    const text = name === 'atoms' ? unselectedAtoms(molecule.atoms)
      : name === 'bonds' ? unselectedBonds(molecule.bonds)
        : JSON.stringify(value);
    if (text !== undefined) members.push(`${JSON.stringify(name)}:${text}`);
  }
  return `{${members.join(',')}}`;
}

/**
 * Stable identity for chemistry-derived results. Coordinates and selection
 * are intentionally excluded: moving or selecting an atom must not rerun
 * WASM analysis, while query-relevant fields must invalidate cached results.
 */
export function moleculeStructureKey(molecule: MoleculeDto): string {
  return `{"atoms":${atomKeys(molecule.atoms)},"bonds":${bondKeys(molecule.bonds)}}`;
}
