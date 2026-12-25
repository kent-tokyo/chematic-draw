//! Operations that return a changed structure.

use wasm_bindgen::prelude::*;
use crate::double_bond;
use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::{dto_to_perceived, chem_to_dto, dto_to_chem, dto_to_coords};

/// Re-layout molecule using chematic's depict engine.
/// Returns updated MoleculeDto with new atom positions, preserving all other properties.
#[wasm_bindgen]
pub fn clean_layout(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::core::AtomIdx;
    use chematic::depict::compute_layout;

    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    if mol.atoms.is_empty() {
        return to_js(&mol);
    }

    // compute_layout returns screen-space Y (Y-down); chem_to_dto takes Y up.
    let layout = compute_layout(&chem_mol);
    let coords: Vec<(f64, f64)> = (0..mol.atoms.len())
        .map(|i| {
            let pt = layout.get(AtomIdx(i as u32));
            (pt.x, -pt.y)
        })
        .collect();
    to_js(&redrawn(mol, &chem_to_dto(&chem_mol, Some(&coords))))
}

fn has_bonded_metal(mol: &chematic::core::Molecule) -> bool {
    // Everything that is not a non-metal or metalloid.
    const NON_METALS: [u8; 24] = [1, 2, 5, 6, 7, 8, 9, 10, 14, 15, 16, 17, 18, 32, 33, 34, 35, 36, 51, 52, 53, 54, 85, 86];
    mol.atoms().any(|(idx, atom)| {
        !NON_METALS.contains(&atom.element.atomic_number()) && !atom.wildcard && mol.degree(idx) > 0
    })
}

fn net_charge(mol: &chematic::core::Molecule) -> i32 {
    mol.atoms().map(|(_, atom)| i32::from(atom.charge)).sum()
}

/// Nitrogens carrying two oxygens, one by a double bond and one charged.
fn nitro_count(mol: &chematic::core::Molecule) -> usize {
    use chematic::core::BondOrder;
    mol.atoms()
        .filter(|(idx, atom)| {
            let oxygens: Vec<_> = mol
                .neighbors(*idx)
                .filter(|(n, _)| mol.atom(*n).element.symbol() == "O")
                .collect();
            atom.element.symbol() == "N"
                && oxygens.iter().any(|(_, b)| mol.bond(*b).order == BondOrder::Double)
                && oxygens.iter().any(|(n, _)| mol.atom(*n).charge < 0)
                && mol.neighbors(*idx).any(|(n, b)| {
                    mol.atom(n).element.symbol() == "C" && mol.bond(b).order == BondOrder::Single
                })
        })
        .count()
}

/// `mol` moved to the positions of `drawn`, which lists the same atoms in the
/// same order. Wedges depend on where the neighbours lie, so take its wedges too.
fn redrawn(mut mol: MoleculeDto, drawn: &MoleculeDto) -> MoleculeDto {
    let index: std::collections::HashMap<u32, usize> =
        mol.atoms.iter().enumerate().map(|(i, a)| (a.id, i)).collect();
    for (atom, moved) in mol.atoms.iter_mut().zip(&drawn.atoms) {
        atom.x = moved.x;
        atom.y = moved.y;
    }
    for bond in &mut mol.bonds {
        let (Some(&from), Some(&to)) = (index.get(&bond.from), index.get(&bond.to)) else {
            continue;
        };
        let ends = [(from as u32, to as u32), (to as u32, from as u32)];
        if let Some(new) = drawn.bonds.iter().find(|b| ends.contains(&(b.from, b.to))) {
            if new.from == to as u32 {
                std::mem::swap(&mut bond.from, &mut bond.to);
            }
            bond.stereo = new.stereo;
            bond.either = new.either;
        }
    }
    mol
}

/// Standardize molecule: neutralize charges, remove explicit H, apply canonical tautomer.
#[wasm_bindgen]
pub fn standardize_molecule(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::chem::{StandardizeOptions, standardize};

    let mol: MoleculeDto = from_js(mol_json)?;
    // Rings first: the tautomer step would otherwise take a drawn benzene apart.
    let chem_mol = dto_to_perceived(&mol)?;
    // Standardizing breaks a metal's bonds to its ligands: leave complexes be.
    if has_bonded_metal(&chem_mol) {
        return to_js(&mol);
    }

    let opts = StandardizeOptions {
        canonical_tautomer: true,
        neutralize_charges: true,
        remove_explicit_h: true,
        largest_fragment_only: false,
        zwitterion_handling: chematic::chem::ZwitterionHandling::Normalize,
    };

    let mut opts = opts;
    let mut standardized = standardize(&chem_mol, &opts);
    // Neutralizing one side of a salt leaves the other charged: keep the salt.
    if net_charge(&standardized).abs() > net_charge(&chem_mol).abs() {
        opts.neutralize_charges = false;
        standardized = standardize(&chem_mol, &opts);
    }
    // A nitro group is not to be rewritten as its aci tautomer.
    if nitro_count(&standardized) < nitro_count(&chem_mol) {
        opts.canonical_tautomer = false;
        standardized = standardize(&chem_mol, &opts);
    }
    let mut result = chem_to_dto(&standardized, None);
    if !mol.bonds.iter().any(|b| b.order == 4) {
        crate::reaction::kekulize_dto(&mut result);
    }
    to_js(&result)
}

/// Detect crossing bonds in 2D layout. Returns count of bond crossings.
#[wasm_bindgen]
pub fn detect_layout_crossings(mol_json: &JsValue) -> Result<usize, JsValue> {
    use chematic::depict::{compute_layout, detect_crossings};

    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    let layout = compute_layout(&chem_mol);

    Ok(detect_crossings(&layout, &chem_mol).len())
}

/// Invert stereocenter (R ↔ S) at given atom ID.
#[wasm_bindgen]
pub fn invert_stereocenter(mol_json: &JsValue, atom_id: u32) -> Result<JsValue, JsValue> {
    use chematic::chem::invert_stereocenter as invert_stereo;
    use chematic::core::AtomIdx;
    use std::collections::HashMap;

    let mol: MoleculeDto = from_js(mol_json)?;
    // E/Z is what the drawing shows: move the atoms rather than edit a code.
    let mut mirrored = mol.clone();
    if double_bond::mirror_end(&mut mirrored, atom_id) {
        double_bond::code_double_bonds(&mut mirrored, double_bond::Which::Stated);
        return serde_wasm_bindgen::to_value(&mirrored)
            .map_err(|e| JsValue::from_str(&format!("Serialization failed: {e}")));
    }
    let chem_mol = dto_to_chem(&mol)?;

    // Build mapping from canvas atom ID to AtomIdx
    let id_to_idx: HashMap<u32, usize> = mol
        .atoms
        .iter()
        .enumerate()
        .map(|(i, atom)| (atom.id, i))
        .collect();

    let idx = id_to_idx
        .get(&atom_id)
        .ok_or_else(|| JsValue::from_str(&format!("Atom ID {} not found", atom_id)))?;

    let coords = dto_to_coords(&mol);
    let inverted = invert_stereo(&chem_mol, AtomIdx(*idx as u32));
    let mut result = chem_to_dto(&inverted, Some(&coords));

    // `Chirality` is an upstream internal side-channel and is intentionally
    // not part of MoleculeDto. For tetrahedral centers the public DTO
    // representation is the wedge/hash direction, so preserve the inversion
    // across the WASM boundary by toggling one incident wedge/hash bond. The
    // double-bond path has no incident wedge and keeps the upstream result.
    if let Some(source_bond) = mol
        .bonds
        .iter()
        .find(|bond| bond.stereo != 0 && (bond.from == atom_id || bond.to == atom_id))
        && let Some(result_bond) = result.bonds.iter_mut().find(|bond| {
            (bond.from == source_bond.from && bond.to == source_bond.to)
                || (bond.from == source_bond.to && bond.to == source_bond.from)
        }) {
            result_bond.stereo = if source_bond.stereo == 1 { 2 } else { 1 };
        }

    to_js(&result)
}

/// Enumerate all stereoisomers of a molecule.
#[wasm_bindgen]
pub fn enumerate_stereoisomers(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::chem;

    let dto: MoleculeDto = from_js(mol_json)?;

    let chem_mol = dto_to_chem(&dto)?;
    let coords = dto_to_coords(&dto);

    // enumerate_stereoisomers returns Vec<Molecule> directly (not Result)
    let isomers = chem::enumerate_stereoisomers(&chem_mol);

    let dtos: Vec<MoleculeDto> = isomers
        .iter()
        .map(|iso| chem_to_dto(iso, Some(&coords)))
        .collect();

    to_js(&dtos)
}
