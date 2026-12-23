//! Exact mass, elemental composition and isotope pattern of a drawing.

use std::collections::BTreeMap;

use chematic::core::Molecule;
use chematic::core::atomic_weight::{average_atomic_weight, isotope_mass};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::dto_to_chem;

/// Peaks weaker than this, relative to the base peak, are not reported.
const MIN_INTENSITY: f64 = 0.001;

#[derive(Serialize)]
pub struct ElementShare {
    pub symbol: String,
    pub count: u32,
    pub percent: f64,
}

#[derive(Serialize)]
pub struct IsotopePeak {
    pub mass: f64,
    pub intensity: f64,
}

#[derive(Serialize)]
pub struct MassAnalysis {
    pub formula: String,
    pub charge: i32,
    pub molecular_weight: f64,
    pub exact_mass: f64,
    pub elements: Vec<ElementShare>,
    /// Empty when the distribution cannot be computed (no abundance data, or too many peaks).
    pub isotopes: Vec<IsotopePeak>,
}

pub(crate) fn analyze(mol: &Molecule) -> MassAnalysis {
    let mut totals: BTreeMap<&str, (u32, f64)> = BTreeMap::new();
    let mut charge = 0i32;
    let mut add = |symbol, count: u32, weight: f64| {
        let entry = totals.entry(symbol).or_insert((0, 0.0));
        entry.0 += count;
        entry.1 += weight * f64::from(count);
    };
    for (index, atom) in mol.atoms() {
        if atom.wildcard {
            continue;
        }
        charge += i32::from(atom.charge);
        let weight = atom
            .isotope
            .and_then(|number| isotope_mass(atom.element, number))
            .unwrap_or_else(|| average_atomic_weight(atom.element));
        add(atom.element.symbol(), 1, weight);
        let hydrogens = chematic::core::implicit_hcount(mol, index);
        if hydrogens > 0 {
            let hydrogen = chematic::core::Element::H;
            add(hydrogen.symbol(), u32::from(hydrogens), average_atomic_weight(hydrogen));
        }
    }
    let molecular_weight: f64 = totals.values().map(|(_, weight)| weight).sum();
    let elements = totals
        .iter()
        .map(|(symbol, (count, weight))| ElementShare {
            symbol: (*symbol).to_string(),
            count: *count,
            percent: 100.0 * weight / molecular_weight,
        })
        .collect();
    let isotopes = chematic::chem::isotope_distribution_checked(mol, 0.5, 100_000)
        .unwrap_or_default()
        .into_iter()
        .filter(|&(_, intensity)| intensity >= MIN_INTENSITY)
        .map(|(mass, intensity)| IsotopePeak { mass, intensity })
        .collect();
    MassAnalysis {
        formula: mol.total_formula(),
        charge,
        molecular_weight,
        exact_mass: chematic::chem::exact_mass(mol),
        elements,
        isotopes,
    }
}

/// Exact mass, elemental composition and isotope pattern of one drawing.
#[wasm_bindgen]
pub fn mass_analysis(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    to_js(&analyze(&dto_to_chem(&mol)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Expected values are worked out from IUPAC tables, not from chematic.
    #[test]
    fn aspirin_and_chlorobenzene_match_hand_calculation() {
        let aspirin = analyze(&chematic::smiles::parse("CC(=O)Oc1ccccc1C(=O)O").unwrap());
        assert_eq!(aspirin.formula, "C9H8O4");
        assert!((aspirin.exact_mass - 180.042_259).abs() < 2e-5);
        let carbon = aspirin.elements.iter().find(|e| e.symbol == "C").unwrap();
        assert!((carbon.percent - 60.00).abs() < 0.02);
        let chloro = analyze(&chematic::smiles::parse("Clc1ccccc1").unwrap());
        // 37Cl/35Cl = 0.2424/0.7576 = 0.320
        assert!((chloro.isotopes[0].intensity - 1.0).abs() < 1e-9);
        let m2 = chloro.isotopes.iter().find(|p| (p.mass - 114.0).abs() < 0.3).unwrap();
        assert!((m2.intensity - 0.320).abs() < 0.005);
    }
}
