use super::{AtomDto, BondDto, MoleculeDto};
use crate::double_bond::{
    Which, blocking_wedges, code_double_bonds, direction_marks, orient_marks, stated_double_bonds,
};
use wasm_bindgen::JsValue;

/// The molecule as searches, fingerprints and reactions should see it: a ring
/// drawn with single and double bonds is as aromatic as one typed in lower case.
pub(super) fn dto_to_perceived(dto: &MoleculeDto) -> Result<chematic::core::Molecule, JsValue> {
    Ok(perceive(&dto_to_chem(dto)?))
}

/// Aromaticity as RDKit sees it, so a search agrees with other tools.
fn perceive(mol: &chematic::core::Molecule) -> chematic::core::Molecule {
    chematic::perception::apply_aromaticity_rdkit_parity_experimental(mol)
        .unwrap_or_else(|_| chematic::perception::apply_aromaticity(mol))
}

/// Let the number of hydrogens follow the bonds again. The canvas states each
/// atom's count, which a reaction that changes bonds would otherwise keep.
pub(super) fn free_hydrogens(mut mol: chematic::core::Molecule) -> chematic::core::Molecule {
    use chematic::core::{AtomIdx, implicit_hcount};

    for i in 0..mol.atom_count() {
        let idx = AtomIdx(i as u32);
        let Some(stated) = mol.atom(idx).hydrogen_count else {
            continue;
        };
        mol.set_hydrogen_count(idx, None);
        // Pyrrole nitrogen, radicals and the like need their stated count.
        if implicit_hcount(&mol, idx) != stated {
            mol.set_hydrogen_count(idx, Some(stated));
        }
    }
    mol
}

/// Convert a renderer DTO into chematic's molecule representation.
pub(super) fn dto_to_chem(dto: &MoleculeDto) -> Result<chematic::core::Molecule, JsValue> {
    use chematic::core::{
        Atom, AtomIdx, BondOrder as ChemBondOrder, Chirality, Element, MoleculeBuilder,
    };
    use std::borrow::Cow;
    use std::collections::{HashMap, HashSet};

    let aromatic_atom_ids: HashSet<u32> = dto
        .bonds
        .iter()
        .filter(|bond| bond.order == 4)
        .flat_map(|bond| [bond.from, bond.to])
        .collect();
    let mut builder = MoleculeBuilder::new();
    let mut id_to_idx: HashMap<u32, AtomIdx> = HashMap::new();
    for atom in &dto.atoms {
        let element = if atom.wildcard {
            Element::C
        } else {
            Element::from_symbol(&atom.element)
                .ok_or_else(|| JsValue::from_str(&format!("Unknown element: {}", atom.element)))?
        };
        let chem_atom = Atom {
            element,
            isotope: atom.isotope,
            charge: atom.charge,
            hydrogen_count: atom.hydrogen_count,
            aromatic: aromatic_atom_ids.contains(&atom.id),
            chirality: Chirality::None,
            wildcard: atom.wildcard,
            atom_map: (atom.atom_map != 0).then_some(atom.atom_map),
            cip_code: None,
        };
        let idx = builder.add_atom(chem_atom);
        if atom.wildcard {
            let text = atom.wildcard_label.as_deref().unwrap_or_default();
            if let Some(label) = parse_wildcard_label(text) {
                builder.set_wildcard_label(idx, label);
            } else if let Some(label) = parse_query_label(text) {
                builder.set_query_label(idx, label);
            }
        }
        id_to_idx.insert(atom.id, idx);
    }
    // Atoms may have moved since a geometry was stated.
    let mut current = Cow::Borrowed(dto);
    if dto.bonds.iter().any(|b| b.order == 2 && !b.either) {
        code_double_bonds(current.to_mut(), Which::All);
    }
    let dto = &*current;
    // A direction mark beside a double bond is not a wedge: keep it single
    // until the stereocentres are read.
    let marks = direction_marks(dto);
    let mut marked = Vec::new();
    for (i, bond) in dto.bonds.iter().enumerate() {
        let Some(&from) = id_to_idx.get(&bond.from) else {
            continue;
        };
        let Some(&to) = id_to_idx.get(&bond.to) else {
            continue;
        };
        // A dashed bond from a carbonyl oxygen (coordination to a metal) is
        // neither a wedge nor double-bond geometry.
        let carbonyl_oxygen = bond.order == 1
            && bond.stereo != 0
            && dto
                .atoms
                .iter()
                .any(|a| a.id == bond.from && a.element == "O")
            && dto
                .bonds
                .iter()
                .any(|b| b.order == 2 && (b.from == bond.from || b.to == bond.from));
        let stereo = if carbonyl_oxygen { 0 } else { bond.stereo };
        let order = match (bond.order, stereo) {
            (0, _) => ChemBondOrder::Zero,
            (_, 1) => ChemBondOrder::Up,
            (_, 2) => ChemBondOrder::Down,
            (1, _) => ChemBondOrder::Single,
            (2, _) => ChemBondOrder::Double,
            (3, _) => ChemBondOrder::Triple,
            (4, _) => ChemBondOrder::Aromatic,
            _ => ChemBondOrder::Single,
        };
        if marks.contains(&i) {
            if let Ok(idx) = builder.add_bond(from, to, ChemBondOrder::Single) {
                marked.push((idx, order));
            }
        } else if let Ok(idx) = builder.add_bond(from, to, order)
            && bond.either && bond.order == 2 {
                builder.set_bond_stereo_unspecified(idx);
            }
    }
    let mut molecule = builder.build();
    if dto.bonds.iter().any(|bond| bond.stereo != 0) {
        let coords: Vec<(f64, f64)> = dto.atoms.iter().map(|atom| (atom.x, -atom.y)).collect();
        chematic::perception::apply_stereo_from_2d(&mut molecule, &coords);
        // A wedge states the centre at its narrow end (`from`), as in a MOL file.
        chematic::perception::apply_ctab_local_parity_from_wedges_with_diagnostics(&mut molecule, &coords);
        read_backward_wedges(&mut molecule, &coords);
        drop_parity_with_twin_ligands(&mut molecule);
    }
    for (idx, order) in marked {
        molecule.set_bond_order(idx, order);
    }
    Ok(molecule)
}

/// A wedge drawn backwards, from an atom that cannot be a centre, still states
/// the centre at its wide end.
fn read_backward_wedges(molecule: &mut chematic::core::Molecule, coords: &[(f64, f64)]) {
    use chematic::core::{BondOrder, Chirality};
    let wedges: Vec<_> = molecule
        .bonds()
        .filter(|(_, b)| matches!(b.order, BondOrder::Up | BondOrder::Down))
        .map(|(_, b)| (b.atom1, b.atom2))
        .collect();
    let centre = |atom| molecule.atom(atom).chirality != Chirality::None;
    let backward: Vec<_> = wedges
        .iter()
        .map(|&(_, wide)| wide)
        .filter(|&atom| {
            !centre(atom)
                && wedges.iter().all(|&(narrow, wide)| narrow != atom && (wide != atom || !centre(narrow)))
        })
        .collect();
    for atom in backward {
        if let Some((chirality, order)) =
            chematic::perception::stereo2d_local::local_parity_from_wedges(molecule, coords, atom)
        {
            molecule.set_chirality(atom, chirality);
            molecule.set_stereo_neighbor_order(atom, order);
        }
    }
}

/// An atom carrying two identical end atoms (two methyls, say) is not a
/// stereocentre, however a wedge on it is drawn.
fn drop_parity_with_twin_ligands(molecule: &mut chematic::core::Molecule) {
    use chematic::core::{BondOrder, Chirality};
    let twins: Vec<_> = molecule
        .atoms()
        .filter(|(_, atom)| atom.chirality != Chirality::None)
        .filter(|&(centre, _)| {
            let mut ends = Vec::new();
            for (neighbour, bond) in molecule.neighbors(centre) {
                let atom = molecule.atom(neighbour);
                if atom.wildcard || molecule.neighbors(neighbour).count() != 1 {
                    continue;
                }
                let order = match molecule.bond(bond).order {
                    BondOrder::Up | BondOrder::Down => BondOrder::Single,
                    other => other,
                };
                let end = (atom.element, atom.isotope, atom.charge, atom.hydrogen_count, order);
                if ends.contains(&end) {
                    return true;
                }
                ends.push(end);
            }
            false
        })
        .map(|(centre, _)| centre)
        .collect();
    for atom in twins {
        molecule.set_chirality(atom, Chirality::None);
    }
}

/// Convert chematic's molecule representation to a renderer DTO.
pub(crate) fn chem_to_dto(
    mol: &chematic::core::Molecule,
    coords: Option<&[(f64, f64)]>,
) -> MoleculeDto {
    build_dto(mol, coords, true)
}

/// `chem_to_dto` without what only the canvas shows (`display_label`,
/// `radical`): for converting one file format into another.
pub(crate) fn chem_to_file_dto(
    mol: &chematic::core::Molecule,
    coords: Option<&[(f64, f64)]>,
) -> MoleculeDto {
    build_dto(mol, coords, false)
}

/// The query bonds of MOL and CDXML files, and the order each is drawn and
/// calculated with.
const QUERY_BONDS: [(&str, chematic::core::BondOrder, chematic::core::BondOrder); 4] = {
    use chematic::core::BondOrder::*;
    [
        ("any", QueryAny, Single),
        ("single-or-double", QuerySingleOrDouble, Single),
        ("single-or-aromatic", QuerySingleOrAromatic, Single),
        ("double-or-aromatic", QueryDoubleOrAromatic, Double),
    ]
};

/// The molecule a file with query bonds is written from. Calculations use
/// `dto_to_chem`, where such a bond has the order it is drawn with.
pub(super) fn dto_to_file_chem(dto: &MoleculeDto) -> Result<chematic::core::Molecule, JsValue> {
    use chematic::core::AtomIdx;
    let mut mol = dto_to_chem(dto)?;
    let index = |id: u32| dto.atoms.iter().position(|atom| atom.id == id).map(|i| AtomIdx(i as u32));
    for bond in &dto.bonds {
        let Some(name) = bond.query.as_deref() else { continue };
        let Some(&(_, query, drawn)) = QUERY_BONDS.iter().find(|(known, ..)| *known == name) else {
            continue;
        };
        let (Some(from), Some(to)) = (index(bond.from), index(bond.to)) else { continue };
        let found = mol.neighbors(from).find(|&(other, _)| other == to).map(|(_, idx)| idx);
        // A bond edited to another order or to a wedge is no longer the query.
        if let Some(idx) = found.filter(|&idx| mol.bond(idx).order == drawn) {
            mol.set_bond_order(idx, query);
        }
    }
    Ok(mol)
}

fn build_dto(
    mol: &chematic::core::Molecule,
    coords: Option<&[(f64, f64)]>,
    for_canvas: bool,
) -> MoleculeDto {
    // Hydrogens and wedges follow the order a query bond is drawn with.
    let queries: Vec<_> = mol
        .bonds()
        .enumerate()
        .filter_map(|(i, (idx, bond))| {
            let found = QUERY_BONDS.iter().find(|(_, query, _)| *query == bond.order)?;
            Some((i, idx, found.0, found.2))
        })
        .collect();
    if queries.is_empty() {
        return build_plain_dto(mol, coords, for_canvas);
    }
    let mut plain = mol.clone();
    for &(_, idx, _, drawn) in &queries {
        plain.set_bond_order(idx, drawn);
    }
    let mut dto = build_plain_dto(&plain, coords, for_canvas);
    for (i, _, name, _) in queries {
        dto.bonds[i].query = Some(name.to_string());
    }
    dto
}

fn build_plain_dto(
    mol: &chematic::core::Molecule,
    coords: Option<&[(f64, f64)]>,
    for_canvas: bool,
) -> MoleculeDto {
    use chematic::core::{AtomIdx, BondIdx};
    use chematic::depict::compute_layout;

    let wildcard_label = |idx: AtomIdx| {
        mol.wildcard_label(idx)
            .map(wildcard_label_symbol)
            .or_else(|| mol.query_label(idx).and_then(query_label_text))
    };
    let display_label = |idx: AtomIdx| {
        if mol.atom(idx).wildcard {
            return Some(wildcard_label(idx).unwrap_or_else(|| "*".to_string()));
        }
        Some(chematic::depict::atom_display_label(mol, idx))
    };
    let atom_dto = |i: usize, atom: &chematic::core::Atom, x: f64, y: f64| AtomDto {
        id: i as u32,
        element: atom.element.symbol().to_string(),
        x,
        y,
        charge: atom.charge,
        atom_map: atom.atom_map.unwrap_or(0),
        hydrogen_count: Some(chematic::core::implicit_hcount(mol, AtomIdx(i as u32))),
        wildcard: atom.wildcard,
        wildcard_label: wildcard_label(AtomIdx(i as u32)),
        display_label: for_canvas.then(|| display_label(AtomIdx(i as u32))).flatten(),
        isotope: atom.isotope,
        radical: for_canvas
            .then(|| radical_electrons(mol, AtomIdx(i as u32)))
            .flatten(),
    };
    let atoms: Vec<AtomDto> = match coords {
        Some(source) => mol
            .atoms()
            .enumerate()
            .map(|(i, (_, atom))| {
                let (x, y) = source.get(i).copied().unwrap_or((0.0, 0.0));
                atom_dto(i, atom, x, -y)
            })
            .collect(),
        None => {
            let layout = compute_layout(mol);
            mol.atoms()
                .enumerate()
                .map(|(i, (_, atom))| {
                    let point = layout.get(AtomIdx(i as u32));
                    atom_dto(i, atom, point.x, point.y)
                })
                .collect()
        }
    };
    let bonds = mol
        .bonds()
        .enumerate()
        .map(|(i, (_, bond))| {
            let (order, stereo) = chem_bond_order(bond.order);
            BondDto {
                either: order == 2 && mol.bond_stereo_is_unspecified(BondIdx(i as u32)),
                id: (atoms.len() + i) as u32,
                from: bond.atom1.0,
                to: bond.atom2.0,
                order,
                stereo,
                query: None,
            }
        })
        .collect();
    let mut dto = MoleculeDto { atoms, bonds };
    // Without a file's coordinates every code is a SMILES direction mark.
    if coords.is_none() {
        orient_marks(&mut dto);
    }
    let rewedged = has_tetrahedral_stereo(mol) && !dto_keeps_stereo(mol, &dto);
    let stated = if rewedged && coords.is_none() {
        stated_double_bonds(&dto)
    } else {
        Vec::new()
    };
    if rewedged {
        // Choosing wedges clears the direction codes and may move atoms.
        dto = with_stereo_wedges(mol, coords, dto);
    }
    // A file's drawing states the geometry of its double bonds.
    if coords.is_some() {
        move_blocking_wedges(mol, &mut dto);
        code_double_bonds(&mut dto, Which::All);
    } else if rewedged {
        code_double_bonds(&mut dto, Which::These(&stated));
    }
    dto
}

/// Move a wedge off the only bond that can carry a double bond's geometry, to
/// another bond of the same stereocentre that states the same configuration.
/// The wedge stays where it is when there is no such bond.
fn move_blocking_wedges(mol: &chematic::core::Molecule, dto: &mut MoleculeDto) {
    if !has_tetrahedral_stereo(mol) {
        return;
    }
    for wedge in blocking_wedges(dto) {
        let centre = dto.bonds[wedge].from;
        let beside_double = |atom: u32| {
            dto.bonds
                .iter()
                .any(|b| b.order == 2 && (b.from == atom || b.to == atom))
        };
        let others: Vec<usize> = dto
            .bonds
            .iter()
            .enumerate()
            .filter(|(i, b)| {
                *i != wedge
                    && b.order == 1
                    && b.stereo == 0
                    && (b.from == centre && !beside_double(b.to)
                        || b.to == centre && !beside_double(b.from))
            })
            .map(|(i, _)| i)
            .collect();
        'bonds: for other in others {
            for stereo in [1, 2] {
                let mut moved = dto.clone();
                moved.bonds[wedge].stereo = 0;
                let bond = &mut moved.bonds[other];
                if bond.to == centre {
                    bond.to = bond.from;
                    bond.from = centre;
                }
                bond.stereo = stereo;
                if dto_keeps_stereo(mol, &moved) {
                    *dto = moved;
                    break 'bonds;
                }
            }
        }
    }
}

/// Hydrogens missing from the atom's normal valence, or `None` when it is
/// satisfied. Elements without a normal valence (metals, Si) never count.
fn radical_electrons(mol: &chematic::core::Molecule, idx: chematic::core::AtomIdx) -> Option<u8> {
    let missing = chematic::core::valence_inferred_hcount(mol, idx)
        .saturating_sub(chematic::core::implicit_hcount(mol, idx));
    (missing > 0).then_some(missing)
}

fn has_tetrahedral_stereo(mol: &chematic::core::Molecule) -> bool {
    mol.atoms().any(|(_, atom)| atom.chirality.is_tetrahedral())
}

/// Whether reading `dto` back gives the stereocentres `mol` declares. E/Z
/// marks are ignored: the DTO carries double-bond geometry only as
/// coordinates, and re-choosing wedges cannot change it.
fn dto_keeps_stereo(mol: &chematic::core::Molecule, dto: &MoleculeDto) -> bool {
    let tetrahedral = |m: &chematic::core::Molecule| {
        chematic::smiles::canonical_smiles(m).replace(['/', '\\'], "")
    };
    dto_to_chem(dto)
        .is_ok_and(|back| same_centres(mol, &back) || tetrahedral(&back) == tetrahedral(mol))
}

/// Whether `b` has the graph of `a` and the same configuration at every centre,
/// atom by atom. Writing canonical SMILES for both is many times slower, so it
/// is left to the cases this cannot settle (`false` is not "different").
fn same_centres(a: &chematic::core::Molecule, b: &chematic::core::Molecule) -> bool {
    use chematic::core::{AtomIdx, BondOrder, Chirality, implicit_hcount};
    let plain = |order| match order {
        BondOrder::Up | BondOrder::Down => BondOrder::Single,
        other => other,
    };
    a.atom_count() == b.atom_count()
        && a.bond_count() == b.bond_count()
        && a.bonds().zip(b.bonds()).all(|((_, x), (_, y))| {
            let same_ends = (x.atom1, x.atom2) == (y.atom1, y.atom2)
                || (x.atom1, x.atom2) == (y.atom2, y.atom1);
            same_ends && plain(x.order) == plain(y.order)
        })
        && a.atoms().zip(b.atoms()).all(|((i, x), (_, y))| {
            let idx: AtomIdx = i;
            let same_atom = !x.wildcard
                && !y.wildcard
                && x.element == y.element
                && x.isotope == y.isotope
                && x.charge == y.charge
                && x.aromatic == y.aromatic
                && x.atom_map == y.atom_map
                && implicit_hcount(a, idx) == implicit_hcount(b, idx);
            same_atom
                && match (x.chirality, y.chirality) {
                    (Chirality::None, Chirality::None) => true,
                    (p, q) if p.is_tetrahedral() && q.is_tetrahedral() => a
                        .stereo_neighbor_order(idx)
                        .zip(b.stereo_neighbor_order(idx))
                        .and_then(|(m, n)| even_permutation(m, n))
                        .is_some_and(|even| even == (p == q)),
                    _ => false,
                }
        })
}

/// Whether `b` is an even permutation of `a`; `None` when it is no permutation.
fn even_permutation(a: &[u32], b: &[u32]) -> Option<bool> {
    if a.len() != b.len() {
        return None;
    }
    let mut rest = b.to_vec();
    let mut even = true;
    for (i, &value) in a.iter().enumerate() {
        let found = i + rest[i..].iter().position(|&x| x == value)?;
        if found != i {
            rest.swap(i, found);
            even = !even;
        }
    }
    Some(even)
}

/// The DTO has no chirality field: a tetrahedral centre exists in the
/// editor only as a wedge or hash bond on 2D coordinates, which
/// `dto_to_chem` reads back. A molecule parsed from SMILES (no coordinates)
/// or from a file whose drawing has no wedges for its centres (e.g. 3D
/// coordinates) would otherwise reach the editor flat and every export would
/// drop its stereo. Choose one wedge or hash per centre with chematic's MOL
/// writer logic: on the file's own coordinates when it has them, else on a
/// stereo-aware layout.
fn with_stereo_wedges(
    mol: &chematic::core::Molecule,
    coords: Option<&[(f64, f64)]>,
    mut dto: MoleculeDto,
) -> MoleculeDto {
    use chematic::core::BondOrder;
    use chematic::mol::stereo_depiction::stereo_depiction;

    let depiction = stereo_depiction(mol, coords.unwrap_or(&[]));
    if coords.is_none() {
        // Same unit/axis conversion as `chematic::mol::stereo_depiction::
        // depiction_with_stereo`: Å with y up -> depiction units with y down.
        let scale = 1.5 / chematic::depict::layout::BOND_LEN;
        for (atom, &(x, y)) in dto.atoms.iter_mut().zip(&depiction.coords) {
            atom.x = x / scale;
            atom.y = -y / scale;
        }
    }
    for (i, (bond_idx, bond)) in mol.bonds().enumerate() {
        let dto_bond = &mut dto.bonds[i];
        if let Some(wedge) = depiction.wedges.get(&bond_idx) {
            let other = if wedge.start == bond.atom1 {
                bond.atom2
            } else {
                bond.atom1
            };
            dto_bond.from = wedge.start.0;
            dto_bond.to = other.0;
            dto_bond.stereo = if wedge.order == BondOrder::Down { 2 } else { 1 };
        } else if dto_bond.stereo != 0 && dto_bond.order == 1 {
            dto_bond.stereo = 0;
        }
    }
    dto
}

pub(super) fn dto_to_coords(mol: &MoleculeDto) -> Vec<(f64, f64)> {
    mol.atoms.iter().map(|atom| (atom.x, -atom.y)).collect()
}

fn chem_bond_order(order: chematic::core::BondOrder) -> (u8, u8) {
    use chematic::core::BondOrder;
    match order {
        BondOrder::Single => (1, 0),
        BondOrder::Up => (1, 1),
        BondOrder::Down => (1, 2),
        BondOrder::Double => (2, 0),
        BondOrder::Triple => (3, 0),
        BondOrder::Quadruple | BondOrder::Aromatic => (4, 0),
        BondOrder::Zero => (0, 0),
        BondOrder::Dative
        | BondOrder::QueryAny
        | BondOrder::QuerySingleOrDouble
        | BondOrder::QuerySingleOrAromatic => (1, 0),
        BondOrder::QueryDoubleOrAromatic => (2, 0),
    }
}

/// The text form of a wildcard label: `A`, `Q`, … or `R`, `R1`, … .
pub(crate) fn wildcard_label_symbol(label: chematic::core::WildcardLabel) -> String {
    use chematic::core::WildcardLabel;
    match label {
        WildcardLabel::Generic(generic) => generic.symbol().to_string(),
        WildcardLabel::RGroup(r_group) => match r_group.number() {
            Some(number) => format!("R{number}"),
            None => "R".to_string(),
        },
    }
}

/// The text form of a query label: `G`, `[C,N,O]`, or `[!C,N,O]` for the
/// elements an atom may not be.
fn query_label_text(label: &chematic::core::QueryLabel) -> Option<String> {
    use chematic::core::{Element, QueryLabel};
    match label {
        QueryLabel::AnyGroup => Some("G".to_string()),
        QueryLabel::Elements(list) => {
            let symbols: Option<Vec<_>> = list
                .atomic_numbers()
                .iter()
                .map(|&z| Element::from_atomic_number(z).map(|element| element.symbol()))
                .collect();
            let not = if list.is_negated() { "!" } else { "" };
            Some(format!("[{not}{}]", symbols?.join(",")))
        }
        _ => None,
    }
}

/// Parse what `query_label_text` writes.
fn parse_query_label(text: &str) -> Option<chematic::core::QueryLabel> {
    use chematic::core::{Element, ElementList, QueryLabel};
    if text == "G" {
        return Some(QueryLabel::AnyGroup);
    }
    let list = text.strip_prefix('[')?.strip_suffix(']')?;
    let (symbols, negated) = match list.strip_prefix('!') {
        Some(rest) => (rest, true),
        None => (list, false),
    };
    let numbers: Option<Vec<u8>> = symbols
        .split(',')
        .map(|symbol| Element::from_symbol(symbol).map(|element| element.atomic_number()))
        .collect();
    ElementList::new(numbers?, negated).map(QueryLabel::Elements)
}

/// Parse a DTO wildcard label; unknown text leaves a plain `*`.
pub(crate) fn parse_wildcard_label(text: &str) -> Option<chematic::core::WildcardLabel> {
    use chematic::core::{GenericLabel, RGroupLabel, WildcardLabel};
    if let Some(generic) = GenericLabel::from_symbol(text) {
        return Some(WildcardLabel::Generic(generic));
    }
    if text == "R" {
        return Some(WildcardLabel::RGroup(RGroupLabel::unnumbered()));
    }
    text.strip_prefix('R')
        .and_then(|digits| digits.parse::<u16>().ok())
        .and_then(RGroupLabel::numbered)
        .map(WildcardLabel::RGroup)
}

#[cfg(test)]
mod twin_ligand_tests {
    use super::drop_parity_with_twin_ligands;
    use chematic::core::Chirality;

    fn parities(smiles: &str) -> usize {
        let mut molecule = chematic::smiles::parse(smiles).unwrap();
        drop_parity_with_twin_ligands(&mut molecule);
        molecule.atoms().filter(|(_, a)| a.chirality != Chirality::None).count()
    }

    #[test]
    fn only_distinct_end_atoms_keep_a_centre() {
        assert_eq!(parities("[Ti@@](C)(C)(OC(C)C)OC(C)C"), 0);
        assert_eq!(parities("C[C@H](N)O"), 1);
        // Isotopes tell the two methyls apart.
        assert_eq!(parities("C[C@H]([13CH3])O"), 1);
    }
}
