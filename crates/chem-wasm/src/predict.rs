//! Estimates and name reading done by the engine: NMR shifts of a drawing and
//! structures from English systematic names.

use chematic::chem::{
    H1SplittingReport, NmrNucleus, NmrShiftReport, UnsupportedShift, predict_h1_splitting,
    predict_nmr_shifts,
};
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
    /// First-order splitting of a 1H signal: `t`, `dd`, … or `m`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multiplicity: Option<String>,
    /// Typical J ranges in Hz, one per coupling that shapes the pattern.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub couplings: Vec<NmrCoupling>,
}

#[derive(Serialize)]
pub struct NmrCoupling {
    pub kind: &'static str,
    pub hydrogens: u32,
    pub j_min: f64,
    pub j_max: f64,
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
            multiplicity: None,
            couplings: Vec::new(),
        })
        .collect();
    signals.sort_by(|a, b| b.shift.total_cmp(&a.shift));
    NmrSpectrumEstimate {
        signals,
        unsupported: skipped(report.unsupported),
    }
}

fn skipped(unsupported: Vec<UnsupportedShift>) -> Vec<NmrSkipped> {
    unsupported
        .into_iter()
        .map(|u| NmrSkipped { atom: u.atom.0, reason: u.reason.code() })
        .collect()
}

/// Add the splitting to the shift estimates, which carry the uncertainty.
fn with_splitting(mut spectrum: NmrSpectrumEstimate, report: H1SplittingReport) -> NmrSpectrumEstimate {
    for split in report.signals {
        let atoms: Vec<u32> = split.atoms.iter().map(|atom| atom.0).collect();
        let Some(signal) = spectrum.signals.iter_mut().find(|signal| signal.atoms == atoms) else {
            continue;
        };
        signal.multiplicity = Some(split.multiplicity);
        signal.couplings = split
            .couplings
            .iter()
            .map(|c| NmrCoupling {
                kind: c.kind.code(),
                hydrogens: c.hydrogens as u32,
                j_min: c.j_min,
                j_max: c.j_max,
            })
            .collect();
    }
    spectrum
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
    let splitting =
        predict_h1_splitting(&molecule).map_err(|error| JsValue::from_str(&error.to_string()))?;
    to_js(&NmrEstimate {
        carbon: run(NmrNucleus::Carbon13)?,
        proton: with_splitting(run(NmrNucleus::Hydrogen1)?, splitting),
    })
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
        let picoline = chematic::smiles::parse("Cc1ccccn1").unwrap();
        assert_eq!(
            english_name_to_smiles("2-methylpyridine"),
            chematic::smiles::canonical_smiles(&picoline)
        );
        assert_eq!(english_name_to_smiles("not a compound"), "");
        let benzene = chematic::smiles::parse("c1ccccc1").unwrap();
        let carbon = spectrum(predict_nmr_shifts(&benzene, NmrNucleus::Carbon13).unwrap());
        assert_eq!(carbon.signals.len(), 1);
        assert!((carbon.signals[0].shift - 128.4).abs() < 5.0);
    }

    #[test]
    fn splits_the_protons_of_ethyl_acetate() {
        let molecule = chematic::smiles::parse("CC(=O)OCC").unwrap();
        let proton = with_splitting(
            spectrum(predict_nmr_shifts(&molecule, NmrNucleus::Hydrogen1).unwrap()),
            predict_h1_splitting(&molecule).unwrap(),
        );
        let patterns: Vec<_> =
            proton.signals.iter().map(|s| s.multiplicity.as_deref().unwrap()).collect();
        assert_eq!(patterns, ["q", "s", "t"]);
        assert_eq!((proton.signals[0].couplings[0].j_min, proton.signals[0].couplings[0].j_max), (6.0, 8.0));
    }
}
