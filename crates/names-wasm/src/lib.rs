//! Naming, offline and loaded only when needed: English names to structures by
//! chematic's naming rules, and structures to IUPAC names. The name tables are
//! in `dict-wasm`.

use wasm_bindgen::prelude::*;

/// SMILES for an English chemical name read by its rules (no table), or an
/// empty string when it cannot be read. It never guesses.
#[wasm_bindgen]
pub fn english_name_to_smiles(name: &str) -> String {
    chematic::chem::name_to_mol(name)
        .map(|molecule| chematic::smiles::canonical_smiles(&molecule))
        .unwrap_or_default()
}

/// The IUPAC name of a SMILES structure, with R/S and E/Z where they can be
/// placed, or an empty string when the engine cannot name it.
///
/// With a stereocentre left open, a descriptor written without a locant could
/// be read as belonging to the open centre, so the plain name is given.
#[wasm_bindgen]
pub fn smiles_to_name(smiles: &str) -> String {
    let Ok(mut molecule) = chematic::smiles::parse(smiles) else {
        return String::new();
    };
    chematic::perception::aromatize(&mut molecule);
    let stereo = if chematic::chem::num_unspecified_stereocenters(&molecule) == 0 {
        chematic::chem::iupac_name_stereo(&molecule).ok()
    } else {
        None
    };
    stereo
        .or_else(|| chematic::iupac::name(&molecule).ok())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::{english_name_to_smiles, smiles_to_name};

    #[test]
    fn reads_an_english_name_by_its_rules() {
        assert_eq!(english_name_to_smiles("ethyl acetate"), "CC(=O)OCC");
        assert_eq!(english_name_to_smiles("not a compound"), "");
    }

    #[test]
    fn states_descriptors_only_when_every_centre_is_set() {
        assert_eq!(smiles_to_name("C[C@@H](O)CC"), "(R)-butan-2-ol");
        // The other centre is open: "(R)-" would not say which one it means.
        assert!(!smiles_to_name("C[C@@H](O)C(N)CC").starts_with('('));
    }
}
