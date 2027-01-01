//! Peptides that are not one straight chain: rings and branches, written as
//! HELM chains and the connections between their residues.

use std::collections::{HashMap, HashSet};

use crate::dto::{BondDto, MoleculeDto};
use crate::molecule_conversion::dto_to_chem;

/// The atoms of one residue that a connection can use.
#[derive(Default, Clone, Copy)]
pub(crate) struct Sites {
    /// Backbone nitrogen.
    pub r1: Option<u32>,
    /// Backbone carbonyl carbon.
    pub r2: Option<u32>,
    /// Side chain: the sulfur of cysteine, the nitrogen of lysine or the carbon of a side-chain acid.
    pub r3: Option<u32>,
}

struct Graph<'a> {
    element: HashMap<u32, &'a str>,
    near: HashMap<u32, Vec<(u32, u8)>>,
}

impl<'a> Graph<'a> {
    fn new(dto: &'a MoleculeDto) -> Self {
        let element = dto.atoms.iter().map(|a| (a.id, a.element.as_str())).collect();
        let mut near: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
        for bond in &dto.bonds {
            near.entry(bond.from).or_default().push((bond.to, bond.order));
            near.entry(bond.to).or_default().push((bond.from, bond.order));
        }
        Graph { element, near }
    }

    fn is(&self, id: u32, element: &str) -> bool {
        self.element.get(&id) == Some(&element)
    }

    fn neighbours(&self, id: u32) -> impl Iterator<Item = (u32, u8)> + '_ {
        self.near.get(&id).into_iter().flatten().copied().filter(|&(n, _)| !self.is(n, "H"))
    }

    fn carbonyl(&self, id: u32) -> bool {
        self.is(id, "C") && self.neighbours(id).any(|(o, order)| order == 2 && self.is(o, "O"))
    }

    fn hydroxyl_of(&self, carbon: u32) -> Option<u32> {
        self.neighbours(carbon)
            .find(|&(o, order)| order == 1 && self.is(o, "O") && self.neighbours(o).count() == 1)
            .map(|(o, _)| o)
    }

    /// The connection points of the residue made of `piece`.
    fn sites(&self, piece: &[u32]) -> Sites {
        let inside: HashSet<u32> = piece.iter().copied().collect();
        let mut sites = Sites::default();
        let backbone = piece.iter().copied().filter(|&n| self.is(n, "N")).find_map(|n| {
            self.neighbours(n).filter(|&(a, _)| inside.contains(&a) && self.is(a, "C") && !self.carbonyl(a)).find_map(|(alpha, _)| {
                self.neighbours(alpha).find(|&(c, _)| inside.contains(&c) && self.carbonyl(c)).map(|(c, _)| (n, c))
            })
        });
        let Some((n, c)) = backbone else { return sites };
        (sites.r1, sites.r2) = (Some(n), Some(c));
        sites.r3 = piece.iter().copied().find(|&id| {
            if id == n || id == c {
                false
            } else if self.is(id, "S") {
                // Cysteine, not the thioether of methionine: one carbon beside it.
                self.neighbours(id).filter(|&(x, _)| self.is(x, "C")).count() == 1
            } else if self.is(id, "N") {
                // Lysine: on a CH2, not on an amide or a guanidine carbon.
                let carbons: Vec<u32> = self.neighbours(id).filter(|&(x, _)| inside.contains(&x)).map(|(x, _)| x).collect();
                matches!(carbons[..], [x] if self.neighbours(x).all(|(y, order)| order == 1 && (y == id || self.is(y, "C"))))
            } else {
                self.carbonyl(id) && self.neighbours(id).any(|(x, order)| order == 1 && !self.is(x, "C"))
            }
        });
        sites
    }
}

pub(crate) fn sites(dto: &MoleculeDto, piece: &[u32]) -> Sites {
    Graph::new(dto).sites(piece)
}

/// `chain residue:point`, both counted from 0.
pub(crate) struct End {
    pub chain: usize,
    pub residue: usize,
    pub point: u8,
}

/// The connections section of a HELM string.
pub(crate) fn parse_connections(text: &str, names: &[&str]) -> Result<Vec<(End, End)>, String> {
    text.split('|')
        .filter(|entry| !entry.is_empty())
        .map(|entry| {
            let bad = || format!("HELM: connection {entry:?} is not supported");
            let parts: Vec<&str> = entry.split(',').collect();
            let [first, second, points] = parts[..] else { return Err(bad()) };
            let (a, b) = points.split_once('-').ok_or_else(bad)?;
            let end = |name: &str, at: &str| -> Option<End> {
                let chain = names.iter().position(|n| *n == name)?;
                let (residue, point) = at.split_once(":R")?;
                let residue = residue.parse::<usize>().ok()?.checked_sub(1)?;
                Some(End { chain, residue, point: point.parse().ok().filter(|p| (1..=3).contains(p))? })
            };
            Ok((end(first, a).ok_or_else(bad)?, end(second, b).ok_or_else(bad)?))
        })
        .collect()
}

/// The chains as one molecule with its connections made. `residues[c][r]` holds
/// the atoms of residue r of chain c.
pub(crate) fn connect(
    chains: Vec<(MoleculeDto, Vec<Vec<u32>>)>,
    connections: &[(End, End)],
) -> Result<chematic::core::Molecule, String> {
    let mut all = MoleculeDto { atoms: Vec::new(), bonds: Vec::new() };
    let mut residues: Vec<Vec<Vec<u32>>> = Vec::new();
    let (mut atom_offset, mut bond_offset, mut x_offset) = (0, 0, 0.0);
    for (chain, pieces) in chains {
        let width = chain.atoms.iter().map(|a| a.x).fold(0.0_f64, f64::max) - chain.atoms.iter().map(|a| a.x).fold(0.0_f64, f64::min);
        residues.push(pieces.into_iter().map(|p| p.into_iter().map(|id| id + atom_offset).collect()).collect());
        let next_atom = atom_offset + chain.atoms.iter().map(|a| a.id + 1).max().unwrap_or(0);
        let next_bond = bond_offset + chain.bonds.iter().map(|b| b.id + 1).max().unwrap_or(0);
        all.atoms.extend(chain.atoms.into_iter().map(|mut a| {
            a.id += atom_offset;
            a.x += x_offset;
            a
        }));
        all.bonds.extend(chain.bonds.into_iter().map(|mut b| {
            b.id += bond_offset;
            b.from += atom_offset;
            b.to += atom_offset;
            b
        }));
        (atom_offset, bond_offset, x_offset) = (next_atom, next_bond, x_offset + width + 100.0);
    }

    for (bond_id, (first, second)) in (bond_offset..).zip(connections) {
        let atom = |end: &End, all: &MoleculeDto| -> Result<u32, String> {
            let piece = residues.get(end.chain).and_then(|c| c.get(end.residue)).ok_or("HELM: no such residue")?;
            let found = sites(all, piece);
            [found.r1, found.r2, found.r3][usize::from(end.point - 1)]
                .ok_or_else(|| format!("HELM: residue {} has no R{}", end.residue + 1, end.point))
        };
        let (a, b) = (atom(first, &all)?, atom(second, &all)?);
        let graph = Graph::new(&all);
        let acid = [a, b].into_iter().find(|&id| graph.carbonyl(id));
        let other = if acid == Some(a) { b } else { a };
        let gone = match acid {
            // An amide: the acid gives up its OH to the nitrogen.
            Some(carbon) if graph.is(other, "N") => {
                Some(graph.hydroxyl_of(carbon).ok_or("HELM: a connection point is used twice")?)
            }
            None if graph.is(a, "S") && graph.is(b, "S") && a != b && graph.neighbours(a).count() == 1 && graph.neighbours(b).count() == 1 => None,
            _ => return Err("HELM: only amide and disulfide connections are supported".to_string()),
        };
        if let Some(oxygen) = gone {
            all.atoms.retain(|atom| atom.id != oxygen);
            all.bonds.retain(|bond| bond.from != oxygen && bond.to != oxygen);
        }
        for atom in all.atoms.iter_mut().filter(|atom| atom.id == a || atom.id == b) {
            atom.hydrogen_count = None;
        }
        let (from, to) = acid.map_or((a, b), |carbon| (carbon, other));
        all.bonds.push(BondDto { id: bond_id, from, to, order: 1, stereo: 0, either: false, query: None });
    }
    dto_to_chem(&all).map_err(|_| "HELM: the connected structure could not be built".to_string())
}
