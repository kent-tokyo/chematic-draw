//! One-letter sequences (FASTA) and linear HELM chains as structures.

use chematic::mol::{sequence_to_molecule, SequenceFlavor};

use crate::crosslink;
use crate::molecule_conversion::chem_to_dto;

/// Longer chains lay out as an unreadable drawing.
const MAX_RESIDUES: usize = 100;

/// Whether the text is a FASTA record or a HELM string. A MOL block may also
/// start with ">", so anything with "M  END" is not one.
pub(crate) fn is_sequence(text: &str) -> bool {
    (text.starts_with('>') && !text.contains("M  END"))
        || (["PEPTIDE", "RNA"].iter().any(|kind| text.starts_with(kind)) && text.contains('{'))
}

pub(crate) fn read_sequence(text: &str) -> Result<chematic::core::Molecule, String> {
    if !text.starts_with('>') && is_joined(text) {
        return read_joined(text);
    }
    let (letters, flavor) = if text.starts_with('>') { fasta(text)? } else { helm(text)? };
    build(&letters, flavor)
}

fn build(letters: &str, flavor: SequenceFlavor) -> Result<chematic::core::Molecule, String> {
    if letters.chars().count() > MAX_RESIDUES {
        return Err(format!("sequences of up to {MAX_RESIDUES} residues can be drawn"));
    }
    let built = sequence_to_molecule(letters, flavor).map_err(|e| e.to_string())?;
    Ok(built.molecule().clone())
}

/// Whether the HELM string has more than one chain or a connection.
fn is_joined(text: &str) -> bool {
    let mut sections = text.split('$');
    let polymers = sections.next().unwrap_or_default();
    polymers.contains('|') || sections.next().is_some_and(|connections| !connections.trim().is_empty())
}

/// Several peptide chains and the bonds between their residues.
fn read_joined(text: &str) -> Result<chematic::core::Molecule, String> {
    let mut sections = text.trim().split('$');
    let polymers = sections.next().unwrap_or_default();
    let connections = sections.next().unwrap_or_default();
    if sections.any(|rest| !rest.trim().trim_start_matches("V2.0").is_empty()) {
        return Err("HELM: groups and annotations are not supported".to_string());
    }
    let mut names = Vec::new();
    let mut chains = Vec::new();
    let mut total = 0;
    for polymer in polymers.split('|') {
        let name = polymer.split('{').next().unwrap_or_default();
        if !name.starts_with("PEPTIDE") || !polymer.ends_with('}') {
            return Err("HELM: only peptide chains can be connected".to_string());
        }
        let (letters, flavor) = helm(polymer)?;
        total += letters.chars().count();
        if total > MAX_RESIDUES {
            return Err(format!("sequences of up to {MAX_RESIDUES} residues can be drawn"));
        }
        let dto = chem_to_dto(&build(&letters, flavor)?, None);
        let residues = crate::helm::residues(&dto)?;
        names.push(name);
        chains.push((dto, residues));
    }
    let connections = crosslink::parse_connections(connections, &names)?;
    let joined = crosslink::connect(chains, &connections)?;
    if !joined.is_connected() {
        return Err("HELM: the chains are not all connected".to_string());
    }
    Ok(joined)
}

/// One record. It is a peptide unless its header says DNA or RNA.
fn fasta(text: &str) -> Result<(String, SequenceFlavor), String> {
    let mut lines = text.lines();
    let header = lines.next().unwrap_or_default().to_ascii_lowercase();
    let mut letters = String::new();
    for line in lines.filter(|line| !line.starts_with(';')) {
        if line.starts_with('>') {
            return Err("only one FASTA record can be drawn at a time".to_string());
        }
        letters.extend(line.chars().filter(|c| !c.is_whitespace() && *c != '*'));
    }
    let says = |word: &str| header.split(|c: char| !c.is_ascii_alphanumeric()).any(|part| part == word);
    let flavor = if says("dna") {
        SequenceFlavor::Dna { cap_5: false, cap_3: false }
    } else if says("rna") {
        SequenceFlavor::Rna { cap_5: false, cap_3: false }
    } else {
        SequenceFlavor::Protein
    };
    Ok((letters, flavor))
}

/// `PEPTIDE1{A.G.[dA]}$$$$` or `RNA1{R(A)P.R(G)}$$$$`: one unbranched chain of
/// natural monomers (and D-amino acids), without connections.
fn helm(text: &str) -> Result<(String, SequenceFlavor), String> {
    let (name, rest) = text.split_once('{').ok_or("HELM: no '{'")?;
    let (chain, tail) = rest.split_once('}').ok_or("HELM: no '}'")?;
    // What follows the chain lists connections and annotations.
    if !tail.trim().trim_start_matches('$').trim_start_matches("V2.0").is_empty() {
        return Err("HELM: only a single chain without connections is supported".to_string());
    }
    let unknown = |monomer: &str| format!("HELM: monomer {monomer:?} is not supported");
    let letter = |code: &str| {
        let mut chars = code.chars();
        chars.next().filter(|c| c.is_ascii_uppercase() && chars.next().is_none())
    };
    let mut letters = String::new();
    if name.starts_with("PEPTIDE") {
        for monomer in chain.split('.') {
            // A lower-case letter stands for the D form in the sequence builder.
            let d_form = monomer.strip_prefix("[d").and_then(|code| code.strip_suffix(']'));
            let found = match d_form {
                Some(code) => letter(code).map(|c| c.to_ascii_lowercase()),
                None => letter(monomer),
            };
            letters.push(found.ok_or_else(|| unknown(monomer))?);
        }
        return Ok((letters, SequenceFlavor::ProteinLowercaseD));
    }
    let monomers: Vec<&str> = chain.split('.').collect();
    let dna = chain.starts_with("[dR]");
    let sugar = if dna { "[dR](" } else { "R(" };
    for (index, monomer) in monomers.iter().enumerate() {
        // Every nucleotide but the last carries its phosphate.
        let last = index + 1 == monomers.len();
        let body = monomer.strip_suffix('P').or_else(|| last.then_some(*monomer)).ok_or_else(|| unknown(monomer))?;
        let base = body.strip_prefix(sugar).and_then(|code| code.strip_suffix(')')).and_then(letter);
        letters.push(base.ok_or_else(|| unknown(monomer))?);
    }
    let cap_3 = monomers.last().is_some_and(|monomer| monomer.ends_with('P'));
    let flavor = if dna {
        SequenceFlavor::Dna { cap_5: false, cap_3 }
    } else {
        SequenceFlavor::Rna { cap_5: false, cap_3 }
    };
    Ok((letters, flavor))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn smiles(text: &str) -> String {
        chematic::smiles::canonical_smiles(&read_sequence(text).unwrap())
    }

    fn same(smiles_text: &str) -> String {
        chematic::smiles::canonical_smiles(&chematic::smiles::parse(smiles_text).unwrap())
    }

    #[test]
    fn reads_fasta_and_helm() {
        let dipeptide = same("C[C@H](N)C(=O)NCC(=O)O");
        assert_eq!(smiles(">x\nAG\n"), dipeptide);
        assert_eq!(smiles("PEPTIDE1{A.G}$$$$"), dipeptide);
        assert_eq!(smiles("PEPTIDE1{A.G}$$$$V2.0"), dipeptide);
        assert_eq!(smiles("PEPTIDE1{[dA].G}$$$$"), same("C[C@@H](N)C(=O)NCC(=O)O"));
        assert_eq!(smiles("RNA1{R(A)P.R(G)}$$$$"), smiles(">x rna\nAG"));
        assert_eq!(smiles("RNA1{[dR](A)P.[dR](G)}$$$$"), smiles(">x DNA\nAG"));
    }

    #[test]
    fn refuses_what_it_cannot_draw() {
        for text in ["PEPTIDE1{A.[meA]}$$$$", "PEPTIDE1{A.C}|PEPTIDE2{C}$$$$", "PEPTIDE1{A.A}$PEPTIDE1,PEPTIDE1,1:R3-2:R3$$$", "PEPTIDE1{C.C.C}$PEPTIDE1,PEPTIDE1,1:R3-2:R3|PEPTIDE1,PEPTIDE1,1:R3-3:R3$$$", ">a\nAG\n>b\nAG", ">x\nAXB"] {
            assert!(read_sequence(text).is_err(), "{text}");
        }
    }
}
