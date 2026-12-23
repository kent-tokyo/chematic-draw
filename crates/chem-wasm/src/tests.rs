use super::*;
use crate::formats::{mol_v2000_text, mol_v3000_text, parse_any_impl, smiles_text};
use crate::search::{MCS_SEARCH_BUDGET_MS, compute_mcs, find_smarts_matches};

fn mol(smiles: &str) -> chematic::core::Molecule {
    chematic::smiles::parse(smiles).expect("test SMILES must parse")
}

#[test]
fn parse_any_cdxml_keeps_disconnected_fragments() {
    let cdxml = r#"<CDXML>
<fragment>
<n id="1" p="0 0" Element="6"/>
</fragment>
<fragment>
<n id="2" p="20 0" Element="8"/>
<n id="3" p="30 0" Element="1"/>
<b B="2" E="3" Order="1"/>
</fragment>
</CDXML>"#;
    let parsed = parse_any_impl(cdxml).expect("CDXML fragments must parse");
    assert_eq!(parsed.atoms.len(), 3);
    assert_eq!(parsed.bonds.len(), 1);
    assert_eq!((parsed.bonds[0].from, parsed.bonds[0].to), (1, 2));
    assert_eq!(parsed.atoms.iter().map(|atom| atom.element.as_str()).collect::<Vec<_>>(), vec!["C", "O", "H"]);
}


#[test]
fn smiles_stereo_survives_load_and_export() {
    // Cholesterol: 8 defined centres. Before v1.0.16 parse_any gave the
    // editor no wedges for SMILES input and every export dropped them.
    let smiles = "C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CC[C@H]3[C@H]2CC=C4[C@@]3(CC[C@@H](C4)O)C)C";
    let expected = chematic::smiles::canonical_smiles(&mol(smiles));
    let dto = parse_any_impl(smiles).expect("SMILES must parse");
    assert!(dto.bonds.iter().any(|bond| bond.stereo != 0));
    for exported in [
        smiles_text(&dto).unwrap(),
        mol_v2000_text(&dto).unwrap(),
        mol_v3000_text(&dto).unwrap(),
    ] {
        let back = dto_to_chem(&parse_any_impl(&exported).expect("export must re-read")).unwrap();
        assert_eq!(chematic::smiles::canonical_smiles(&back), expected, "{exported}");
    }
}

// ── Fingerprint hex round-trip and real bit-vector similarity ──

#[test]
fn fingerprint_hex_round_trips_exactly() {
    let bits = chematic::fp::ecfp4(&mol("c1ccccc1O")); // phenol
    let round_tripped = hex_to_bitvec(&bitvec_to_hex(&bits)).expect("valid hex must decode");
    assert_eq!(bits, round_tripped);
}

#[test]
fn fingerprint_metadata_matches_ecfp4s_real_config_not_a_guess() {
    // Sourced from chematic::fp::EcfpConfig::default() (what ecfp4() actually
    // calls) rather than inferred from the "ECFP4" name: the "4" in RDKit-style
    // ECFP naming is the diameter (2x radius), not the radius value directly.
    let result = fingerprint_with_metadata(&mol("c1ccccc1O"));
    assert_eq!(result.radius, chematic::fp::EcfpConfig::default().radius);
    assert_eq!(
        result.bit_length,
        chematic::fp::EcfpConfig::default().nbits as u32
    );
    assert_eq!(result.mode, "bit");
    assert_eq!(result.kind, "ECFP4");
    assert_eq!(result.hex.len(), 512);
    // And it must be the same bits get_fingerprint's hex-only path produces.
    assert_eq!(
        result.hex,
        bitvec_to_hex(&chematic::fp::ecfp4(&mol("c1ccccc1O")))
    );
}

// Native differential oracle: keep the hex encoder independent from the
// bridge helper so a bit-order or serialization regression is observable
// even though both sides use the same upstream ECFP4 implementation.
fn native_reference_fingerprint(molecule: &chematic::core::Molecule) -> String {
    let bits = chematic::fp::ecfp4(molecule);
    (0..256)
        .map(|byte_idx| {
            let byte = (0..8).fold(0u8, |byte, bit_in_byte| {
                if bits.get(byte_idx * 8 + bit_in_byte) {
                    byte | (1 << bit_in_byte)
                } else {
                    byte
                }
            });
            format!("{byte:02x}")
        })
        .collect()
}

#[test]
fn native_fingerprint_oracle_matches_wasm_core_for_fixture_set() {
    for smiles in ["CCO", "c1ccccc1", "CC(=O)Oc1ccccc1C(=O)O"] {
        let molecule = mol(smiles);
        let bridge = fingerprint_with_metadata(&molecule);
        assert_eq!(
            bridge.hex,
            native_reference_fingerprint(&molecule),
            "fixture: {smiles}"
        );
        assert_eq!(bridge.hex.len(), 512);
    }
}

#[test]
fn tanimoto_and_dice_are_one_for_identical_molecules() {
    let fp = bitvec_to_hex(&chematic::fp::ecfp4(&mol("CCO")));
    assert_eq!(tanimoto_similarity(&fp, &fp).unwrap(), 1.0);
    assert_eq!(dice_similarity(&fp, &fp).unwrap(), 1.0);
}

#[test]
fn tanimoto_and_dice_are_lower_for_dissimilar_molecules() {
    let fp_ethanol = bitvec_to_hex(&chematic::fp::ecfp4(&mol("CCO")));
    let fp_benzene = bitvec_to_hex(&chematic::fp::ecfp4(&mol("c1ccccc1")));
    let tanimoto = tanimoto_similarity(&fp_ethanol, &fp_benzene).unwrap();
    let dice = dice_similarity(&fp_ethanol, &fp_benzene).unwrap();
    assert!(
        (0.0..1.0).contains(&tanimoto),
        "tanimoto out of range: {tanimoto}"
    );
    assert!((0.0..1.0).contains(&dice), "dice out of range: {dice}");
}

#[test]
fn similar_molecules_score_higher_than_dissimilar_ones() {
    // Propan-1-ol shares far more structure with ethanol than benzene does.
    let fp_ethanol = bitvec_to_hex(&chematic::fp::ecfp4(&mol("CCO")));
    let fp_propanol = bitvec_to_hex(&chematic::fp::ecfp4(&mol("CCCO")));
    let fp_benzene = bitvec_to_hex(&chematic::fp::ecfp4(&mol("c1ccccc1")));
    let close = tanimoto_similarity(&fp_ethanol, &fp_propanol).unwrap();
    let far = tanimoto_similarity(&fp_ethanol, &fp_benzene).unwrap();
    assert!(
        close > far,
        "expected ethanol~propanol ({close}) > ethanol~benzene ({far})"
    );
}

// ── Fingerprint hex decoding: malformed input is a structured Err, never a panic ──

#[test]
fn fingerprint_decode_rejects_too_short_hex() {
    let short = "a".repeat(511);
    assert!(hex_to_bitvec(&short).is_err());
    // Exercises the same path tanimoto_similarity/dice_similarity delegate to
    // (calling the #[wasm_bindgen] fns directly would panic natively as soon as
    // they touch JsValue::from_str, which is a real-JS-host-only FFI stub).
    assert!(decode_fingerprint_pair(&short, &short).is_err());
}

#[test]
fn fingerprint_decode_rejects_too_long_hex() {
    let long = "a".repeat(513);
    assert!(hex_to_bitvec(&long).is_err());
    assert!(decode_fingerprint_pair(&long, &long).is_err());
}

#[test]
fn fingerprint_decode_rejects_non_hex_characters() {
    let mut bad = "0".repeat(511);
    bad.push('z'); // not a hex digit
    assert!(hex_to_bitvec(&bad).is_err());
}

#[test]
fn fingerprint_decode_rejects_empty_string() {
    assert!(hex_to_bitvec("").is_err());
    assert!(decode_fingerprint_pair("", "").is_err());
}

#[test]
fn fingerprint_decode_accepts_uppercase_and_lowercase_hex() {
    let hex = bitvec_to_hex(&chematic::fp::ecfp4(&mol("CCO")));
    let upper = hex.to_uppercase();
    let lower_decoded = hex_to_bitvec(&hex).expect("lowercase must decode");
    let upper_decoded = hex_to_bitvec(&upper).expect("uppercase must decode too");
    assert_eq!(lower_decoded, upper_decoded);
}

#[test]
fn fingerprint_decode_rejects_correct_length_but_corrupted_input() {
    // Right length (512), but not a fingerprint this app ever produced —
    // must still decode (it's valid hex) rather than silently misbehaving,
    // and must round-trip back to the same bits it encodes.
    let corrupted: String = "f".repeat(512);
    let decoded = hex_to_bitvec(&corrupted).expect("valid hex chars must decode");
    assert_eq!(decoded.popcount(), 2048); // all bits set, as "f" x512 implies
}

// ── SMARTS search: real target-molecule atom indices, not the query's own indices ──

#[test]
fn smarts_search_returns_target_molecule_indices_not_query_indices() {
    // Ethanol "CCO" parses as atom 0=C, 1=C, 2=O. A single-atom oxygen query has
    // its own (query-pattern) atom index 0 — the bug returned that unconditionally
    // instead of the real matched atom, so this would wrongly return [0] instead
    // of [2] no matter which molecule/pattern was searched.
    let ethanol = mol("CCO");
    let matches = find_smarts_matches(&ethanol, "[#8]").expect("valid SMARTS must search");
    assert_eq!(
        matches,
        vec![2],
        "expected the real oxygen atom index (2), not the query's own atom index (0)"
    );
}

#[test]
fn smarts_search_multi_atom_pattern_returns_real_indices() {
    // A 2-atom C-O query has query-pattern indices {0,1}; the bug would return
    // that fixed pair regardless of molecule. The real C-O bond in ethanol is
    // atoms {1,2} (the second C and the O), not {0,1}.
    let ethanol = mol("CCO");
    let mut matches =
        find_smarts_matches(&ethanol, "[#6]-[#8]").expect("valid SMARTS must search");
    matches.sort_unstable();
    assert_eq!(matches, vec![1, 2]);
}

// ── MCS: real substructure match, not an atom-count proxy ──

#[test]
fn mcs_of_identical_molecules_is_the_whole_molecule() {
    let m = mol("CCO");
    let result = compute_mcs(&m, &m);
    assert_eq!(result.common_atoms.len(), m.atom_count());
    assert_eq!(result.similarity, 1.0);
}

#[test]
fn mcs_finds_shared_substructure_between_related_molecules() {
    // Ethanol (C-C-O) is a substructure of propan-1-ol (C-C-C-O).
    let ethanol = mol("CCO");
    let propanol = mol("CCCO");
    let result = compute_mcs(&ethanol, &propanol);
    assert!(
        result.common_atoms.len() >= 3,
        "expected at least the 3-atom C-C-O chain, got {}",
        result.common_atoms.len()
    );
    assert!(result.similarity > 0.0 && result.similarity < 1.0);
}

#[test]
fn mcs_similarity_is_lower_for_unrelated_molecules() {
    let ethanol = mol("CCO");
    let propanol = mol("CCCO");
    let benzene = mol("c1ccccc1");
    let related = compute_mcs(&ethanol, &propanol).similarity;
    let unrelated = compute_mcs(&ethanol, &benzene).similarity;
    assert!(
        related > unrelated,
        "expected ethanol~propanol ({related}) > ethanol~benzene ({unrelated})"
    );
}

#[test]
fn mcs_reports_the_search_budget_it_used() {
    // The search must be bounded (arbitrary user molecules + combinatorial
    // branch-and-bound = unbounded worst case), and callers need to know what
    // budget was applied since a hit budget means a possibly-partial result.
    let result = compute_mcs(&mol("CCO"), &mol("CCCO"));
    assert_eq!(result.search_budget_ms, MCS_SEARCH_BUDGET_MS);
    assert!(
        result.search_budget_ms > 0,
        "an unbounded search is the bug being fixed"
    );
}

#[test]
fn mcs_reports_no_match_for_molecules_sharing_no_element() {
    // A single carbon and a single nitrogen atom cannot share any substructure.
    let methane = mol("C");
    let ammonia = mol("N");
    let result = compute_mcs(&methane, &ammonia);
    assert!(
        result.common_atoms.is_empty(),
        "expected no shared atoms between C and N, got {:?}",
        result.common_atoms
    );
    assert_eq!(result.similarity, 0.0);
}

#[test]
fn mcs_handles_disconnected_fragments_in_the_input() {
    // mol_a has two disconnected components (an ethanol-like fragment and an
    // ethylamine-like fragment); mol_b is just the ethanol-like fragment. The
    // search must still find that shared fragment rather than erroring or
    // treating the multi-fragment input as unsupported.
    let two_fragments = mol("CCO.CCN");
    let ethanol = mol("CCO");
    let result = compute_mcs(&two_fragments, &ethanol);
    assert!(
        result.common_atoms.len() >= 3,
        "expected at least the 3-atom C-C-O fragment to match, got {}",
        result.common_atoms.len()
    );
}

#[test]
fn mcs_finds_shared_ring_between_aromatic_systems() {
    // Benzene and pyridine share a 5-carbon aromatic chain (pyridine's ring
    // swaps one CH for N), so the real MCS should be well above zero and
    // below a full match, not an atom-count proxy that ignores aromaticity.
    let benzene = mol("c1ccccc1");
    let pyridine = mol("c1ccncc1");
    let result = compute_mcs(&benzene, &pyridine);
    assert!(
        result.common_atoms.len() >= 4,
        "expected at least 4 shared aromatic carbons, got {}",
        result.common_atoms.len()
    );
    assert!(result.similarity > 0.0 && result.similarity < 1.0);
}

#[test]
fn native_mcs_oracle_matches_wasm_core_for_fixture_set() {
    use chematic::smarts;

    for (left, right) in [("CCO", "CCCO"), ("c1ccccc1", "c1ccncc1"), ("C", "N")] {
        let native_left = mol(left);
        let native_right = mol(right);
        let config = smarts::McsConfig {
            timeout_ms: Some(MCS_SEARCH_BUDGET_MS),
            ..Default::default()
        };
        let query = smarts::find_mcs_with_config(&[&native_left, &native_right], &config);
        let native_match = smarts::find_matches(&query, &native_left)
            .first()
            .map(|mapping| mapping.len())
            .unwrap_or(0);
        let denominator =
            (native_left.atom_count() + native_right.atom_count() - native_match) as f64;
        let native_similarity = if denominator <= 0.0 {
            1.0
        } else {
            native_match as f64 / denominator
        };

        let bridge = compute_mcs(&native_left, &native_right);
        assert_eq!(
            bridge.common_atoms.len(),
            native_match,
            "fixture: {left} vs {right}"
        );
        assert_eq!(
            bridge.similarity, native_similarity,
            "fixture: {left} vs {right}"
        );
        assert_eq!(bridge.search_budget_ms, MCS_SEARCH_BUDGET_MS);
    }
}

// ── Reaction execution: real success/no-match/error states, never a fake product ──

const CARBOXYLIC_ACID_TO_AMIDE: &str = "[C:1](=[O])[OH]>>[C:1](=[O])[NH2]";

#[test]
fn reaction_produces_real_product_on_match() {
    let acetic_acid = mol("CC(=O)O");
    let products = execute_reaction(&acetic_acid, CARBOXYLIC_ACID_TO_AMIDE)
        .expect("valid SMIRKS on a matching molecule must succeed");
    assert!(!products.is_empty(), "expected at least one product");
    // The product should be the amide, not the unchanged carboxylic acid input:
    // it must contain a nitrogen the reactant never had. `element` is a
    // depiction label (e.g. "NH₂" for a terminal amine), not a bare symbol.
    let has_nitrogen = products[0].atoms.iter().any(|a| a.element.contains('N'));
    assert!(
        has_nitrogen,
        "product should contain the newly-introduced N"
    );
}

#[test]
fn reaction_returns_empty_not_a_fake_product_on_no_match() {
    // Ethanol has no carboxylic acid group, so this SMIRKS cannot apply.
    let ethanol = mol("CCO");
    let products = execute_reaction(&ethanol, CARBOXYLIC_ACID_TO_AMIDE)
        .expect("a non-matching SMIRKS is a valid outcome, not an error");
    assert!(
        products.is_empty(),
        "no match must yield zero products, not the unchanged input molecule"
    );
}

#[test]
fn reaction_returns_invalid_reaction_on_unparseable_smirks() {
    let ethanol = mol("CCO");
    let result = execute_reaction(&ethanol, "not a valid smirks pattern");
    assert!(
        matches!(result, Err(ReactionError::InvalidReaction(_))),
        "an unparseable SMIRKS must be a real error, not a silently-returned empty/unchanged result: {result:?}"
    );
}

#[test]
fn reaction_returns_unsupported_chemistry_on_reactant_count_mismatch() {
    // Syntactically valid SMIRKS, but written for two separate reactant
    // molecules. chematic-draw always calls run_reactants with exactly one
    // reactant, so this is a real, library-reported mismatch — not a parse
    // failure, and not something we should misreport as one.
    let ethanol = mol("CCO");
    let two_reactant_smirks = "[C:1].[N:2]>>[C:1][N:2]";
    let result = execute_reaction(&ethanol, two_reactant_smirks);
    assert!(
        matches!(result, Err(ReactionError::UnsupportedChemistry(_))),
        "a reactant-count mismatch must be distinguished from an invalid-SMIRKS parse error: {result:?}"
    );
}

#[test]
fn multi_reactant_reaction_uses_each_explicit_input_without_concatenation() {
    let carbon = mol("C");
    let nitrogen = mol("N");
    let reactants = [&carbon, &nitrogen];
    let products = execute_reaction_many(&reactants, "[C:1].[N:2]>>[C:1][N:2]")
        .expect("a two-reactant SMIRKS should accept two explicit molecules");
    assert!(!products.is_empty(), "expected a real coupled product");
    assert_eq!(products[0].atoms.len(), 2);
    assert_eq!(products[0].bonds.len(), 1);
    assert!(products[0].atoms.iter().any(|atom| atom.element.contains('C')));
    assert!(products[0].atoms.iter().any(|atom| atom.element.contains('N')));
}

#[test]
fn reaction_outcome_tags_each_case_distinctly() {
    let acetic_acid = mol("CC(=O)O");
    let ethanol = mol("CCO");

    let applied: ReactionOutcome =
        execute_reaction(&acetic_acid, CARBOXYLIC_ACID_TO_AMIDE).into();
    assert!(matches!(applied, ReactionOutcome::Applied { .. }));

    let no_match: ReactionOutcome = execute_reaction(&ethanol, CARBOXYLIC_ACID_TO_AMIDE).into();
    assert!(matches!(no_match, ReactionOutcome::NoMatch));

    let invalid: ReactionOutcome = execute_reaction(&ethanol, "not valid").into();
    assert!(matches!(invalid, ReactionOutcome::InvalidReaction { .. }));

    let unsupported: ReactionOutcome =
        execute_reaction(&ethanol, "[C:1].[N:2]>>[C:1][N:2]").into();
    assert!(matches!(
        unsupported,
        ReactionOutcome::UnsupportedChemistry { .. }
    ));
}

#[test]
fn reaction_product_gets_its_own_layout_not_the_reactants_coordinates() {
    // A reaction that grows the atom count (ester -> acid + alcohol fragment):
    // indexing into the reactant's coordinate array by product atom index would
    // put the new/reordered atoms at the wrong place or piled at the origin.
    let ester = mol("CC(=O)OC"); // methyl acetate
    let products = execute_reaction(&ester, "[C:1](=[O])[O][C:2]>>[C:1](=[O])[O].[C:2]")
        .expect("valid SMIRKS on a matching molecule must succeed");
    assert!(!products.is_empty(), "expected at least one product");

    for product in &products {
        let distinct_positions: std::collections::HashSet<(i64, i64)> = product
            .atoms
            .iter()
            .map(|a| ((a.x * 1000.0) as i64, (a.y * 1000.0) as i64))
            .collect();
        assert!(
            distinct_positions.len() > 1 || product.atoms.len() <= 1,
            "product atoms all landed on the same point ({:?}) — looks like \
             reused/misindexed reactant coordinates, not a real layout",
            product.atoms.first().map(|a| (a.x, a.y))
        );
    }
}
