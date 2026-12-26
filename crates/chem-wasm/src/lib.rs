//! chematic → WASM bridge for Electron renderer.
//!
//! **Y-coordinate convention (critical):** All `AtomDto.y` and coordinate arrays are in
//! screen-space (Y-down). When calling chematic functions, Y is negated internally to
//! chemistry convention (Y-up). The TS side never sees chemistry Y-up coordinates.

mod analysis;
mod appearance;
mod atom_map;
mod document_adapters;
mod double_bond;
mod dto;
mod figure;
mod fingerprint;
mod formats;
mod from_3d;
mod helm;
mod interchange;
mod crosslink;
mod js;
mod mass;
mod molecule_conversion;
mod predict;
mod reaction;
mod reaction_api;
mod search;
mod sequence;
mod semantic;
mod structure3d;
#[cfg(test)]
mod tests;
mod three_d;
mod transform;

pub use dto::*;

// Names the sibling modules and the tests reach through the crate root.
#[cfg(test)]
use fingerprint::{
    bitvec_to_hex, decode_fingerprint_pair, dice_similarity, fingerprint_with_metadata,
    hex_to_bitvec, tanimoto_similarity,
};
use molecule_conversion::{dto_to_chem, dto_to_perceived};
#[cfg(test)]
use reaction::{execute_reaction, execute_reaction_many, ReactionError, ReactionOutcome};
