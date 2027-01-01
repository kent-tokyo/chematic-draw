//! Data crossing the WASM boundary, serialized with `serde_wasm_bindgen`.

use serde::{Deserialize, Serialize};

/// `element` is ALWAYS a real periodic-table symbol ("C", "N", "Cl", ...) —
/// never a depiction label ("CH3", "OH", "") and never an R-group token
/// ("R", "R1", "*"). It is the chemical meaning of the atom and is what
/// every WASM function that takes a `MoleculeDto` as input requires.
///
/// `display_label` is a separate, purely cosmetic field: the condensed
/// label a 2D renderer would show (e.g. "CH3" for a terminal methyl, ""
/// to suppress the label entirely for a skeletal interior carbon). It is a
/// derived value — it depends on bonding, implicit H, and aromaticity, so
/// it goes stale the instant the structure is edited — and must never be
/// used as input to chemistry: nothing in this file parses it, and no
/// caller should either.
///
/// `wildcard` marks an R-group, generic query atom or variable-attachment
/// atom. When true, `element` is a meaningless placeholder; check
/// `wildcard` before trusting `element`. `wildcard_label` carries the
/// label chematic keeps beside the wildcard: a ChemDraw generic query label
/// (`A`, `AH`, `Q`, `QH`, `X`, `XH`, `M`, `MH`, `G`), an element list
/// (`[C,N,O]`, `[!C,N,O]` for "not these") or an R-group (`R`, `R1`…).
/// `None` is a plain `*`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AtomDto {
    pub id: u32,
    pub element: String,
    pub x: f64,
    pub y: f64,
    pub charge: i8,
    pub atom_map: u16,
    /// Explicit hydrogen count. Required to correctly round-trip an
    /// aromatic heteroatom whose implicit-H count can't be inferred from
    /// ring topology alone (e.g. pyrrole-type N, which donates its lone
    /// pair and carries an H, vs. pyridine-type N, which doesn't) — see
    /// `chem_to_dto`/`dto_to_chem`. `#[serde(default)]` so DTOs built
    /// before this field existed (tests, hand-built fixtures) still
    /// deserialize; `None` means "let chematic infer it," which is only
    /// correct when there's no aromatic-heteroatom ambiguity to resolve.
    #[serde(default)]
    pub hydrogen_count: Option<u8>,
    #[serde(default)]
    pub wildcard: bool,
    /// Generic query or R-group label of a wildcard atom (see above).
    #[serde(default)]
    pub wildcard_label: Option<String>,
    #[serde(default)]
    pub display_label: Option<String>,
    /// Mass number of a specific isotope (e.g. `13` for ¹³C), or `None` for
    /// the natural-abundance element. `#[serde(default)]` for the same
    /// reason as `hydrogen_count`: older DTOs without this field still
    /// deserialize, defaulting to "no isotope specified."
    #[serde(default)]
    pub isotope: Option<u16>,
    /// Unpaired electrons: how many hydrogens `hydrogen_count` is short of
    /// the normal valence (`1` for a doublet radical, `2` for a carbene).
    /// Absent when there are none. Output only: chematic has no radical
    /// field, so `dto_to_chem` reads the radical from `hydrogen_count`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub radical: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BondDto {
    pub id: u32,
    pub from: u32,
    pub to: u32,
    pub order: u8,  // 0=Hydrogen bond, 1=Single, 2=Double, 3=Triple, 4=Aromatic
    pub stereo: u8, // 0=None, 1=WedgeUp, 2=WedgeDown
    /// A double bond whose E/Z the source left open. The drawing does not
    /// state it, and saved files mark it "either".
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub either: bool,
    /// A query bond, by its name in `QUERY_BONDS` (`any`, `single-or-double`,
    /// ...). `order` is the order it is drawn and calculated with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub query: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoleculeDto {
    pub atoms: Vec<AtomDto>,
    pub bonds: Vec<BondDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropertiesDto {
    pub formula: String,
    pub atom_count: u32,
    pub bond_count: u32,
    pub molecular_weight: f64,
    pub logp: f64,
    pub tpsa: f64,
    pub hba: u32,
    pub hbd: u32,
    pub rotatable_bonds: u32,
    pub lipinski_pass: bool,
    pub valence_errors: Vec<String>,
    pub ring_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtendedPropertiesDto {
    pub sa_score: f64,
    pub esol_solubility: f64,
    pub fsp3: f64,
    pub pains_violations: bool,
    pub num_stereocenters: u32,
    pub num_unspecified_stereocenters: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct StereoAssignmentDto {
    pub atom_id: u32,
    pub code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Atom3dDto {
    pub id: u32,
    pub element: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Coords3dDto {
    pub atoms: Vec<Atom3dDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ValidationResultDto {
    pub valid: bool,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McsResultDto {
    pub common_atoms: Vec<u32>,
    pub common_bonds: Vec<u32>,
    pub similarity: f64,
    /// The time budget (milliseconds) applied to the search. The result may be a
    /// partial best-effort match rather than the true maximum for structures complex
    /// enough to exhaust this budget.
    pub search_budget_ms: u64,
}
