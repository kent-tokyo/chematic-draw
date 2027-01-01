//! A structure as a linear HELM chain: the opposite of reading one.
//!
//! The chain is cut between residues and every piece must be one of the
//! monomers the reader knows. The finished string is read back and compared
//! by InChI, so what cannot be said in HELM is refused rather than changed.

use std::collections::HashMap;

use wasm_bindgen::prelude::*;

use crate::crosslink::{self, Sites};
use crate::analysis::inchi_of;
use crate::dto::{AtomDto, BondDto, MoleculeDto};
use crate::js::from_js;
use crate::molecule_conversion::chem_to_dto;
use crate::sequence::read_sequence;

const AMINO_ACIDS: &str = "ACDEFGHIKLMNPQRSTVWY";
const UNKNOWN: &str = "HELM can only say natural amino acids (and their D forms) joined by amide and disulfide bonds, or a single chain of nucleotides";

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

/// The atoms of each residue of one straight peptide, from the N end.
pub(crate) fn residues(dto: &MoleculeDto) -> Result<Vec<Vec<u32>>, String> {
    let cuts = links(dto, false);
    let pieces = pieces(dto, &cuts);
    let order = in_order(&pieces, &cuts)?;
    Ok(order.into_iter().map(|i| pieces[i].clone()).collect())
}

pub(crate) fn write(dto: &MoleculeDto) -> Result<String, String> {
    if dto.atoms.is_empty() || dto.atoms.len() > 4000 {
        return Err(UNKNOWN.to_string());
    }
    let nucleic = dto.atoms.iter().any(|a| a.element == "P");
    let mut cuts = links(dto, nucleic);
    let disulfides = if nucleic { Vec::new() } else { disulfides(dto) };
    cuts.extend(&disulfides);
    let pieces = pieces(dto, &cuts);
    cuts.truncate(cuts.len() - disulfides.len());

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

    // A sulfur taken out of a disulfide gets its hydrogen back.
    let mut bare = dto.clone();
    for atom in bare.atoms.iter_mut().filter(|a| disulfides.iter().any(|&(x, y)| x == a.id || y == a.id)) {
        atom.hydrogen_count = None;
    }
    let mut monomers = Vec::new();
    let mut chain = None;
    for piece in &pieces {
        let (kind, monomer) = known.get(&inchi(capped(&bare, piece, &cuts))?).ok_or(UNKNOWN)?;
        if chain.is_some_and(|c| c != *kind) {
            return Err(UNKNOWN.to_string());
        }
        chain = Some(*kind);
        monomers.push(monomer.clone());
    }
    let helm = if chain == Some(Chain::Peptide) {
        let mut all = cuts.clone();
        all.extend(&disulfides);
        joined(dto, &pieces, &all, &monomers)?
    } else {
        let order = in_order(&pieces, &cuts)?;
        let chain: Vec<&str> = order.iter().map(|&i| monomers[i].as_str()).collect();
        format!("RNA1{{{}}}$$$$V2.0", chain.join("."))
    };
    if inchi(read(&helm)?)? != inchi(dto.clone())? {
        return Err(UNKNOWN.to_string());
    }
    Ok(helm)
}

/// Sulfur–sulfur single bonds.
fn disulfides(dto: &MoleculeDto) -> Vec<(u32, u32)> {
    let sulfur = |id: u32| dto.atoms.iter().any(|a| a.id == id && a.element == "S");
    dto.bonds.iter().filter(|b| b.order == 1 && sulfur(b.from) && sulfur(b.to)).map(|b| (b.from, b.to)).collect()
}

/// A peptide as chains joined end to end, with every other bond between
/// residues as a connection.
fn joined(dto: &MoleculeDto, pieces: &[Vec<u32>], cuts: &[(u32, u32)], monomers: &[String]) -> Result<String, String> {
    let owner: HashMap<u32, usize> = pieces.iter().enumerate().flat_map(|(i, p)| p.iter().map(move |&a| (a, i))).collect();
    let sites: Vec<Sites> = pieces.iter().map(|p| crosslink::sites(dto, p)).collect();
    let point = |atom: u32| -> Result<(usize, u8), String> {
        let residue = owner[&atom];
        let s = sites[residue];
        let point = [s.r1, s.r2, s.r3].iter().position(|&x| x == Some(atom)).ok_or(UNKNOWN)?;
        Ok((residue, point as u8 + 1))
    };

    // Backbone bonds make the chains; all others are connections.
    let mut next = vec![None; pieces.len()];
    let mut follows = vec![false; pieces.len()];
    let mut others = Vec::new();
    for &(from, to) in cuts {
        let (a, b) = (point(from)?, point(to)?);
        if a.1 == 2 && b.1 == 1 && a.0 != b.0 && next[a.0].is_none() && !follows[b.0] {
            next[a.0] = Some(b.0);
            follows[b.0] = true;
        } else {
            others.push((a, b));
        }
    }

    let mut chains: Vec<Vec<usize>> = Vec::new();
    let mut place = vec![None; pieces.len()];
    // Open chains from their N ends first; what is left is in rings.
    let starts = (0..pieces.len()).filter(|&i| !follows[i]);
    let mut rings: Vec<usize> = (0..pieces.len()).filter(|&i| follows[i]).collect();
    // A ring is cut before the residue that reads first.
    rings.sort_by(|&a, &b| monomers[a].cmp(&monomers[b]).then(a.cmp(&b)));
    for start in starts.chain(rings) {
        if place[start].is_some() {
            continue;
        }
        let mut chain = Vec::new();
        let mut at = Some(start);
        while let Some(i) = at.filter(|&i| place[i].is_none()) {
            place[i] = Some((chains.len(), chain.len()));
            chain.push(i);
            at = next[i];
        }
        // Coming round to the start again closes the ring.
        if at == Some(start) {
            let last = *chain.last().ok_or(UNKNOWN)?;
            others.push(((last, 2), (start, 1)));
        }
        chains.push(chain);
    }

    let name = |residue: usize| -> Result<(usize, usize), String> { place[residue].ok_or_else(|| UNKNOWN.to_string()) };
    let polymers: Vec<String> = chains
        .iter()
        .enumerate()
        .map(|(c, chain)| {
            let list: Vec<&str> = chain.iter().map(|&i| monomers[i].as_str()).collect();
            format!("PEPTIDE{}{{{}}}", c + 1, list.join("."))
        })
        .collect();
    let mut connections = Vec::new();
    for ((a, a_point), (b, b_point)) in others {
        let (mut first, mut second) = ((name(a)?, a_point), (name(b)?, b_point));
        if a_point == 3 && b_point == 3 && second < first {
            std::mem::swap(&mut first, &mut second);
        }
        let (((ac, ar), ap), ((bc, br), bp)) = (first, second);
        connections.push(format!("PEPTIDE{},PEPTIDE{},{}:R{ap}-{}:R{bp}", ac + 1, bc + 1, ar + 1, br + 1));
    }
    connections.sort();
    Ok(format!("{}${}$$$V2.0", polymers.join("|"), connections.join("|")))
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
        bonds.push(BondDto { id: bond_id, from, to: id, order: 1, stereo: 0, either: false, query: None });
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
        for smiles in ["CCO", "NCCC(=O)O", "C[C@H](N)C(=O)NCC(=O)OC", "O=C1CCCCCN1", "NC(C)C(=O)O", "CP(=O)(O)O"] {
            let mol = chematic::smiles::parse(smiles).unwrap();
            assert!(write(&chem_to_dto(&mol, None)).is_err(), "{smiles}");
        }
    }
}

#[cfg(test)]
mod joined_tests {
    use super::*;

    const CASES: &[&str] = &[
        // Head to tail.
        "PEPTIDE1{A.G.F.L}$PEPTIDE1,PEPTIDE1,4:R2-1:R1$$$V2.0",
        // A disulfide within a chain, and between two.
        "PEPTIDE1{C.A.G.C}$PEPTIDE1,PEPTIDE1,1:R3-4:R3$$$V2.0",
        "PEPTIDE1{G.C.A}|PEPTIDE2{C.F}$PEPTIDE1,PEPTIDE2,2:R3-1:R3$$$V2.0",
        // Side chains: a branch on lysine, a lactam to aspartate.
        "PEPTIDE1{A.K.G}|PEPTIDE2{F.L}$PEPTIDE1,PEPTIDE2,2:R3-2:R2$$$V2.0",
        "PEPTIDE1{K.A.A.D}$PEPTIDE1,PEPTIDE1,1:R3-4:R3$$$V2.0",
        // A ring with a disulfide across it, and a D residue.
        "PEPTIDE1{A.C.[dF].C}$PEPTIDE1,PEPTIDE1,2:R3-4:R3|PEPTIDE1,PEPTIDE1,4:R2-1:R1$$$V2.0",
    ];

    #[test]
    fn rings_and_branches_go_round() {
        for helm in CASES {
            let molecule = read(helm).unwrap_or_else(|e| panic!("{helm}: {e}"));
            let written = write(&molecule).unwrap_or_else(|e| panic!("{helm}: {e}"));
            assert_eq!(inchi(read(&written).unwrap()).unwrap(), inchi(molecule).unwrap(), "{helm} -> {written}");
        }
    }

    #[test]
    fn a_connection_makes_the_bond_it_says() {
        let same = |helm: &str, smiles: &str| {
            let built = chem_to_dto(&chematic::smiles::parse(smiles).unwrap(), None);
            assert_eq!(inchi(read(helm).unwrap()).unwrap(), inchi(built).unwrap(), "{helm}");
        };
        // Cyclo(Ala-Gly) and cystine.
        same("PEPTIDE1{A.G}$PEPTIDE1,PEPTIDE1,2:R2-1:R1$$$V2.0", "C[C@@H]1NC(=O)CNC1=O");
        same("PEPTIDE1{C}|PEPTIDE2{C}$PEPTIDE1,PEPTIDE2,1:R3-1:R3$$$V2.0", "N[C@@H](CSSC[C@H](N)C(=O)O)C(=O)O");
    }
}
