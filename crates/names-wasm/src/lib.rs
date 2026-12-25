//! Compound names, offline and loaded only when needed: names to structures
//! (Wikidata tables, CC0, and chematic's naming rules) and structures to IUPAC
//! names. Naming pulls in the name reader, which is why it lives here.

use chematic_resolver::Dictionary;
use wasm_bindgen::prelude::*;

/// Structures recorded under `name`, as a JSON array of SMILES. Several
/// entries mean the name is ambiguous; an empty array means it is unknown.
#[wasm_bindgen]
pub fn lookup_name(name: &str) -> String {
    serde_json::Value::from(structures(name)).to_string()
}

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

fn structures(name: &str) -> Vec<String> {
    let mut entries = Dictionary::cjk().lookup(name);
    // The English table (trivial names included) is Latin script only.
    if entries.is_empty() && name.is_ascii() {
        entries = Dictionary::english().lookup(name);
    }
    let mut found: Vec<String> = Vec::new();
    for entry in entries {
        if let Some(smiles) = entry.smiles.first()
            && !found.contains(smiles)
        {
            found.push(smiles.clone());
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::{english_name_to_smiles, smiles_to_name, structures};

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

    #[test]
    fn finds_a_japanese_name_and_rejects_an_unknown_one() {
        assert_eq!(structures("アスピリン").len(), 1);
        assert!(structures("存在しない化合物").is_empty());
        assert_eq!(structures("Aspirin").len(), 1);
        assert_eq!(structures("caffeine").len(), 1);
    }
}
