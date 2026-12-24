//! Estimates and name reading done by the engine: NMR shifts of a drawing and
//! structures from English systematic names.

use chematic::chem::{NmrNucleus, NmrShiftReport, predict_nmr_shifts};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::dto_to_chem;

#[derive(Serialize)]
pub struct NmrSignal {
    /// Indices into the atoms of the drawing that was passed in.
    pub atoms: Vec<u32>,
    pub nuclei: u32,
    pub shift: f64,
    pub uncertainty: f64,
}

#[derive(Serialize)]
pub struct NmrSkipped {
    pub atom: u32,
    pub reason: &'static str,
}

#[derive(Serialize)]
pub struct NmrSpectrumEstimate {
    pub signals: Vec<NmrSignal>,
    pub unsupported: Vec<NmrSkipped>,
}

#[derive(Serialize)]
pub struct NmrEstimate {
    pub carbon: NmrSpectrumEstimate,
    pub proton: NmrSpectrumEstimate,
}

fn spectrum(report: NmrShiftReport) -> NmrSpectrumEstimate {
    let mut signals: Vec<NmrSignal> = report
        .predictions
        .into_iter()
        .map(|p| NmrSignal {
            atoms: p.atoms.iter().map(|atom| atom.0).collect(),
            nuclei: p.nuclei as u32,
            shift: p.shift,
            uncertainty: p.uncertainty,
        })
        .collect();
    signals.sort_by(|a, b| b.shift.total_cmp(&a.shift));
    NmrSpectrumEstimate {
        signals,
        unsupported: report
            .unsupported
            .into_iter()
            .map(|u| NmrSkipped { atom: u.atom.0, reason: u.reason.code() })
            .collect(),
    }
}

/// 13C and 1H shift estimates of the whole drawing.
#[wasm_bindgen]
pub fn nmr_estimate(mol_json: &JsValue) -> Result<JsValue, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let molecule = dto_to_chem(&mol)?;
    let run = |nucleus| {
        predict_nmr_shifts(&molecule, nucleus)
            .map(spectrum)
            .map_err(|error| JsValue::from_str(&error.to_string()))
    };
    to_js(&NmrEstimate { carbon: run(NmrNucleus::Carbon13)?, proton: run(NmrNucleus::Hydrogen1)? })
}

/// SMILES for an English systematic name, or an empty string when the engine
/// does not read it. It never guesses.
#[wasm_bindgen]
pub fn english_name_to_smiles(name: &str) -> String {
    chematic::chem::name_to_mol(name)
        .map(|molecule| chematic::smiles::canonical_smiles(&molecule))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_systematic_name_and_estimates_benzene() {
        assert_eq!(english_name_to_smiles("ethyl acetate"), "CC(=O)OCC");
        assert_eq!(english_name_to_smiles("not a compound"), "");
        let benzene = chematic::smiles::parse("c1ccccc1").unwrap();
        let carbon = spectrum(predict_nmr_shifts(&benzene, NmrNucleus::Carbon13).unwrap());
        assert_eq!(carbon.signals.len(), 1);
        assert!((carbon.signals[0].shift - 128.4).abs() < 5.0);
    }
}
