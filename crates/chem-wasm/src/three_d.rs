//! 3D coordinates and the formats that carry them.

use wasm_bindgen::prelude::*;
use crate::dto::{Atom3dDto, Coords3dDto, MoleculeDto};
use crate::js::{from_js, to_js};
use crate::molecule_conversion::dto_to_chem;

/// The molecule's atoms at their positions in `coords`.
fn positioned(mol: &chematic::core::Molecule, coords: &chematic::threed::Coords3D) -> Coords3dDto {
    let atoms = mol
        .atoms()
        .enumerate()
        .map(|(i, (_, atom))| {
            let pt = coords.get(chematic::core::AtomIdx(i as u32));
            Atom3dDto {
                id: i as u32,
                element: atom.element.symbol().to_string(),
                x: pt.x,
                y: pt.y,
                z: pt.z,
            }
        })
        .collect();
    Coords3dDto { atoms }
}

/// ETKDG, which keeps the drawn configuration; DREIDING when it cannot embed.
///
/// The molecule is rewritten as SMILES first: chirality read from wedges is
/// listed in an order that the embedder does not fully follow, and a parsed
/// SMILES lists neighbours in the order it expects.
fn embed(mol: &chematic::core::Molecule) -> chematic::threed::Coords3D {
    use chematic::core::AtomIdx;
    use chematic::threed;

    let (smiles, order) = chematic::smiles::write_with_atom_order(mol);
    let parsed = chematic::smiles::parse(&smiles)
        .ok()
        .filter(|parsed| parsed.atom_count() == mol.atom_count() && order.len() == mol.atom_count());
    let Some(parsed) = parsed else {
        return threed::checked_status::embed_or_dreiding(mol).coords;
    };
    let embedded = threed::checked_status::embed_or_dreiding(&parsed).coords;
    let mut coords = embedded.clone();
    for (written, original) in order.iter().enumerate() {
        coords.set(*original, embedded.get(AtomIdx(written as u32)));
    }
    coords
}

/// Generate initial 3D coordinates for a molecule using distance geometry.
#[wasm_bindgen]
pub fn generate_3d_coords(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    let dto: MoleculeDto = from_js(mol_json)?;

    let chem_mol = dto_to_chem(&dto)?;
    let coords3d = embed(&chem_mol);

    to_js(&positioned(&chem_mol, &coords3d))
}

/// Attempts made for one set of conformers.
const CONFORMER_TRIES: usize = 30;
/// Larger molecules take too long to sample in the browser.
const MAX_CONFORMER_ATOMS: usize = 80;

#[derive(serde::Serialize)]
struct ConformerDto {
    /// MMFF94 energy above the lowest one found, in kcal/mol.
    energy: f64,
    atoms: Vec<Atom3dDto>,
}

/// Distinct low-energy shapes, lowest first.
fn conformers_of(mol: &chematic::core::Molecule) -> Result<Vec<(f64, chematic::threed::Coords3D)>, String> {
    use chematic::core::AtomIdx;
    use chematic::threed;

    if mol.atom_count() == 0 || mol.atom_count() > MAX_CONFORMER_ATOMS {
        return Err(format!("conformers are sampled for 1 to {MAX_CONFORMER_ATOMS} atoms"));
    }
    let start = embed(mol);
    let (explicit, placed) = threed::add_hydrogens_with_coords(mol, &start).map_err(|e| e.to_string())?;
    let config = threed::ConformerConfig {
        count: CONFORMER_TRIES,
        rmsd_threshold: 0.3,
        force_field: threed::ConformerForceField::Dreiding,
        noise_sigma_deg: 90.0,
    };
    let sampled = threed::generate_conformer_ensemble_with_config(explicit.clone(), &config)
        .map_err(|e| e.to_string())?;

    let centers = chiral_centers(&explicit, &placed);
    let candidates = std::iter::once(&placed)
        .chain((0..sampled.conformer_count()).filter_map(|i| sampled.get_conformer(i)));
    let mut found: Vec<(f64, threed::Coords3D)> = candidates
        .filter_map(|coords| {
            let report = threed::checked_status::minimize_mmff94_report(&explicit, coords, 1000);
            // A shape that turned a centre inside out is another compound.
            let same = centers.iter().all(|&(center, sign)| volume(&explicit, &report.coords, center).signum() == sign);
            report.energy.filter(|_| same).map(|energy| (energy, report.coords))
        })
        .collect();
    if found.is_empty() {
        return Err("MMFF94 has no parameters for this structure".to_string());
    }
    found.sort_by(|a, b| a.0.total_cmp(&b.0));

    let heavy = |coords: &threed::Coords3D| {
        let mut out = start.clone();
        for i in 0..mol.atom_count() {
            out.set(AtomIdx(i as u32), coords.get(AtomIdx(i as u32)));
        }
        out
    };
    let lowest = found[0].0;
    let mut kept = threed::ConformerEnsemble::new(mol.clone());
    let mut distinct = Vec::new();
    for (energy, coords) in found {
        let shape = heavy(&coords);
        if kept.is_duplicate(&shape, 0.3) {
            continue;
        }
        kept.add_conformer(shape.clone()).map_err(|e| e.to_string())?;
        distinct.push((energy - lowest, shape));
    }
    Ok(distinct)
}

/// Atoms with four neighbours, and which way round the first three of them go.
fn chiral_centers(mol: &chematic::core::Molecule, coords: &chematic::threed::Coords3D) -> Vec<(chematic::core::AtomIdx, f64)> {
    mol.atoms()
        .filter(|(_, atom)| atom.chirality != chematic::core::Chirality::None)
        .map(|(idx, _)| (idx, volume(mol, coords, idx).signum()))
        .collect()
}

fn volume(mol: &chematic::core::Molecule, coords: &chematic::threed::Coords3D, center: chematic::core::AtomIdx) -> f64 {
    let origin = coords.get(center);
    let mut arms = mol.neighbors(center).map(|(atom, _)| {
        let p = coords.get(atom);
        [p.x - origin.x, p.y - origin.y, p.z - origin.z]
    });
    let (Some(a), Some(b), Some(c)) = (arms.next(), arms.next(), arms.next()) else {
        return 0.0;
    };
    a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
}

/// Low-energy conformers of the molecule, lowest first.
#[wasm_bindgen]
pub fn generate_conformers(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    let chem_mol = dto_to_chem(&from_js::<MoleculeDto>(mol_json)?)?;
    let found = conformers_of(&chem_mol).map_err(|e| JsValue::from_str(&e))?;
    let out: Vec<ConformerDto> = found
        .iter()
        .map(|(energy, coords)| ConformerDto { energy: *energy, atoms: positioned(&chem_mol, coords).atoms })
        .collect();
    to_js(&out)
}

/// MMFF94 with the hydrogens in place; `None` where it has no parameters.
fn mmff94(
    mol: &chematic::core::Molecule,
    coords: &chematic::threed::Coords3D,
) -> Option<chematic::threed::Coords3D> {
    use chematic::threed;

    let (explicit, placed) = threed::add_hydrogens_with_coords(mol, coords).ok()?;
    let report = threed::checked_status::minimize_mmff94_report(&explicit, &placed, 500);
    report.energy?;
    let mut heavy = coords.clone();
    for i in 0..mol.atom_count() {
        let idx = chematic::core::AtomIdx(i as u32);
        heavy.set(idx, report.coords.get(idx));
    }
    Some(heavy)
}

/// Optimize 3D coordinates with the MMFF94 force field. The exported name is
/// older than the force field.
#[wasm_bindgen]
pub fn minimize_3d_uff(mol_json: &JsValue, coords_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::core::AtomIdx;
    use chematic::threed;

    let dto: MoleculeDto = from_js(mol_json)?;

    let coords3d_dto: Coords3dDto = serde_wasm_bindgen::from_value(coords_json.clone())
        .map_err(|e| JsValue::from_str(&format!("Coords decode failed: {e}")))?;

    let chem_mol = dto_to_chem(&dto)?;

    // Reconstruct 3D coordinates from DTO
    let mut coords = threed::generate_coords(&chem_mol);
    for atom3d in &coords3d_dto.atoms {
        coords.set(
            AtomIdx(atom3d.id),
            chematic::threed::Point3 {
                x: atom3d.x,
                y: atom3d.y,
                z: atom3d.z,
            },
        );
    }

    let minimized = mmff94(&chem_mol, &coords).unwrap_or(coords);

    to_js(&positioned(&chem_mol, &minimized))
}

/// Parse XYZ format coordinates.
#[wasm_bindgen]
pub fn parse_xyz_format(text: &str) -> Result<JsValue, JsValue> {
    use chematic::threed;

    let (mol, coords) = threed::parse_xyz(text)
        .map_err(|e| JsValue::from_str(&format!("XYZ parse failed: {e}")))?;

    to_js(&positioned(&mol, &coords))
}

/// Parse PDB format file.
#[wasm_bindgen]
pub fn parse_pdb_text(text: &str) -> Result<JsValue, JsValue> {
    use chematic::threed;

    let atoms = threed::parse_pdb_atoms(text);

    let coords_dto = Coords3dDto {
        atoms: atoms
            .into_iter()
            .enumerate()
            .map(|(i, pdb_atom)| Atom3dDto {
                id: i as u32,
                element: pdb_atom.element,
                x: pdb_atom.x,
                y: pdb_atom.y,
                z: pdb_atom.z,
            })
            .collect(),
    };

    to_js(&coords_dto)
}

#[cfg(test)]
mod tests {
    use super::{embed, mmff94};

    #[test]
    fn three_d_keeps_the_drawn_configuration() {
        for smiles in [
            "CN1CCC[C@H]1c2cccnc2",
            "CCO[C@H]1O[C@@H]2O[C@@]3(C)CCC4[C@H](C)CCC([C@H]1C)[C@@]24OO3",
            "Fc1ccc(cc1)[C@H]2OC(=O)O[C@]2(Cn3cncn3)c4ccc(F)cc4",
            "C/C=C/C(=O)O",
        ] {
            // Through the drawing, as the app does it: wedges, then 3D.
            let drawn = crate::molecule_conversion::chem_to_dto(
                &chematic::smiles::parse(smiles).unwrap(),
                None,
            );
            let mol = crate::molecule_conversion::dto_to_chem(&drawn).unwrap();
            let coords = embed(&mol);
            // MMFF94 has no parameters for every molecule; the app then keeps the embedding.
            let optimized = mmff94(&mol, &coords).unwrap_or_else(|| coords.clone());
            for shape in [coords, optimized] {
                assert!(
                    chematic::threed::stereo_constraints::verify_stereo(&mol, &shape)
                        .is_fully_satisfied(),
                    "{smiles}"
                );
            }
        }
    }
}

#[cfg(test)]
mod conformer_tests {
    use super::*;

    fn count(smiles: &str) -> usize {
        let found = conformers_of(&chematic::smiles::parse(smiles).unwrap()).unwrap();
        assert!(found[0].0 == 0.0 && found.windows(2).all(|pair| pair[0].0 <= pair[1].0));
        found.len()
    }

    #[test]
    fn finds_more_shapes_for_a_flexible_chain_than_for_a_ring() {
        assert_eq!(count("c1ccccc1"), 1);
        assert!(count("CCCCCC") > 2);
    }

    #[test]
    fn keeps_the_configuration() {
        let mol = chematic::smiles::parse("C[C@H](N)C(=O)O").unwrap();
        let signs: Vec<f64> = conformers_of(&mol)
            .unwrap()
            .iter()
            .map(|(_, coords)| volume(&mol, coords, chematic::core::AtomIdx(1)).signum())
            .collect();
        assert!(signs.windows(2).all(|pair| pair[0] == pair[1]), "{signs:?}");
    }
}
