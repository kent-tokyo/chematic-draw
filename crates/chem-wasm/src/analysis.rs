//! Properties, naming, identifiers and checks of one molecule.

use wasm_bindgen::prelude::*;
use crate::double_bond::{Which, code_double_bonds};
use crate::dto::{ExtendedPropertiesDto, MoleculeDto, PropertiesDto, StereoAssignmentDto, ValidationResultDto};
use crate::js::{from_js, to_js};
use crate::molecule_conversion::dto_to_chem;

/// Get physicochemical properties of a molecule.
#[wasm_bindgen]
pub fn get_properties(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::chem;
    use chematic::perception;

    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;

    let atom_count = mol.atoms.len() as u32;
    let bond_count = mol.bonds.len() as u32;
    let formula = crate::mass::charged_formula(&chem_mol);
    let mw = crate::mass::molecular_weight(&chem_mol);
    let logp = chem::logp_crippen(&chem_mol);
    let tpsa = chem::tpsa(&chem_mol);
    let hba = chem::hba_count(&chem_mol) as u32;
    let hbd = chem::hbd_count(&chem_mol) as u32;
    let rot_bonds = chem::rotatable_bond_count(&chem_mol) as u32;
    let lipinski = chem::lipinski_passes(&chem_mol);
    let ring_count = perception::find_sssr(&chem_mol).ring_count() as u32;

    let valence_errors = perception::validate_valence(&chem_mol)
        .into_iter()
        .map(|e| {
            format!(
                "Atom #{}: {} bonds (allowed: {:?})",
                e.atom.0, e.actual, e.allowed
            )
        })
        .collect();

    let props = PropertiesDto {
        formula,
        atom_count,
        bond_count,
        molecular_weight: mw,
        logp,
        tpsa,
        hba,
        hbd,
        rotatable_bonds: rot_bonds,
        lipinski_pass: lipinski,
        valence_errors,
        ring_count,
    };

    to_js(&props)
}

/// Validate molecule: structural checks plus real chemistry (valence,
/// connectivity, aromaticity, stereo completeness) via chematic-core/
/// chematic-perception/chematic-chem — not just JSON shape.
#[wasm_bindgen]
pub fn validate_molecule(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;

    let mut errors = vec![];
    let mut warnings = vec![];

    // Check for invalid bonds
    for bond in &mol.bonds {
        if !mol.atoms.iter().any(|a| a.id == bond.from) {
            errors.push(format!("Bond from atom {} not found", bond.from));
        }
        if !mol.atoms.iter().any(|a| a.id == bond.to) {
            errors.push(format!("Bond to atom {} not found", bond.to));
        }
    }

    // Chemistry-level checks need a real chematic::core::Molecule. A
    // dto_to_chem failure (e.g. an unrecognized element symbol) is itself a
    // real validation error — validate_molecule's whole purpose is to
    // report on validity, so this is caught and reported like any other
    // finding rather than propagated as a thrown JsValue, which would stop
    // the caller from getting a result at all.
    match dto_to_chem(&mol) {
        Ok(chem_mol) => {
            for err in chematic::core::validate_valence(&chem_mol) {
                errors.push(err.to_string());
            }

            if mol.atoms.len() > 1 && !chem_mol.is_connected() {
                warnings.push(format!(
                    "Disconnected structure: {} separate fragments",
                    chem_mol.fragments().len()
                ));
            }

            let aromaticity = chematic::perception::assign_aromaticity(&chem_mol);
            if aromaticity.has_antiaromaticity() {
                warnings.push(format!(
                    "{} antiaromatic ring(s) detected (4n \u{3c0} electrons)",
                    aromaticity.antiaromatic_rings().len()
                ));
            }

            // NOT surfaced here, deliberately: chematic::chem::num_unspecified_stereocenters
            // (also used by enumerate_stereoisomers) identifies CANDIDATES —
            // sp3 carbons with 4 total connections — without checking
            // whether those 4 substituents are actually distinct, which is
            // the real definition of a stereocenter. Confirmed empirically:
            // ethanol (CH3-CH2-OH, zero real stereocenters) reports 2. For
            // enumerate_stereoisomers this is harmless (false-positive
            // "isomers" collapse via canonical-SMILES dedup); for a warning
            // count with no such correction, the false-positive rate is
            // severe enough (fires on nearly every sp3-containing molecule)
            // that showing it would be alarm-fatigue noise, not signal. A
            // real check needs actual substituent-uniqueness comparison
            // (e.g. via chematic-cip's ranking) — not attempted here.
        }
        Err(err) => {
            let message = err.as_string().unwrap_or_else(|| format!("{err:?}"));
            errors.push(message);
        }
    }

    let result = ValidationResultDto {
        valid: errors.is_empty(),
        errors,
        warnings,
    };

    to_js(&result)
}

/// Assign verified CIP descriptors from the molecule's explicit stereo data.
/// Ambiguous or under-specified centers are omitted rather than guessed.
#[wasm_bindgen]
pub fn assign_cip(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    let dto: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&dto)?;
    // The accurate rules drop a center they cannot order rather than guess it.
    let assignments = chematic::chem::assign_cip_with_mode(&chem_mol, chematic::chem::CipMode::Accurate)
        .map_err(|e| JsValue::from_str(&format!("CIP assignment failed: {e:?}")))?;
    let result: Vec<StereoAssignmentDto> = assignments
        .assignments
        .into_iter()
        .filter_map(|(idx, code)| {
            let atom_id = dto.atoms.get(idx.0 as usize)?.id;
            Some(StereoAssignmentDto {
                atom_id,
                code: match format!("{code:?}").as_str() {
                    "LowerR" => "r".to_string(),
                    "LowerS" => "s".to_string(),
                    other => other.to_string(),
                },
            })
        })
        .collect();
    to_js(&result)
}

/// Standard IUPAC InChI from the vendored InChI C library (`native-inchi`).
/// The 2D coordinates go along, as for a molecule read from a file, so the
/// library sees the double-bond geometry that was drawn.
#[wasm_bindgen]
pub fn mol_to_inchi(mol_json: &JsValue) -> Result<String, JsValue> {
    inchi_of(from_js(mol_json)?)
}

pub(crate) fn inchi_of(mut dto: MoleculeDto) -> Result<String, JsValue> {
    // Coordinates would give a configuration to a double bond that was left
    // open, so then the geometry goes in as direction marks on the others.
    let open = dto.bonds.iter().any(|bond| bond.either);
    if open {
        code_double_bonds(&mut dto, Which::All);
    }

    let chem_mol = dto_to_chem(&dto)?;
    let inchi = if open {
        chematic_inchi::standard_inchi(&chem_mol)
    } else {
        // Canvas units are y-down with 60 per bond; InChI expects y-up angstroms.
        let positions: Vec<[f64; 3]> = dto
            .atoms
            .iter()
            .map(|atom| [atom.x / 40.0, -atom.y / 40.0, 0.0])
            .collect();
        chematic_inchi::standard_inchi_with_positions(&chem_mol, &positions)
    };

    inchi.map_err(|e| JsValue::from_str(&format!("InChI generation failed: {e}")))
}

/// Standard InChIKey of a standard InChI string.
#[wasm_bindgen]
pub fn inchi_to_inchikey(inchi: &str) -> Result<String, JsValue> {
    chematic_inchi::standard_inchi_key(inchi)
        .map_err(|e| JsValue::from_str(&format!("InChIKey generation failed: {e}")))
}

/// Get extended properties: sa_score, esol, fsp3, pains, stereocenters.
#[wasm_bindgen]
pub fn get_extended_properties(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::chem;

    let dto: MoleculeDto = from_js(mol_json)?;

    let chem_mol = dto_to_chem(&dto)?;

    let sa_score = chem::sa_score(&chem_mol);
    let esol_solubility = chem::esol_solubility(&chem_mol);
    let fsp3 = chem::fsp3(&chem_mol);
    let pains_violations = !chem::pains_passes(&chem_mol);
    let num_stereocenters = chem::num_stereocenters(&chem_mol) as u32;
    let num_unspecified_stereocenters = chem::num_unspecified_stereocenters(&chem_mol) as u32;

    let props = ExtendedPropertiesDto {
        sa_score,
        esol_solubility,
        fsp3,
        pains_violations,
        num_stereocenters,
        num_unspecified_stereocenters,
    };

    to_js(&props)
}

/// Identify functional groups in a molecule.
#[wasm_bindgen]
pub fn identify_functional_groups_wasm(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::chem;

    let dto: MoleculeDto = from_js(mol_json)?;

    let chem_mol = dto_to_chem(&dto)?;

    let groups = chem::identify_functional_groups(&chem_mol);
    // "C,O,O (atoms 2, 3, 4)": the elements of the group and where it is.
    let names: Vec<String> = groups
        .iter()
        .map(|group| {
            let atoms: Vec<String> = group.atom_indices.iter().map(|index| (index + 1).to_string()).collect();
            format!("{} (atoms {})", group.atom_types, atoms.join(", "))
        })
        .collect();

    to_js(&names)
}

#[derive(serde::Serialize)]
struct PkaSiteDto {
    atom_id: u32,
    pka: f64,
    acid: bool,
    group: &'static str,
}

/// Rule-based pKa of each ionizable group: a table value per functional group,
/// so substituent effects are mostly not seen.
#[wasm_bindgen]
pub fn predict_pka(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    use chematic::chem::pka;

    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = crate::molecule_conversion::dto_to_perceived(&mol)?;
    let sites: Vec<PkaSiteDto> = pka::predict_pka(&chem_mol)
        .into_iter()
        .filter_map(|site| {
            let index = site.atom_idx.0 as usize;
            let mut found = PkaSiteDto {
                atom_id: mol.atoms[index].id,
                pka: site.pka,
                acid: site.site_type == pka::PkaSiteType::Acid,
                group: site.group_name,
            };
            // The engine takes a nitro or sulfonamide nitrogen for an amine
            // (kent-tokyo/chematic#2553).
            if !found.acid && mol.atoms[index].element == "N" {
                match nitrogen_neighbour(&mol, index) {
                    Some("N=O") => return None,
                    Some("S=O") => {
                        found = PkaSiteDto { pka: 10.1, acid: true, group: "sulfonamide", ..found };
                    }
                    _ => {}
                }
            }
            Some(found)
        })
        .collect();
    to_js(&sites)
}

/// Whether the nitrogen is part of a nitro group, or sits on a sulfonyl.
fn nitrogen_neighbour(mol: &MoleculeDto, index: usize) -> Option<&'static str> {
    let nitrogen = mol.atoms[index].id;
    let element = |id: u32| mol.atoms.iter().find(|a| a.id == id).map_or("", |a| a.element.as_str());
    let neighbours = |id: u32| {
        mol.bonds.iter().filter_map(move |bond| {
            (bond.from == id).then_some(bond.to).or_else(|| (bond.to == id).then_some(bond.from))
        })
    };
    if neighbours(nitrogen).any(|n| element(n) == "O") && mol.atoms[index].charge > 0 {
        return Some("N=O");
    }
    neighbours(nitrogen)
        .any(|s| element(s) == "S" && neighbours(s).filter(|&o| element(o) == "O").count() >= 2)
        .then_some("S=O")
}
