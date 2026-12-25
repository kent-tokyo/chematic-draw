//! WASM entry points for SMIRKS reactions.

use wasm_bindgen::prelude::*;
use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::{dto_to_perceived, free_hydrogens};
use crate::reaction::{ReactionOutcome, execute_reaction, execute_reaction_many};

/// Execute SMIRKS-based reaction template on a molecule.
///
/// Returns a tagged [`ReactionOutcome`] on success — `applied`, `no_match`,
/// `invalid_reaction`, and `unsupported_chemistry` are all `Ok` values here.
/// `Err` is reserved for FFI-level failures that happen before any chemistry
/// is attempted (malformed input JSON).
#[wasm_bindgen]
pub fn run_reactants(mol_json: &JsValue, smirks: &str) -> Result<JsValue, JsValue> {
    let dto: MoleculeDto = from_js(mol_json)?;

    let chem_mol = free_hydrogens(dto_to_perceived(&dto)?);

    let mut outcome: ReactionOutcome = execute_reaction(&chem_mol, smirks).into();
    outcome.draw_like(std::slice::from_ref(&dto));

    to_js(&outcome)
}

/// Execute a SMIRKS template against an explicit bounded list of reactants.
/// Keeping this separate from `run_reactants` preserves the stable single-
/// molecule API while allowing hosts to use upstream multi-reactant matching.
#[wasm_bindgen]
pub fn run_reactants_multi(mols_json: &JsValue, smirks: &str) -> Result<JsValue, JsValue> {
    const MAX_REACTANTS: usize = 8;
    let dtos: Vec<MoleculeDto> = serde_wasm_bindgen::from_value(mols_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;
    if dtos.is_empty() || dtos.len() > MAX_REACTANTS {
        return Err(JsValue::from_str("Reactant list must contain between 1 and 8 molecules"));
    }
    let chem_molecules: Vec<chematic::core::Molecule> = dtos
        .iter()
        .map(|dto| dto_to_perceived(dto).map(free_hydrogens))
        .collect::<Result<_, _>>()?;
    let references: Vec<&chematic::core::Molecule> = chem_molecules.iter().collect();
    let mut outcome: ReactionOutcome = execute_reaction_many(&references, smirks).into();
    outcome.draw_like(&dtos);
    to_js(&outcome)
}
