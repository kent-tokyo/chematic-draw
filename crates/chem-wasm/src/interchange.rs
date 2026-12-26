//! Structure files of other programs: Marvin (MRV), Tripos MOL2, CXSMILES,
//! ChemDoodle JSON and PubChem JSON.

use chematic::core::{AtomIdx, BondIdx, BondOrder, Chirality, Molecule};
use chematic::mol::{hub_read, hub_write, HubOptions, HubStructure};
use chematic::core::Point3;
use chematic::smiles::CxSmiles;
use wasm_bindgen::prelude::*;

use crate::double_bond::mark_unstated;
use crate::dto::MoleculeDto;
use crate::formats::file_coords;
use crate::js::from_js;
use crate::molecule_conversion::{chem_to_dto, dto_to_chem, wildcard_label_symbol};

/// The format of a structure file that only this module reads, by its content.
pub(crate) fn sniff(text: &str) -> Option<&'static str> {
    if text.starts_with("@<TRIPOS>") || text.contains("\n@<TRIPOS>MOLECULE") {
        return Some("mol2");
    }
    if text.starts_with('<') && (text.contains("<MDocument") || text.contains("<MChemicalStruct")) {
        return Some("mrv");
    }
    if text.starts_with('{') && text.contains("\"PC_Compounds\"") {
        return Some("pubchem");
    }
    if text.starts_with('{') && text.contains("\"m\"") && text.contains("\"a\"") {
        return Some("cdjson");
    }
    None
}

/// Read the first structure of a file of `format`.
pub(crate) fn read(format: &str, text: &str) -> Result<MoleculeDto, String> {
    if format == "pubchem" {
        return read_pubchem(text);
    }
    let options = HubOptions::default();
    let failed = |e: String| format!("{} read failed: {e}", format.to_uppercase());
    let structure = hub_read(format, text, &options)
        .map_err(|e| failed(e.to_string()))?
        .into_iter()
        .next()
        .ok_or_else(|| failed("no structure".into()))?;
    let mut molecule = structure.graph(&options).map_err(|e| failed(e.to_string()))?;
    let positions = structure.positions.as_deref();
    // MOL2 draws no wedges, so a centre read from a flat file would be invented.
    if format == "mol2" && positions.is_none_or(|p| p.iter().all(|q| q[2].abs() < 1e-3)) {
        for i in 0..molecule.atom_count() {
            molecule.set_chirality(AtomIdx(i as u32), Chirality::None);
        }
    }
    place(molecule, positions)
}

fn read_pubchem(text: &str) -> Result<MoleculeDto, String> {
    let compounds = chematic::mol::parse_pubchem_json(text).map_err(|e| format!("PubChem JSON read failed: {e}"))?;
    let compound = compounds.first().ok_or("PubChem JSON holds no compound")?;
    let molecule = compound.to_molecule().map_err(|e| format!("PubChem JSON read failed: {e}"))?;
    let positions = compound.conformers.first().map(|c| c.positions.clone());
    place(molecule, positions.as_deref())
}

/// Lay a read molecule out on the canvas: as drawn when the file has a flat
/// drawing, otherwise anew, with the configurations the positions show.
fn place(mut molecule: Molecule, positions: Option<&[[f64; 3]]>) -> Result<MoleculeDto, String> {
    let positions = positions.filter(|p| p.len() == molecule.atom_count() && !p.is_empty());
    let flat = positions.is_some_and(|p| {
        p.iter().all(|q| q[2].abs() < 1e-3) && p.iter().any(|q| q[0] != p[0][0] || q[1] != p[0][1])
    });
    if let Some(p) = positions.filter(|_| !flat) {
        let points: Vec<(f64, f64, f64)> = p.iter().map(|q| (q[0], q[1], q[2])).collect();
        // The MOL2 reader states the centres itself; others may not.
        let stated = molecule.atoms().any(|(_, a)| a.chirality != Chirality::None);
        if !stated && p.iter().any(|q| q[2].abs() >= 1e-3) {
            crate::from_3d::set_configurations(&mut molecule, &points);
        }
    }
    // Rebuilding the graph drops notes such as "either" on a double bond.
    let explicit = molecule.atoms().any(|(i, atom)| removed(&molecule, i, atom));
    let heavy = if explicit { chematic::chem::remove_hydrogens(&molecule) } else { molecule.clone() };
    if flat {
        let p = positions.unwrap_or_default();
        // `remove_hydrogens` keeps the order of the atoms it keeps.
        let kept: Vec<(f64, f64)> = molecule
            .atoms()
            .zip(p)
            .filter(|((i, atom), _)| !removed(&molecule, *i, atom))
            .map(|(_, q)| (q[0], q[1]))
            .collect();
        if kept.len() == heavy.atom_count() {
            return Ok(crate::formats::to_canvas(chem_to_dto(&heavy, Some(&kept))));
        }
    }
    let mut dto = chem_to_dto(&heavy, None);
    mark_unstated(&mut dto);
    Ok(dto)
}

fn removed(molecule: &Molecule, index: AtomIdx, atom: &chematic::core::Atom) -> bool {
    atom.element == chematic::core::Element::H
        && atom.isotope.is_none()
        && atom.charge == 0
        && molecule
            .neighbors(index)
            .next()
            .is_some_and(|(n, _)| molecule.atom(n).element != chematic::core::Element::H)
        && molecule.neighbors(index).count() == 1
}

/// A drawing as an MRV or MOL2 file.
fn write_hub(format: &str, dto: &MoleculeDto) -> Result<String, JsValue> {
    let molecule = dto_to_chem(dto)?;
    // MOL2 has no wedges: a centre is only kept by positions in space.
    let solid = format == "mol2" && molecule.atoms().any(|(_, a)| a.chirality != Chirality::None);
    let mut structure = if solid {
        let (full, positions) = embed(&molecule)?;
        HubStructure::from_molecule(full, Some(positions), "")
    } else {
        let positions = file_coords(dto).iter().map(|&(x, y)| [x, y, 0.0]).collect();
        HubStructure::from_molecule(molecule, Some(positions), "")
    };
    structure.two_dimensional = !solid;
    hub_write(format, &[structure], &HubOptions::default())
        .map_err(|e| JsValue::from_str(&format!("{} export failed: {e}", format.to_uppercase())))
}

/// The molecule with its hydrogens, placed in space.
fn embed(molecule: &Molecule) -> Result<(Molecule, Vec<[f64; 3]>), JsValue> {
    use chematic::threed::checked_status::{embed_or_dreiding, minimize_mmff94_report};
    let failed = |e: String| JsValue::from_str(&format!("MOL2 export failed: {e}"));
    let coords = embed_or_dreiding(molecule).coords;
    let (full, placed) = chematic::threed::add_hydrogens_with_coords(molecule, &coords)
        .map_err(|e| failed(e.to_string()))?;
    let report = minimize_mmff94_report(&full, &placed, 200);
    let points = if report.energy.is_some() { report.coords } else { placed };
    let positions = (0..full.atom_count())
        .map(|i| {
            let p = points.get(AtomIdx(i as u32));
            [p.x, p.y, p.z]
        })
        .collect();
    Ok((full, positions))
}

pub(crate) fn cxsmiles_text(dto: &MoleculeDto) -> Result<String, JsValue> {
    let molecule = dto_to_chem(dto)?;
    let n = molecule.atom_count();
    let atom_labels = (0..n)
        .map(|i| molecule.wildcard_label(AtomIdx(i as u32)).map(wildcard_label_symbol))
        .collect();
    let coords: Vec<Point3> = file_coords(dto).iter().map(|&(x, y)| Point3 { x, y, z: 0.0 }).collect();
    let (wavy_bonds, origins) = wavy_marks(&molecule);
    let cx = CxSmiles {
        mol: molecule,
        atom_labels,
        atom_props: Vec::new(),
        atom_radicals: vec![None; n],
        wavy_bonds,
    };
    chematic::smiles::cx::write_cxsmiles_with_coordinates(&cx, &origins, Some(&coords))
        .map_err(|e| JsValue::from_str(&format!("CXSMILES export failed: {e}")))
}

/// A double bond whose geometry is left open is said with a wavy bond beside
/// it, since the coordinates would otherwise state one.
fn wavy_marks(molecule: &Molecule) -> (Vec<BondIdx>, Vec<Option<AtomIdx>>) {
    let mut bonds = Vec::new();
    let mut origins = Vec::new();
    for (index, bond) in molecule.bonds() {
        if !molecule.bond_stereo_is_unspecified(index) {
            continue;
        }
        let beside = [bond.atom1, bond.atom2].into_iter().find_map(|end| {
            molecule
                .neighbors(end)
                .find(|&(_, b)| b != index && molecule.bond(b).order == BondOrder::Single && !bonds.contains(&b))
                .map(|(_, b)| (b, end))
        });
        if let Some((single, end)) = beside {
            bonds.push(single);
            origins.push(Some(end));
        }
    }
    (bonds, origins)
}

#[wasm_bindgen]
pub fn to_mrv(mol_json: &JsValue) -> Result<String, JsValue> {
    write_hub("mrv", &from_js(mol_json)?)
}

#[wasm_bindgen]
pub fn to_mol2(mol_json: &JsValue) -> Result<String, JsValue> {
    write_hub("mol2", &from_js(mol_json)?)
}

#[wasm_bindgen]
pub fn to_cxsmiles(mol_json: &JsValue) -> Result<String, JsValue> {
    cxsmiles_text(&from_js(mol_json)?)
}

/// A CDXML document as a ChemDraw binary CDX file. Arrows, shapes and colours
/// are not carried over.
#[wasm_bindgen]
pub fn cdxml_to_cdx(text: &str) -> Result<Vec<u8>, JsValue> {
    chematic::mol::cdxml_to_cdx(text).map_err(|e| JsValue::from_str(&format!("CDX export failed: {e}")))
}
