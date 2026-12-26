//! A drawing of a molecule whose atoms are given in space (XYZ, PDB…).
//!
//! Bonds come from the distances, their orders from how short they are for
//! their two elements, tetrahedral and double-bond configuration from the
//! positions. Files state no charges, so charged groups can come out wrong.

use chematic::core::{AtomIdx, BondOrder, Chirality, CipCode, Element, Molecule, MoleculeBuilder};
use wasm_bindgen::prelude::*;

use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::chem_to_dto;

/// Larger pieces are proteins and crystals, not drawings.
const MAX_ATOMS: usize = 300;

#[derive(serde::Deserialize)]
pub(crate) struct Site {
    element: String,
    x: f64,
    y: f64,
    z: f64,
}

#[derive(serde::Serialize)]
pub(crate) struct Drawing {
    pub molecule: MoleculeDto,
    /// For each atom of the drawing, in order, which of the given atoms it is.
    pub sources: Vec<usize>,
}

/// Draw the given atoms as one structure.
#[wasm_bindgen]
pub fn structure_from_3d(atoms: &JsValue) -> Result<JsValue, JsValue> {
    let sites: Vec<Site> = from_js(atoms)?;
    let drawing = draw(&sites).map_err(|e| JsValue::from_str(&e))?;
    to_js(&drawing)
}

/// Neutral valences a bond order may fill up to.
fn valences(element: Element) -> &'static [u8] {
    element.normal_valences()
}

fn draw(sites: &[Site]) -> Result<Drawing, String> {
    if sites.is_empty() || sites.len() > MAX_ATOMS {
        return Err(format!("A drawing takes 1 to {MAX_ATOMS} atoms"));
    }
    let atoms = sites
        .iter()
        .map(|s| Element::from_symbol(&s.element).map(|e| (e, [s.x, s.y, s.z])).ok_or_else(|| format!("Unknown element: {}", s.element)))
        .collect::<Result<Vec<_>, _>>()?;
    let points: Vec<(f64, f64, f64)> = atoms.iter().map(|&(_, [x, y, z])| (x, y, z)).collect();

    // Bonds within reach, with their length over the sum of the covalent radii.
    let mut bonds: Vec<(usize, usize, f64, u8)> = Vec::new();
    for i in 0..atoms.len() {
        for j in i + 1..atoms.len() {
            let (a, p) = atoms[i];
            let (b, q) = atoms[j];
            if a == Element::H && b == Element::H && atoms.len() > 2 {
                continue;
            }
            let distance = (0..3).map(|k| (p[k] - q[k]).powi(2)).sum::<f64>().sqrt();
            let reach = f64::from(a.covalent_radius() + b.covalent_radius());
            if distance > 0.4 && distance <= reach + 0.45 {
                bonds.push((i, j, distance / reach, 1));
            }
        }
    }
    let mut degree = vec![0u8; atoms.len()];
    for &(i, j, ..) in &bonds {
        degree[i] += 1;
        degree[j] += 1;
    }
    // Valence left for multiple bonds. Sulfur, phosphorus and halogens go past
    // their lowest valence only towards atoms that have no other neighbour
    // (sulfonyl, phosphoryl), so that thiophene stays aromatic.
    let expands = |e: Element| matches!(e, Element::S | Element::P | Element::CL | Element::BR | Element::I);
    let ends: Vec<u8> = (0..atoms.len())
        .map(|i| {
            bonds
                .iter()
                .filter_map(|&(a, b, ..)| if a == i { Some(b) } else if b == i { Some(a) } else { None })
                .filter(|&j| degree[j] == 1 && matches!(atoms[j].0, Element::O | Element::N | Element::S))
                .count() as u8
        })
        .collect();
    let mut free: Vec<u8> = atoms
        .iter()
        .enumerate()
        .map(|(i, &(element, _))| {
            let used = degree[i];
            let wanted = if expands(element) { used + ends[i] } else { used };
            let all = valences(element);
            let valence = all.iter().find(|&&v| v >= wanted).or(all.last());
            valence.map_or(0, |v| v.saturating_sub(used))
        })
        .collect();
    let mut order: Vec<usize> = (0..bonds.len()).collect();
    order.sort_by(|&a, &b| bonds[a].2.total_cmp(&bonds[b].2));
    // Single bonds are about as long as the radii together.
    for limit in [1u8, 2] {
        for &n in &order {
            let (i, j, ratio, current) = bonds[n];
            let terminal = |a: usize, b: usize| !expands(atoms[a].0) || degree[a] == 1 || degree[b] == 1;
            if current == limit && terminal(i, j) && terminal(j, i) && ratio < if limit == 1 { 0.96 } else { 0.82 } && free[i] > 0 && free[j] > 0 {
                bonds[n].3 += 1;
                free[i] -= 1;
                free[j] -= 1;
            }
        }
    }
    // A ring of alternating bonds can be left with two unfilled atoms apart:
    // move the double bonds along the path between them.
    let mut near = vec![Vec::new(); atoms.len()];
    for (n, &(i, j, ..)) in bonds.iter().enumerate() {
        near[i].push((j, n));
        near[j].push((i, n));
    }
    for start in 0..atoms.len() {
        if free[start] == 0 {
            continue;
        }
        if let Some((end, path)) = alternating_path(start, &near, &bonds, &free) {
            for (step, &n) in path.iter().enumerate() {
                if step % 2 == 0 { bonds[n].3 += 1 } else { bonds[n].3 -= 1 }
            }
            free[start] -= 1;
            free[end] -= 1;
        }
    }

    let mut builder = MoleculeBuilder::new();
    for &(element, _) in &atoms {
        builder.add_atom(chematic::core::Atom::new(element));
    }
    for &(i, j, _, n) in &bonds {
        let order = match n {
            1 => BondOrder::Single,
            2 => BondOrder::Double,
            _ => BondOrder::Triple,
        };
        builder.add_bond(AtomIdx(i as u32), AtomIdx(j as u32), order).map_err(|e| format!("{e:?}"))?;
    }
    let mut mol = chematic::perception::apply_aromaticity(&builder.build());
    set_configurations(&mut mol, &points);

    let hydrogen = |i: usize| atoms[i].0 == Element::H && near[i].len() == 1 && atoms[near[i][0].0].0 != Element::H;
    let sources: Vec<usize> = (0..atoms.len()).filter(|&i| !hydrogen(i)).collect();
    let heavy = chematic::chem::remove_hydrogens(&mol);
    if heavy.atom_count() != sources.len() {
        return Err("Hydrogen atoms could not be folded into their neighbours".to_string());
    }
    Ok(Drawing { molecule: chem_to_dto(&heavy, None), sources })
}

/// An odd path single, double, …, single from `start` to another unfilled atom.
fn alternating_path(
    start: usize,
    near: &[Vec<(usize, usize)>],
    bonds: &[(usize, usize, f64, u8)],
    free: &[u8],
) -> Option<(usize, Vec<usize>)> {
    let mut seen = vec![false; near.len()];
    seen[start] = true;
    let mut queue = std::collections::VecDeque::from([(start, Vec::<usize>::new())]);
    while let Some((at, path)) = queue.pop_front() {
        for &(next, n) in &near[at] {
            if bonds[n].3 != 1 || seen[next] {
                continue;
            }
            let mut through = path.clone();
            through.push(n);
            if free[next] > 0 && !path.is_empty() {
                return Some((next, through));
            }
            for &(after, double) in &near[next] {
                if bonds[double].3 == 2 && !seen[after] {
                    seen[next] = true;
                    seen[after] = true;
                    let mut longer = through.clone();
                    longer.push(double);
                    queue.push_back((after, longer));
                }
            }
        }
    }
    None
}

pub(crate) fn set_configurations(mol: &mut Molecule, points: &[(f64, f64, f64)]) {
    let coords = chematic::threed::Coords3D {
        points: points.iter().map(|&(x, y, z)| chematic::threed::Point3 { x, y, z }).collect(),
    };
    let found = chematic::threed::assign_stereo_from_3d(mol, &coords);
    let centres: Vec<(AtomIdx, CipCode)> = found
        .assignments
        .into_iter()
        .filter(|(_, code)| matches!(code, CipCode::R | CipCode::S))
        .collect();
    for &(atom, _) in &centres {
        mol.set_chirality(atom, Chirality::CounterClockwise);
    }
    // The sense that gives the measured descriptor is the right one. Centres
    // that depend on each other settle within a few rounds.
    for _ in 0..3 {
        let read = chematic::chem::assign_cip_with_mode(mol, chematic::chem::CipMode::Accurate);
        let mut changed = false;
        for &(atom, code) in &centres {
            if read.as_ref().is_ok_and(|r| r.assignments.iter().any(|&(at, now)| at == atom && now != code)) {
                let other = match mol.atom(atom).chirality {
                    Chirality::Clockwise => Chirality::CounterClockwise,
                    _ => Chirality::Clockwise,
                };
                mol.set_chirality(atom, other);
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    let _ = chematic::perception::apply_ez_directions_from_3d(mol, points);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The molecule in space with its hydrogens, as an XYZ file would give it.
    fn embedded(smiles: &str) -> Option<(Molecule, Vec<Site>)> {
        let mol = chematic::smiles::parse(smiles).ok()?;
        let coords = chematic::threed::checked_status::embed_or_dreiding(&mol).coords;
        let (full, placed) = chematic::threed::add_hydrogens_with_coords(&mol, &coords).ok()?;
        let report = chematic::threed::checked_status::minimize_mmff94_report(&full, &placed, 500);
        report.energy?;
        let sites = full
            .atoms()
            .map(|(i, a)| {
                let p = report.coords.get(i);
                Site { element: a.element.symbol().to_string(), x: p.x, y: p.y, z: p.z }
            })
            .collect();
        Some((mol, sites))
    }

    fn inchi(mol: &Molecule) -> String {
        chematic_inchi::standard_inchi(mol).unwrap_or_default()
    }

    #[test]
    fn measures_how_many_molecules_come_back() {
        let text = include_str!("../../../web/src/__tests__/fixtures/nci-accuracy/molecules.json");
        let (mut tried, mut same) = (0, 0);
        let mut wrong = Vec::new();
        for line in text.lines().filter(|l| l.starts_with("[\"")) {
            let smiles = line[2..].split("\",").next().unwrap().replace("\\\\", "\\");
            let Some((mol, sites)) = embedded(&smiles) else { continue };
            if mol.atoms().any(|(_, a)| a.charge != 0) || smiles.contains('.') {
                continue;
            }
            tried += 1;
            let back = draw(&sites).ok().and_then(|d| crate::molecule_conversion::dto_to_chem(&d.molecule).ok());
            // The SMILES leave configurations open that a geometry has.
            let skeleton = |m: &Molecule| {
                inchi(m).split('/').filter(|l| !l.starts_with(['b', 't', 'm', 's'])).collect::<Vec<_>>().join("/")
            };
            if back.is_some_and(|back| skeleton(&back) == skeleton(&mol)) {
                same += 1;
            } else {
                wrong.push(smiles);
            }
        }
        println!("{same}/{tried}");
        assert!(same * 100 >= tried * 95, "{wrong:?}");
    }

    #[test]
    fn configurations_come_from_the_positions() {
        for smiles in ["N[C@@H](C)C(=O)O", "N[C@H](C)C(=O)O", "C/C=C/C(=O)O", "C/C=C\\C(=O)O", "c1ccsc1", "Cn1cnc2c1c(=O)n(C)c(=O)n2C"] {
            let (mol, sites) = embedded(smiles).expect(smiles);
            let drawing = draw(&sites).expect(smiles);
            let back = crate::molecule_conversion::dto_to_chem(&drawing.molecule).expect(smiles);
            assert_eq!(inchi(&back), inchi(&mol), "{smiles}");
            assert_eq!(drawing.sources.len(), mol.atom_count(), "{smiles}");
        }
    }
}
