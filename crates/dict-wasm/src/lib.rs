//! Names to structures from one of chematic's offline tables (Wikidata, CC0).
//! Build with `cjk` (Japanese, Chinese, Korean) or `en` (English, trivial
//! names included).

use wasm_bindgen::prelude::*;

/// Structures recorded under `name`, as a JSON array of SMILES. Several
/// entries mean the name is ambiguous; an empty array means it is unknown.
#[wasm_bindgen]
pub fn lookup_name(name: &str) -> String {
    serde_json::Value::from(structures(name)).to_string()
}

fn structures(name: &str) -> Vec<String> {
    #[allow(unused_mut)]
    let mut found: Vec<String> = Vec::new();
    #[cfg(any(feature = "cjk", feature = "en"))]
    {
        #[cfg(feature = "cjk")]
        let table = chematic_resolver::Dictionary::cjk();
        #[cfg(not(feature = "cjk"))]
        let table = chematic_resolver::Dictionary::english();
        for entry in table.lookup(name) {
            if let Some(smiles) = entry.smiles.first()
                && !found.contains(smiles)
            {
                found.push(smiles.clone());
            }
        }
    }
    let _ = name;
    found
}

#[cfg(all(test, feature = "cjk"))]
mod cjk_tests {
    #[test]
    fn finds_a_japanese_name_and_rejects_an_unknown_one() {
        assert_eq!(super::structures("アスピリン").len(), 1);
        assert!(super::structures("存在しない化合物").is_empty());
    }
}

#[cfg(all(test, feature = "en", not(feature = "cjk")))]
mod en_tests {
    #[test]
    fn finds_a_trivial_name() {
        assert_eq!(super::structures("Aspirin").len(), 1);
        assert_eq!(super::structures("caffeine").len(), 1);
    }
}
