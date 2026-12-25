//! Japanese, Chinese, Korean and English compound names to structures, offline.
//! The tables are built from Wikidata (CC0) by chematic.

use chematic_resolver::Dictionary;
use wasm_bindgen::prelude::*;

/// Structures recorded under `name`, as a JSON array of SMILES. Several
/// entries mean the name is ambiguous; an empty array means it is unknown.
#[wasm_bindgen]
pub fn lookup_name(name: &str) -> String {
    serde_json::Value::from(structures(name)).to_string()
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
    use super::structures;

    #[test]
    fn finds_a_japanese_name_and_rejects_an_unknown_one() {
        assert_eq!(structures("アスピリン").len(), 1);
        assert!(structures("存在しない化合物").is_empty());
        assert_eq!(structures("Aspirin").len(), 1);
        assert_eq!(structures("caffeine").len(), 1);
    }
}
