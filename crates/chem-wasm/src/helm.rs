//! A structure as a linear HELM chain: the opposite of reading one.
//!
//! The chain is cut between residues and every piece must be one of the
//! monomers the reader knows. The finished string is read back and compared
//! by InChI, so what cannot be said in HELM is refused rather than changed.

use std::collections::HashMap;

use wasm_bindgen::prelude::*;

use crate::analysis::inchi_of;
use crate::dto::{AtomDto, BondDto, MoleculeDto};
use crate::js::from_js;
use crate::molecule_conversion::chem_to_dto;
use crate::sequence::read_sequence;

const AMINO_ACIDS: &str = "ACDEFGHIKLMNPQRSTVWY";
const UNKNOWN: &str = "HELM can only say a single chain of natural amino acids (and their D forms) or nucleotides";

/// The HELM string of a peptide or nucleic acid drawn as atoms.
#[wasm_bindgen]
pub fn to_helm(mol_json: &JsValue) -> Result<String, JsValue> {
    write(&from_js(mol_json)?).map_err(|e| JsValue::from_str(&e))
}

fn inchi(dto: MoleculeDto) -> Result<String, String> {
    inchi_of(dto).map_err(|_| "InChI generation failed".to_string())
}

/// The structure a HELM string stands for.
fn read(helm: &str) -> Result<MoleculeDto, String> {
    Ok(chem_to_dto(&read_sequence(helm)?, None))
}

#[derive(Clone, Copy, PartialEq)]
enum Chain {
    Peptide,
    Rna,
    Dna,
}

pub(crate) fn write(dto: &MoleculeDto) -> Result<String, String> {
    if dto.atoms.is_empty() || dto.atoms.len() > 4000 {
        return Err(UNKNOWN.to_string());
    }
    let nucleic = dto.atoms.iter().any(|a| a.element == "P");
    let cuts = links(dto, nucleic);
    let pieces = pieces(dto, &cuts);
    let order = in_order(&pieces, &cuts)?;

    let mut known: HashMap<String, (Chain, String)> = HashMap::new();
    let mut learn = |helm: String, chain: Chain, monomer: String| -> Result<(), String> {
        known.insert(inchi(read(&helm)?)?, (chain, monomer));
        Ok(())
    };
    if nucleic {
        for (chain, sugar, bases) in [(Chain::Rna, "R", "ACGU"), (Chain::Dna, "[dR]", "ACGT")] {
            for base in bases.chars() {
                for phosphate in ["P", ""] {
                    let monomer = format!("{sugar}({base}){phosphate}");
                    learn(format!("RNA1{{{monomer}}}$$$$"), chain, monomer)?;
                }
            }
        }
    } else {
        for code in AMINO_ACIDS.chars() {
            learn(format!("PEPTIDE1{{{code}}}$$$$"), Chain::Peptide, code.to_string())?;
            if code != 'G' {
                learn(format!("PEPTIDE1{{[d{code}]}}$$$$"), Chain::Peptide, format!("[d{code}]"))?;
            }
        }
    }

    let mut monomers = Vec::new();
    let mut chain = None;
    for piece in order {
        let (kind, monomer) = known.get(&inchi(capped(dto, &pieces[piece], &cuts))?).ok_or(UNKNOWN)?;
        if chain.is_some_and(|c| c != *kind) {
            return Err(UNKNOWN.to_string());
        }
        chain = Some(*kind);
        monomers.push(monomer.clone());
    }
    let polymer = if chain == Some(Chain::Peptide) { "PEPTIDE1" } else { "RNA1" };
    let helm = format!("{polymer}{{{}}}$$$$V2.0", monomers.join("."));
    if inchi(read(&helm)?)? != inchi(dto.clone())? {
        return Err(UNKNOWN.to_string());
    }
    Ok(helm)
}

/// The bonds between residues, from the earlier one to the later one:
/// the amide C–N of a peptide, or the P–O5′ of a nucleic acid.
fn links(dto: &MoleculeDto, nucleic: bool) -> Vec<(u32, u32)> {
    let element: HashMap<u32, &str> = dto.atoms.iter().map(|a| (a.id, a.element.as_str())).collect();
    let mut near: HashMap<u32, Vec<(u32, u8)>> = HashMap::new();
    for bond in &dto.bonds {
        near.entry(bond.from).or_default().push((bond.to, bond.order));
        near.entry(bond.to).or_default().push((bond.from, bond.order));
    }
    let heavy = |id: u32| near.get(&id).into_iter().flatten().filter(|(n, _)| element.get(n) != Some(&"H")).count();
    let joins = |from: u32, to: u32| -> bool {
        let (a, b) = (element.get(&from).copied(), element.get(&to).copied());
        if nucleic {
            // O5′ sits on a CH2; the other oxygens of a phosphate do not.
            a == Some("P") && b == Some("O")
                && near.get(&to).into_iter().flatten().any(|&(c, _)| c != from && element.get(&c) == Some(&"C") && heavy(c) == 2)
        } else {
            a == Some("C") && b == Some("N") && heavy(to) >= 2
                && near.get(&from).into_iter().flatten().any(|&(o, order)| order == 2 && element.get(&o) == Some(&"O"))
        }
    };
    dto.bonds
        .iter()
        .filter(|bond| bond.order == 1)
        .flat_map(|bond| [(bond.from, bond.to), (bond.to, bond.from)])
        .filter(|&(from, to)| joins(from, to))
        .collect()
}

/// The atoms left joined once the links are cut.
fn pieces(dto: &MoleculeDto, cuts: &[(u32, u32)]) -> Vec<Vec<u32>> {
    let cut = |a: u32, b: u32| cuts.contains(&(a, b)) || cuts.contains(&(b, a));
    let mut near: HashMap<u32, Vec<u32>> = HashMap::new();
    for bond in dto.bonds.iter().filter(|b| !cut(b.from, b.to)) {
        near.entry(bond.from).or_default().push(bond.to);
        near.entry(bond.to).or_default().push(bond.from);
    }
    let mut seen = std::collections::HashSet::new();
    let mut all = Vec::new();
    for atom in &dto.atoms {
        if !seen.insert(atom.id) {
            continue;
        }
        let mut piece = vec![atom.id];
        let mut at = 0;
        while at < piece.len() {
            for &next in near.get(&piece[at]).into_iter().flatten() {
                if seen.insert(next) {
                    piece.push(next);
                }
            }
            at += 1;
        }
        all.push(piece);
    }
    all
}

/// The pieces from the start of the chain to its end.
fn in_order(pieces: &[Vec<u32>], cuts: &[(u32, u32)]) -> Result<Vec<usize>, String> {
    let owner: HashMap<u32, usize> = pieces.iter().enumerate().flat_map(|(i, p)| p.iter().map(move |&a| (a, i))).collect();
    let mut next = vec![None; pieces.len()];
    let mut follows = vec![false; pieces.len()];
    for &(from, to) in cuts {
        let (a, b) = (owner[&from], owner[&to]);
        if a == b || next[a].is_some() || follows[b] {
            return Err(UNKNOWN.to_string());
        }
        next[a] = Some(b);
        follows[b] = true;
    }
    let starts: Vec<usize> = (0..pieces.len()).filter(|&i| !follows[i]).collect();
    let [start] = starts[..] else {
        return Err(UNKNOWN.to_string());
    };
    let order: Vec<usize> = std::iter::successors(Some(start), |&i| next[i]).collect();
    if order.len() != pieces.len() {
        return Err(UNKNOWN.to_string());
    }
    Ok(order)
}

/// One residue on its own: the acid or phosphate it was linked through gets
/// its OH back, the other side its hydrogen.
fn capped(dto: &MoleculeDto, piece: &[u32], cuts: &[(u32, u32)]) -> MoleculeDto {
    let inside: std::collections::HashSet<u32> = piece.iter().copied().collect();
    let cut_at = |id: u32| cuts.iter().any(|&(a, b)| a == id || b == id);
    let mut atoms: Vec<AtomDto> = dto.atoms.iter().filter(|a| inside.contains(&a.id)).cloned().collect();
    for atom in &mut atoms {
        if cut_at(atom.id) {
            atom.hydrogen_count = None;
        }
    }
    let mut bonds: Vec<BondDto> = dto.bonds.iter().filter(|b| inside.contains(&b.from) && inside.contains(&b.to)).cloned().collect();
    let mut id = dto.atoms.iter().map(|a| a.id).max().unwrap_or(0);
    let mut bond_id = dto.bonds.iter().map(|b| b.id).max().unwrap_or(0);
    for &(from, _) in cuts.iter().filter(|(from, _)| inside.contains(from)) {
        let Some(at) = atoms.iter().find(|a| a.id == from) else { continue };
        let (x, y) = (at.x + 20.0, at.y + 20.0);
        let mut oxygen = at.clone();
        id += 1;
        bond_id += 1;
        oxygen.id = id;
        oxygen.element = "O".to_string();
        (oxygen.x, oxygen.y) = (x, y);
        (oxygen.charge, oxygen.atom_map, oxygen.isotope, oxygen.hydrogen_count) = (0, 0, None, None);
        atoms.push(oxygen);
        bonds.push(BondDto { id: bond_id, from, to: id, order: 1, stereo: 0, either: false });
    }
    MoleculeDto { atoms, bonds }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_back_what_it_reads() {
        for helm in [
            "PEPTIDE1{G}$$$$V2.0",
            "PEPTIDE1{A.C.D.E.F.G.H.I.K.L.M.N.P.Q.R.S.T.V.W.Y}$$$$V2.0",
            "PEPTIDE1{[dA].P.[dW].K}$$$$V2.0",
            "RNA1{R(A)P.R(C)P.R(G)P.R(U)}$$$$V2.0",
            "RNA1{[dR](A)P.[dR](C)P.[dR](G)P.[dR](T)P}$$$$V2.0",
        ] {
            assert_eq!(write(&read(helm).unwrap()).as_deref(), Ok(helm));
        }
    }

    #[test]
    fn refuses_what_helm_cannot_say() {
        for smiles in ["CCO", "NCCC(=O)O", "C[C@H](N)C(=O)NCC(=O)OC", "O=C1CNC(=O)CN1", "NC(C)C(=O)O", "CP(=O)(O)O"] {
            let mol = chematic::smiles::parse(smiles).unwrap();
            assert!(write(&chem_to_dto(&mol, None)).is_err(), "{smiles}");
        }
    }
}
