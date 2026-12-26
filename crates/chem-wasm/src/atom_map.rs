//! Atom-to-atom mapping of a drawn reaction.
//!
//! The largest piece that a reactant and a product still share is mapped first,
//! then the next largest among the atoms left, until only single atoms remain.
//! Bond orders may differ inside a piece, so a C=O that becomes C–O stays
//! mapped. Maps already on the drawing are kept. The result is a suggestion:
//! it favours few bond changes, which is not always what the mechanism does (a
//! Diels-Alder reaction is mapped with the diene's double bond left in place).

use std::collections::{HashMap, HashSet};

use chematic::smarts::{self, McsAtomComparison, McsBondComparison, McsConfig, McsObjective};
use wasm_bindgen::prelude::*;

use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::dto_to_perceived;

/// Time allowed for one search, and atoms a side may have.
const SEARCH_MS: u64 = 1_000;
const MAX_ATOMS: usize = 300;

/// An atom by molecule and position in it.
type Place = (usize, usize);

#[derive(serde::Serialize, serde::Deserialize)]
pub(crate) struct Sides {
    pub reactants: Vec<MoleculeDto>,
    pub products: Vec<MoleculeDto>,
}

/// Number the atoms of the reactants and products that correspond.
#[wasm_bindgen]
pub fn map_reaction(reactants: &JsValue, products: &JsValue) -> Result<JsValue, JsValue> {
    let sides = Sides { reactants: from_js(reactants)?, products: from_js(products)? };
    to_js(&map_sides(sides)?)
}

fn neighbors(molecule: &MoleculeDto) -> Vec<Vec<(usize, u8)>> {
    let index: HashMap<u32, usize> = molecule.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
    let mut out = vec![Vec::new(); molecule.atoms.len()];
    for bond in &molecule.bonds {
        if let (Some(&a), Some(&b)) = (index.get(&bond.from), index.get(&bond.to)) {
            out[a].push((b, bond.order));
            out[b].push((a, bond.order));
        }
    }
    out
}

/// The atoms of `molecule` not yet mapped, and the bonds among them.
fn rest(molecule: &MoleculeDto, mapped: &HashSet<usize>) -> (MoleculeDto, Vec<usize>) {
    let places: Vec<usize> = (0..molecule.atoms.len()).filter(|i| !mapped.contains(i)).collect();
    let atoms: Vec<_> = places.iter().map(|&i| {
        let mut atom = molecule.atoms[i].clone();
        // A stated hydrogen count would not fit the cut bonds.
        atom.hydrogen_count = None;
        atom
    }).collect();
    let ids: HashSet<u32> = atoms.iter().map(|a| a.id).collect();
    let bonds = molecule.bonds.iter().filter(|b| ids.contains(&b.from) && ids.contains(&b.to)).cloned().collect();
    (MoleculeDto { atoms, bonds }, places)
}

struct Piece {
    /// Pairs of reactant and product atoms.
    pairs: Vec<(Place, Place)>,
    /// Atoms, then bonds kept with their order: larger is a better piece.
    score: (usize, usize, usize),
}

fn map_sides(mut sides: Sides) -> Result<Sides, JsValue> {
    let count = |molecules: &[MoleculeDto]| molecules.iter().map(|m| m.atoms.len()).sum::<usize>();
    if count(&sides.reactants) > MAX_ATOMS || count(&sides.products) > MAX_ATOMS {
        return Err(JsValue::from_str("Atom mapping takes up to 300 atoms on each side"));
    }
    let near_r: Vec<_> = sides.reactants.iter().map(neighbors).collect();
    let near_p: Vec<_> = sides.products.iter().map(neighbors).collect();

    // Atoms already numbered on both sides stay as they are.
    let numbered = |molecules: &[MoleculeDto]| -> HashMap<u16, Place> {
        molecules.iter().enumerate()
            .flat_map(|(m, mol)| mol.atoms.iter().enumerate().filter(|(_, a)| a.atom_map != 0).map(move |(i, a)| (a.atom_map, (m, i))))
            .collect()
    };
    let (given_r, given_p) = (numbered(&sides.reactants), numbered(&sides.products));
    let mut next = given_r.keys().chain(given_p.keys()).copied().max().unwrap_or(0);
    let mut to_product: HashMap<Place, Place> = given_r.iter()
        .filter_map(|(map, &r)| Some((r, *given_p.get(map)?)))
        .collect();
    let mut taken: HashSet<Place> = to_product.values().copied().collect();
    let fresh: Vec<(Place, Place)> = {
        let mut fresh = Vec::new();
        while let Some(piece) = largest_piece(&sides, &near_r, &near_p, &to_product, &taken)? {
            for &(r, p) in &piece.pairs {
                to_product.insert(r, p);
                taken.insert(p);
                fresh.push((r, p));
            }
        }
        // Single atoms left: the one whose mapped neighbours agree best.
        for (m, molecule) in sides.products.iter().enumerate() {
            for (i, atom) in molecule.atoms.iter().enumerate() {
                if taken.contains(&(m, i)) || atom.atom_map != 0 {
                    continue;
                }
                let best = sides.reactants.iter().enumerate()
                    .flat_map(|(rm, r)| r.atoms.iter().enumerate().map(move |(ri, a)| ((rm, ri), a)))
                    .filter(|(r, a)| a.element == atom.element && a.atom_map == 0 && !to_product.contains_key(r))
                    .map(|(r, _)| {
                        let agree = near_r[r.0][r.1].iter()
                            .filter(|(n, _)| to_product.get(&(r.0, *n))
                                .is_some_and(|&(pm, pi)| pm == m && near_p[m][i].iter().any(|&(x, _)| x == pi)))
                            .count();
                        (agree, std::cmp::Reverse(r))
                    })
                    .max();
                if let Some((_, std::cmp::Reverse(r))) = best {
                    to_product.insert(r, (m, i));
                    taken.insert((m, i));
                    fresh.push((r, (m, i)));
                }
            }
        }
        fresh
    };
    let mut fresh = fresh;
    // Numbers follow the order of the reactants.
    fresh.sort_unstable();
    for ((rm, ri), (pm, pi)) in fresh {
        next += 1;
        sides.reactants[rm].atoms[ri].atom_map = next;
        sides.products[pm].atoms[pi].atom_map = next;
    }
    Ok(sides)
}

fn largest_piece(
    sides: &Sides,
    near_r: &[Vec<Vec<(usize, u8)>>],
    near_p: &[Vec<Vec<(usize, u8)>>],
    to_product: &HashMap<Place, Place>,
    taken: &HashSet<Place>,
) -> Result<Option<Piece>, JsValue> {
    let config = McsConfig { timeout_ms: Some(SEARCH_MS), ..Default::default() };
    let mut best: Option<Piece> = None;
    for (rm, reactant) in sides.reactants.iter().enumerate() {
        let used: HashSet<usize> = (0..reactant.atoms.len())
            .filter(|&i| reactant.atoms[i].atom_map != 0 || to_product.contains_key(&(rm, i)))
            .collect();
        let (left, left_places) = rest(reactant, &used);
        if left.bonds.is_empty() {
            continue;
        }
        let left_mol = dto_to_perceived(&left)?;
        for (pm, product) in sides.products.iter().enumerate() {
            let used: HashSet<usize> = (0..product.atoms.len())
                .filter(|&i| product.atoms[i].atom_map != 0 || taken.contains(&(pm, i)))
                .collect();
            let (right, right_places) = rest(product, &used);
            if right.bonds.is_empty() {
                continue;
            }
            let right_mol = dto_to_perceived(&right)?;
            let query = smarts::find_mcs_with_comparison_checked(
                &[&left_mol, &right_mol],
                &config,
                McsObjective::AtomCount,
                McsAtomComparison::Elements,
                McsBondComparison::Any,
            )
            .into_query();
            if query.atom_count() < 2 || best.as_ref().is_some_and(|b| b.score.0 > query.atom_count()) {
                continue;
            }
            // Of the places the piece fits, take the one that changes least.
            let in_left = smarts::find_matches(&query, &left_mol);
            let in_right = smarts::find_matches(&query, &right_mol);
            for a in in_left.iter().take(20) {
                for b in in_right.iter().take(20) {
                    let pairs: Vec<(Place, Place)> = a.iter()
                        .filter_map(|(q, x)| Some(((rm, left_places[x.0 as usize]), (pm, right_places[b.get(q)?.0 as usize]))))
                        .collect();
                    let image: HashMap<usize, usize> = pairs.iter().map(|&((_, r), (_, p))| (r, p)).collect();
                    let kept = pairs.iter()
                        .flat_map(|&((_, r), (_, p))| {
                            let image = &image;
                            near_r[rm][r].iter().filter(move |&&(n, order)| {
                                image.get(&n).is_some_and(|&q| near_p[pm][p].contains(&(q, order)))
                            })
                        })
                        .count();
                    // Neighbours mapped earlier that stay neighbours, and equal surroundings.
                    let around = pairs.iter()
                        .map(|&((_, r), (_, p))| {
                            let joined = near_r[rm][r].iter()
                                .filter(|&&(n, _)| to_product.get(&(rm, n))
                                    .is_some_and(|&(m, q)| m == pm && near_p[pm][p].iter().any(|&(x, _)| x == q)))
                                .count();
                            joined * 4 + usize::from(near_r[rm][r].len() == near_p[pm][p].len())
                        })
                        .sum();
                    let score = (pairs.len(), kept, around);
                    if best.as_ref().is_none_or(|b| score > b.score) {
                        best = Some(Piece { pairs, score });
                    }
                }
            }
        }
    }
    Ok(best)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn side(smiles: &str) -> Vec<MoleculeDto> {
        smiles.split('.').map(|s| crate::formats::parse_any_impl(s).unwrap()).collect()
    }

    /// Bonds between mapped atoms that are formed, broken or change order.
    fn changes(reaction: &str) -> (usize, usize) {
        let (left, right) = reaction.split_once(">>").unwrap();
        let sides = map_sides(Sides { reactants: side(left), products: side(right) }).unwrap();
        let bonds = |molecules: &[MoleculeDto]| -> (HashMap<(u16, u16), u8>, HashSet<u16>) {
            let mut out = HashMap::new();
            let mut atoms = HashSet::new();
            for m in molecules {
                let map: HashMap<u32, u16> = m.atoms.iter().map(|a| (a.id, a.atom_map)).collect();
                atoms.extend(map.values().copied().filter(|&n| n != 0));
                for b in &m.bonds {
                    let (x, y) = (map[&b.from], map[&b.to]);
                    if x != 0 && y != 0 {
                        out.insert((x.min(y), x.max(y)), b.order);
                    }
                }
            }
            (out, atoms)
        };
        let (before, left_atoms) = bonds(&sides.reactants);
        let (after, right_atoms) = bonds(&sides.products);
        let keys: HashSet<_> = before.keys().chain(after.keys()).collect();
        let changed = keys.into_iter().filter(|k| before.get(k) != after.get(k)).count();
        (changed, left_atoms.intersection(&right_atoms).count())
    }

    #[test]
    fn maps_common_reactions_with_the_fewest_bond_changes() {
        // (reaction, bonds changed, atoms mapped)
        for (reaction, changed, mapped) in [
            // Esterification: one C-O broken, one formed.
            ("CC(=O)O.OCC>>CC(=O)OCC.O", 2, 7),
            // Amide formation from an acid chloride.
            ("CC(=O)Cl.NCC>>CC(=O)NCC", 1, 6),
            // Ketone reduction.
            ("CC(=O)C>>CC(O)C", 1, 4),
            // Alkene hydrogenation.
            ("C=Cc1ccccc1>>CCc1ccccc1", 1, 8),
            // SN2: C-Br broken, C-O formed.
            ("CCBr.[O-]C>>CCOC.[Br-]", 2, 5),
            // Suzuki coupling: the biaryl bond forms.
            ("Brc1ccccc1.OB(O)c1ccccc1>>c1ccc(-c2ccccc2)cc1", 1, 12),
        ] {
            assert_eq!(changes(reaction), (changed, mapped), "{reaction}");
        }
    }

    #[test]
    fn keeps_numbers_already_drawn() {
        let mut sides = Sides { reactants: side("CCO"), products: side("CC=O") };
        sides.reactants[0].atoms[2].atom_map = 7;
        sides.products[0].atoms[2].atom_map = 7;
        let mapped = map_sides(sides).unwrap();
        assert_eq!(mapped.reactants[0].atoms[2].atom_map, 7);
        assert_eq!(mapped.reactants[0].atoms.iter().map(|a| a.atom_map).collect::<Vec<_>>(), [8, 9, 7]);
    }
}
