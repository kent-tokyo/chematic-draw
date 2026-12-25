//! Substructure search: SMARTS and maximum common substructure.

use wasm_bindgen::prelude::*;
use crate::dto::{McsResultDto, MoleculeDto};
use crate::js::{from_js, to_js};
use crate::molecule_conversion::dto_to_perceived;

/// Pure Rust core of [`smarts_search`], kept free of the wasm/JsValue boundary so
/// it's directly unit-testable.
pub(crate) fn find_smarts_matches(
    chem_mol: &chematic::core::Molecule,
    pattern: &str,
) -> Result<Vec<u32>, String> {
    use chematic::smarts;

    let query_mol =
        smarts::parse_smarts(pattern).map_err(|e| format!("SMARTS parse failed: {e}"))?;
    let config = smarts::MatchConfig {
        use_chirality: true,
        ..Default::default()
    };
    let matches = smarts::find_matches_with_config(&query_mol, chem_mol, &config);

    // find_matches returns Vec<FxHashMap<usize, AtomIdx>>: key = SMARTS pattern atom
    // index (always small sequential ints like 0,1,2…), value = the *target molecule's*
    // real matched AtomIdx. Must use .values(), not .keys() — the query-pattern index
    // isn't a real atom in the user's molecule at all.
    let atoms: std::collections::BTreeSet<u32> = matches
        .into_iter()
        .flat_map(|match_map| match_map.values().map(|idx| idx.0).collect::<Vec<u32>>())
        .collect();
    Ok(atoms.into_iter().collect())
}

/// SMARTS substructure search. Returns array of matched atom indices.
#[wasm_bindgen]
pub fn smarts_search(mol_json: &JsValue, pattern: &str) -> Result<Vec<u32>, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_perceived(&mol)?;
    let matches = find_smarts_matches(&chem_mol, pattern).map_err(|e| JsValue::from_str(&e))?;
    // The canvas selects atoms by their ids, which need not be their positions.
    Ok(matches.into_iter().map(|i| mol.atoms[i as usize].id).collect())
}

/// MCS search is combinatorially explosive (branch-and-bound over the Cartesian
/// product of candidate atom mappings) and this API accepts arbitrary user-drawn
/// molecules, so the search is bounded rather than run to unbounded completion.
///
/// Note: `chematic-smarts` 0.20.1's public API (`find_mcs_with_config`) accepts this
/// deadline and silently returns its best-so-far result when it's hit, but does not
/// expose whether a given run was exhaustive or cut short — that distinction exists
/// only as a private field on its internal search state. Reporting an honest
/// `exhaustive` flag here would require either an upstream API addition (tracked as
/// follow-up) or a wall-clock measurement good enough to guess it, which was judged
/// not worth a new dependency for an approximate answer. `search_budget_ms` is
/// reported instead so callers can show an honest "may be incomplete for complex
/// structures" caveat rather than a fabricated exhaustive/timed-out verdict.
pub(crate) const MCS_SEARCH_BUDGET_MS: u64 = 5_000;

/// Compute the maximum common substructure between two molecules, mapped onto
/// molecule A's atom/bond indices, with an MCS-based Tanimoto similarity score.
/// Pure Rust core of [`find_mcs`], kept free of the wasm/JsValue boundary so it's
/// directly unit-testable.
pub(crate) fn compute_mcs(
    chem_mol_a: &chematic::core::Molecule,
    chem_mol_b: &chematic::core::Molecule,
) -> McsResultDto {
    use chematic::smarts;

    let config = smarts::McsConfig {
        timeout_ms: Some(MCS_SEARCH_BUDGET_MS),
        ..Default::default()
    };

    // find_mcs_with_config returns a QueryMolecule representing the common
    // substructure as an abstract pattern; map it back onto molecule A's atom/bond
    // indices via substructure matching so the UI can highlight the actual shared
    // atoms/bonds.
    let mcs_query = smarts::find_mcs_with_config(&[chem_mol_a, chem_mol_b], &config);
    let matches_a = smarts::find_matches(&mcs_query, chem_mol_a);

    let (common_atoms, common_bonds) = match matches_a.first() {
        Some(atom_map) => {
            let common_atoms: Vec<u32> = atom_map.values().map(|idx| idx.0).collect();
            let common_bonds: Vec<u32> = mcs_query
                .bonds
                .iter()
                .filter_map(|qb| {
                    let a = *atom_map.get(&qb.atom1)?;
                    let b = *atom_map.get(&qb.atom2)?;
                    chem_mol_a
                        .bond_between(a, b)
                        .map(|(bond_idx, _)| bond_idx.0)
                })
                .collect();
            (common_atoms, common_bonds)
        }
        None => (Vec::new(), Vec::new()),
    };

    // MCS-based Tanimoto similarity: |MCS| / (|A| + |B| - |MCS|), using the real
    // common-substructure atom count rather than an atom-count-ratio proxy.
    let a_count = chem_mol_a.atom_count() as f64;
    let b_count = chem_mol_b.atom_count() as f64;
    let mcs_count = common_atoms.len() as f64;
    let denom = a_count + b_count - mcs_count;
    let similarity = if denom <= 0.0 { 1.0 } else { mcs_count / denom };

    McsResultDto {
        common_atoms,
        common_bonds,
        similarity,
        search_budget_ms: MCS_SEARCH_BUDGET_MS,
    }
}

/// Find maximum common substructure (MCS) between two molecules.
#[wasm_bindgen]
pub fn find_mcs(mol_a_json: &JsValue, mol_b_json: &JsValue) -> Result<JsValue, JsValue> {
    let mol_a_dto: MoleculeDto = serde_wasm_bindgen::from_value(mol_a_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;

    let mol_b_dto: MoleculeDto = serde_wasm_bindgen::from_value(mol_b_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;

    let chem_mol_a = dto_to_perceived(&mol_a_dto)?;
    let chem_mol_b = dto_to_perceived(&mol_b_dto)?;

    let result = compute_mcs(&chem_mol_a, &chem_mol_b);

    to_js(&result)
}
