//! Reading and writing molecule file formats.

use wasm_bindgen::prelude::*;
use crate::double_bond::mark_unstated;
use crate::dto::MoleculeDto;
use crate::figure::median_bond_length;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::{
    chem_to_dto, chem_to_file_dto, dto_to_chem, dto_to_coords, dto_to_file_chem, parse_wildcard_label,
};

/// Parse any supported format: CDXML, CML, SDF, MOL V3000/V2000, SMILES.
/// Returns molecule with atoms and bonds as JSON. Returns error string on failure.
#[wasm_bindgen]
pub fn parse_any(text: &str) -> Result<JsValue, JsValue> {
    parse_any_impl(text).and_then(|mol| {
        to_js(&mol)
    })
}

pub(crate) fn parse_any_impl(text: &str) -> Result<MoleculeDto, JsValue> {
    parse_with(text, chem_to_dto)
}

/// Bond length of a drawn structure, and of the MOL and CML files written.
const CANVAS_BOND: f64 = 40.0;
const FILE_BOND: f64 = 1.5;

/// Files state coordinates in their own units (about 1.5 a bond); draw them at
/// the canvas size, so they are not opened as one overlapping spot.
pub(crate) fn to_canvas(mut dto: MoleculeDto) -> MoleculeDto {
    // Without bonds (separate ions) only a small extent tells file units.
    let length = median_bond_length(&dto)
        .or_else(|| compact(dto.atoms.iter().map(|atom| (atom.x, atom.y))).then_some(FILE_BOND));
    if let Some(length) = length.filter(|length| *length < 10.0) {
        let scale = CANVAS_BOND / length;
        for atom in &mut dto.atoms {
            atom.x *= scale;
            atom.y *= scale;
        }
    }
    dto
}

/// Every atom lies within 10 units of the first one.
fn compact(mut points: impl Iterator<Item = (f64, f64)>) -> bool {
    let Some((x0, y0)) = points.next() else {
        return false;
    };
    points.all(|(x, y)| (x - x0).hypot(y - y0) < 10.0)
}

/// Coordinates for a MOL or CML file: a bond is 1.5 long, not 40. Without
/// bonds the reader can only tell file units by a small extent, so a wider
/// arrangement is written as drawn.
pub(crate) fn file_coords(dto: &MoleculeDto) -> Vec<(f64, f64)> {
    let length = median_bond_length(dto);
    let scale = FILE_BOND / length.unwrap_or(CANVAS_BOND);
    let coords = dto_to_coords(dto);
    let scaled: Vec<(f64, f64)> = coords.iter().map(|&(x, y)| (x * scale, y * scale)).collect();
    if length.is_none() && !compact(scaled.iter().copied()) {
        return coords;
    }
    scaled
}

type ToDto = fn(&chematic::core::Molecule, Option<&[(f64, f64)]>) -> MoleculeDto;

fn parse_with(text: &str, to_dto: ToDto) -> Result<MoleculeDto, JsValue> {
    use chematic::mol;
    use chematic::smiles;

    // `sniff` (trimmed) is ONLY for format detection below, never for the
    // actual parse calls on MOL/SDF/V3000: those formats' first three lines
    // (title/program/comment) are POSITIONAL, and an empty title — entirely
    // legitimate, and exactly what this bridge's own to_mol_v2000/to_sdf
    // writers produce — starts with a blank line. Trimming that blank line
    // away shifts every subsequent line up by one, so the parser reads what
    // was really the first atom line as the counts line and fails with
    // "missing V2000 version tag". (Found via this bridge's own write/parse
    // round-trip failing on its own output — see internal_docs/ROADMAP.md.)
    // CDXML/CML (XML, whitespace-insensitive) and the SMILES fallback
    // (single-line) have no such positional sensitivity, so they use the
    // trimmed form for robustness against incidentally pasted whitespace.
    let sniff = text.trim();

    // FASTA and HELM first: a HELM string ends in "$$$$", like an SDF record.
    if crate::sequence::is_sequence(sniff) {
        let mol = crate::sequence::read_sequence(sniff).map_err(|e| JsValue::from_str(&e))?;
        return Ok(to_dto(&mol, None));
    }

    // InChI: the first line only; AuxInfo and InChIKey lines may follow it.
    if sniff.starts_with("InChI=") {
        let line = sniff.lines().next().unwrap_or_default().trim();
        let mol = chematic_inchi::rdkit_mol_from_inchi(line)
            .map_err(|e| JsValue::from_str(&format!("InChI parse failed: {e}")))?;
        let mut dto = to_dto(&mol, None);
        mark_unstated(&mut dto);
        return Ok(dto);
    }

    // RDF: the first molecule record. Reactions are opened from the reaction panel.
    if sniff.starts_with("$RDFILE") {
        let document = mol::parse_rdfile(sniff)
            .map_err(|e| JsValue::from_str(&format!("RDF parse failed: {e}")))?;
        let block = document
            .records
            .iter()
            .find(|record| record.kind == mol::RdfileKind::Molecule)
            .and_then(|record| record.structure.as_deref())
            .ok_or_else(|| {
                JsValue::from_str("RDF: no molecule record (open reactions from the reaction panel)")
            })?;
        return parse_with(block, to_dto);
    }

    if let Some(format) = crate::interchange::sniff(sniff) {
        return crate::interchange::read(format, text).map_err(|e| JsValue::from_str(&e));
    }

    // Try CDXML
    if sniff.contains("<CDXML") {
        let fragments = mol::parse_cdxml_all(sniff)
            .map_err(|e| JsValue::from_str(&format!("CDXML parse failed: {e}")))?;
        return merge_fragment_dtos(fragments, to_dto);
    }

    // Try CML
    if (sniff.starts_with("<?xml") || sniff.starts_with("<molecule") || sniff.contains("<cml"))
        && sniff.contains("elementType")
    {
        let (mol, coords) = mol::parse_cml(sniff)
            .map_err(|e| JsValue::from_str(&format!("CML parse failed: {e}")))?;
        let mut mol = read_cml_stereo(sniff, mol.atom_count()).unwrap_or(mol);
        mark_cml_either(sniff, &mut mol);
        return Ok(to_canvas(to_dto(&mol, Some(&coords))));
    }

    // Try SDF (positional header, like MOL — do not trim)
    if sniff.contains("$$$$") {
        // chematic's SDF reader takes V2000 only here; read the first V3000 record as MOL.
        if let Some(block) = sdf_records(text).next().and_then(mol_block).filter(|block| is_v3000(block)) {
            return parse_with(&block, to_dto);
        }
        let records = mol::parse_sdf_with_coords(text)
            .map_err(|e| JsValue::from_str(&format!("SDF parse failed: {e}")))?;
        let (mol, _meta, coords) = records
            .into_iter()
            .next()
            .ok_or_else(|| JsValue::from_str("SDF: no records found"))?;
        return Ok(to_canvas(to_dto(&mol, Some(&coords))));
    }

    // Try MOL V3000 (must come before V2000; positional header, do not trim)
    if is_v3000(text) {
        // The V3000 reader takes nothing after "M  END", where an SDF record has data items.
        let block = mol_block(text);
        let (mol, _meta, coords) = mol::parse_mol_v3000_with_coords(block.as_deref().unwrap_or(text))
            .map_err(|e| JsValue::from_str(&format!("MOL V3000 parse failed: {e}")))?;
        return Ok(to_canvas(to_dto(&mol, Some(&coords))));
    }

    // Try MOL V2000 (positional header, do not trim)
    if sniff.contains("M  END") {
        let (mol, _meta, coords) = mol::parse_mol_with_coords(text)
            .map_err(|e| JsValue::from_str(&format!("MOL V2000 parse failed: {e}")))?;
        return Ok(to_canvas(to_dto(&mol, Some(&coords))));
    }

    if is_cxsmiles(sniff) {
        return parse_cx(sniff, to_dto);
    }

    // Fallback to SMILES
    let mol = smiles::parse(sniff)
        .map_err(|e| JsValue::from_str(&format!("SMILES parse failed: {e}")))?;
    let mut dto = to_dto(&mol, None);
    mark_unstated(&mut dto);
    Ok(dto)
}

/// A SMILES followed by an extension block between `|` signs.
fn is_cxsmiles(text: &str) -> bool {
    text.split_once(" |").is_some_and(|(_, block)| block.contains('|'))
}

/// CXSMILES: the SMILES with atom labels and, when stated, coordinates.
fn parse_cx(text: &str, to_dto: ToDto) -> Result<MoleculeDto, JsValue> {
    use chematic::smiles;

    let cx = smiles::parse_cxsmiles(text)
        .map_err(|e| JsValue::from_str(&format!("CXSMILES parse failed: {e}")))?;
    let coords: Option<Vec<(f64, f64)>> = smiles::cx::cx_coordinates(text, cx.mol.atom_count())
        .map_err(|e| JsValue::from_str(&format!("CXSMILES parse failed: {e}")))?
        .map(|points| points.iter().map(|point| (point.x, point.y)).collect());
    let mut dto = to_dto(&cx.mol, coords.as_deref());
    for (atom, label) in dto.atoms.iter_mut().zip(&cx.atom_labels) {
        let Some(label) = label else { continue };
        if atom.wildcard && parse_wildcard_label(label).is_some() {
            atom.wildcard_label = Some(label.clone());
            atom.display_label = Some(label.clone());
        }
    }
    if coords.is_some() {
        return Ok(to_canvas(dto));
    }
    mark_unstated(&mut dto);
    Ok(dto)
}

/// A MOL file is V3000 when its counts line (the fourth) says so.
fn is_v3000(text: &str) -> bool {
    text.lines().nth(3).is_some_and(|line| line.trim_end().ends_with("V3000"))
        || text.lines().any(|line| line.starts_with("M  V30 BEGIN CTAB"))
}

/// The structure part of a MOL or SDF record: everything through "M  END".
fn mol_block(record: &str) -> Option<String> {
    let mut block = String::new();
    for line in record.lines() {
        if line.starts_with("M  END") {
            block.push_str("M  END\n");
            return Some(block);
        }
        block.push_str(line);
        block.push('\n');
    }
    None
}

/// Flatten disconnected CDXML fragments into the editor's single-molecule
/// DTO while preserving every atom, bond, and source coordinate. The editor
/// has no page/component container at this boundary, so IDs are rebased to
/// remain unique and disconnected topology is retained explicitly.
fn merge_fragment_dtos(
    fragments: Vec<(chematic::core::Molecule, Vec<(f64, f64)>)>,
    to_dto: ToDto,
) -> Result<MoleculeDto, JsValue> {
    let mut merged = MoleculeDto { atoms: Vec::new(), bonds: Vec::new() };
    for (molecule, coords) in fragments {
        // CDXML page coordinates are y-down, like the editor's; chem_to_dto
        // takes y-up (MOL) coordinates and flips them. Without this the
        // drawing came in upside down and every wedge read back as the
        // mirror image.
        let coords: Vec<(f64, f64)> = coords.iter().map(|&(x, y)| (x, -y)).collect();
        let mut fragment = to_dto(&molecule, Some(&coords));
        let atom_offset = u32::try_from(merged.atoms.len())
            .map_err(|_| JsValue::from_str("CDXML contains too many atoms"))?;
        for atom in &mut fragment.atoms {
            atom.id = atom.id.checked_add(atom_offset)
                .ok_or_else(|| JsValue::from_str("CDXML atom id overflow"))?;
        }
        for bond in &mut fragment.bonds {
            bond.from = bond.from.checked_add(atom_offset)
                .ok_or_else(|| JsValue::from_str("CDXML bond endpoint overflow"))?;
            bond.to = bond.to.checked_add(atom_offset)
                .ok_or_else(|| JsValue::from_str("CDXML bond endpoint overflow"))?;
        }
        merged.atoms.extend(fragment.atoms);
        merged.bonds.extend(fragment.bonds);
    }
    // Each fragment numbered its bonds after its own atoms; number them after
    // all atoms so that no two bonds share an id.
    let atom_count = merged.atoms.len();
    for (i, bond) in merged.bonds.iter_mut().enumerate() {
        bond.id = u32::try_from(atom_count + i)
            .map_err(|_| JsValue::from_str("CDXML contains too many bonds"))?;
    }
    if merged.atoms.is_empty() {
        return Err(JsValue::from_str("CDXML: no molecules found"));
    }
    Ok(merged)
}

/// A ChemDraw binary CDX file as CDXML text. Graphics and reaction arrows are
/// not carried over.
#[wasm_bindgen]
pub fn cdx_to_cdxml(bytes: &[u8]) -> Result<String, JsValue> {
    chematic::mol::cdx_to_cdxml(bytes).map_err(|e| JsValue::from_str(&format!("CDX read failed: {e}")))
}

/// Generate SMILES string from a molecule.
#[wasm_bindgen]
pub fn to_smiles(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    smiles_text(&mol)
}

pub(crate) fn smiles_text(mol: &MoleculeDto) -> Result<String, JsValue> {
    Ok(chematic::smiles::write(&dto_to_chem(mol)?))
}

/// Generate canonical SMILES string from a molecule.
#[wasm_bindgen]
pub fn to_canonical_smiles(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    Ok(chematic::smiles::canonical_smiles(&chem_mol))
}

/// Generate MOL V2000 string with coordinates.
#[wasm_bindgen]
pub fn to_mol_v2000(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    mol_v2000_text(&mol)
}

pub(crate) fn mol_v2000_text(mol: &MoleculeDto) -> Result<String, JsValue> {
    let chem_mol = dto_to_file_chem(mol)?;
    let coords = file_coords(mol);
    let meta = chematic::mol::MolMetadata::default();
    Ok(chematic::mol::write_mol_with_coords(&chem_mol, &meta, &coords))
}

/// Generate MOL V3000 string with coordinates (for >999 atoms).
#[wasm_bindgen]
pub fn to_mol_v3000(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    mol_v3000_text(&mol)
}

pub(crate) fn mol_v3000_text(mol: &MoleculeDto) -> Result<String, JsValue> {
    let chem_mol = dto_to_file_chem(mol)?;
    let coords = file_coords(mol);
    let meta = chematic::mol::MolMetadata::default();
    Ok(chematic::mol::write_mol_v3000(&chem_mol, &meta, &coords))
}

/// Generate SDF string (single record).
#[wasm_bindgen]
pub fn to_sdf(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_file_chem(&mol)?;
    let coords = file_coords(&mol);
    let meta = chematic::mol::MolMetadata::default();
    Ok(chematic::mol::write_sdf(&[(&chem_mol, &meta, &coords)]))
}

/// Generate CML string with coordinates.
#[wasm_bindgen]
pub fn to_cml(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    let coords = file_coords(&mol);
    Ok(write_cml_with_stereo(&chem_mol, &coords))
}

/// CML with `atomParity` / `bondStereo`, so tetrahedral and double-bond
/// stereo survive. The conversion hub refuses dummy atoms, so a molecule with
/// wildcards takes the plain writer (the caller warns about that loss).
fn write_cml_with_stereo(molecule: &chematic::core::Molecule, coords: &[(f64, f64)]) -> String {
    use chematic::mol::{hub_write, HubOptions, HubStructure};
    let positions = coords.iter().map(|&(x, y)| [x, y, 0.0]).collect();
    let mut structure = HubStructure::from_molecule(molecule.clone(), Some(positions), "");
    structure.two_dimensional = true;
    let mut text = hub_write("cml", &[structure], &HubOptions::default())
        .unwrap_or_else(|_| chematic::mol::write_cml(molecule, Some(coords)));
    // CML has no "cis or trans" of its own; the MDL value 3 says it.
    for (index, bond) in molecule.bonds() {
        if molecule.bond_stereo_is_unspecified(index) {
            let open = cml_bond_tag(bond.atom1.0, bond.atom2.0);
            text = text.replace(
                &format!("{open}/>"),
                &format!("{open}>{CML_EITHER}</bond>"),
            );
        }
    }
    text
}

const CML_EITHER: &str = r#"<bondStereo convention="MDL">3</bondStereo>"#;

/// The start of a double bond element as both CML writers spell it.
fn cml_bond_tag(a: u32, b: u32) -> String {
    format!(r#"<bond atomRefs2="a{} a{}" order="2""#, a + 1, b + 1)
}

/// Leave open the double bonds `write_cml_with_stereo` marked so.
fn mark_cml_either(text: &str, molecule: &mut chematic::core::Molecule) {
    let open: Vec<_> = molecule
        .bonds()
        .filter(|(_, bond)| {
            let tag = cml_bond_tag(bond.atom1.0, bond.atom2.0);
            text.contains(&format!("{tag}>{CML_EITHER}"))
        })
        .map(|(index, _)| index)
        .collect();
    for index in open {
        molecule.set_bond_stereo_unspecified(index);
    }
}

/// The CML graph with the stereo the plain reader ignores, if it matches.
fn read_cml_stereo(text: &str, atom_count: usize) -> Option<chematic::core::Molecule> {
    use chematic::mol::{hub_read, HubOptions};
    let options = HubOptions::default();
    let structure = hub_read("cml", text, &options).ok()?.into_iter().next()?;
    let molecule = structure.graph(&options).ok()?;
    (molecule.atom_count() == atom_count).then_some(molecule)
}

/// The formats a file can be converted to without going through the editor.
#[derive(Clone, Copy)]
enum Target {
    Mol,
    MolV3000,
    Sdf,
    Smiles,
}

impl Target {
    fn from_name(name: &str) -> Result<Self, JsValue> {
        match name {
            "mol" => Ok(Self::Mol),
            "mol-v3000" => Ok(Self::MolV3000),
            "sdf" => Ok(Self::Sdf),
            "smiles" => Ok(Self::Smiles),
            _ => Err(JsValue::from_str(&format!("Unknown output format: {name}"))),
        }
    }

    fn write(self, dto: &MoleculeDto) -> Result<String, JsValue> {
        let v2000 = matches!(self, Self::Mol | Self::Sdf);
        if v2000 && (dto.atoms.len() > 999 || dto.bonds.len() > 999) {
            return Err(JsValue::from_str(
                "MOL V2000 and SDF cannot represent more than 999 atoms or bonds",
            ));
        }
        match self {
            Self::Mol => mol_v2000_text(dto),
            Self::MolV3000 => mol_v3000_text(dto),
            Self::Sdf => {
                let chem = dto_to_file_chem(dto)?;
                let coords = file_coords(dto);
                let meta = chematic::mol::MolMetadata::default();
                Ok(chematic::mol::write_sdf(&[(&chem, &meta, &coords)]))
            }
            Self::Smiles => Ok(chematic::smiles::canonical_smiles(&dto_to_chem(dto)?)),
        }
    }
}

/// Convert one structure (any format `parse_any` reads) to `mol`,
/// `mol-v3000`, `sdf` or canonical `smiles`. The same text as opening it and
/// saving it, without the molecule crossing to JavaScript and back.
#[wasm_bindgen]
pub fn convert_text(text: &str, to: &str) -> Result<String, JsValue> {
    Target::from_name(to)?.write(&parse_with(text, chem_to_file_dto)?)
}

/// What `convert_sdf` made of an SDF file.
#[derive(serde::Serialize)]
struct SdfConversion {
    /// The converted records, in order: an SDF, or one SMILES per line.
    text: String,
    converted: usize,
    errors: Vec<SdfProblem>,
    warnings: Vec<SdfProblem>,
}

#[derive(serde::Serialize)]
struct SdfProblem {
    /// 1-based position in the input.
    record: usize,
    message: String,
}

/// Convert every record of an SDF file to `sdf` or canonical `smiles` in one
/// call. Record names and data items are kept; a record that cannot be read is
/// reported and left out.
#[wasm_bindgen]
pub fn convert_sdf(text: &str, to: &str) -> Result<JsValue, JsValue> {
    let target = Target::from_name(to)?;
    if !matches!(target, Target::Sdf | Target::Smiles) {
        return Err(JsValue::from_str("An SDF file converts to sdf or smiles"));
    }
    let mut result = SdfConversion {
        text: String::new(),
        converted: 0,
        errors: Vec::new(),
        warnings: Vec::new(),
    };
    for (index, record) in sdf_records(text).enumerate() {
        let number = index + 1;
        match convert_record(record, target) {
            Ok(converted) => {
                result.text.push_str(&converted);
                result.converted += 1;
                if has_sgroups(record) {
                    result.warnings.push(SdfProblem {
                        record: number,
                        message: "S-groups are not carried over".to_string(),
                    });
                }
            }
            Err(error) => result.errors.push(SdfProblem {
                record: number,
                message: error.as_string().unwrap_or_else(|| "unreadable record".to_string()),
            }),
        }
    }
    to_js(&result)
}

/// The records of an SDF file, without their `$$$$` lines. Empty records are
/// kept so that positions match the file; blank text after the last is not one.
fn sdf_records(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.trim().is_empty() {
            return None;
        }
        let mut end = 0;
        let mut after = rest.len();
        for line in rest.split_inclusive('\n') {
            if line.trim_end() == "$$$$" {
                after = end + line.len();
                break;
            }
            end += line.len();
        }
        let record = &rest[..end];
        rest = &rest[after..];
        Some(record)
    })
}

/// S-groups are written `M  STY` in V2000 and in an SGROUP block in V3000.
fn has_sgroups(record: &str) -> bool {
    record
        .lines()
        .take_while(|line| !line.starts_with("M  END"))
        .any(|line| line.starts_with("M  STY") || line.starts_with("M  V30 BEGIN SGROUP"))
}

fn convert_record(record: &str, target: Target) -> Result<String, JsValue> {
    if record.trim().is_empty() {
        return Err(JsValue::from_str("empty record"));
    }
    let Some(end) = record.lines().position(|line| line.starts_with("M  END")) else {
        return Err(JsValue::from_str("no \"M  END\" line"));
    };
    // Only the structure is read; the data items are copied as they are.
    let block = mol_block(record).unwrap_or_default();
    let written = target.write(&parse_with(&block, chem_to_file_dto)?)?;
    let name = record.lines().next().unwrap_or_default().trim_end();
    if matches!(target, Target::Smiles) {
        return Ok(if name.is_empty() {
            format!("{written}\n")
        } else {
            format!("{written}\t{name}\n")
        });
    }
    // The writer knows neither the name nor the data items.
    let (_, body) = written.split_once('\n').unwrap_or_default();
    let body = body.trim_end().trim_end_matches("$$$$");
    let mut out = format!("{name}\n{body}");
    for line in record.lines().skip(end + 1) {
        out.push_str(line);
        out.push('\n');
    }
    out.push_str("$$$$\n");
    Ok(out)
}

/// Generate SVG with SMILES metadata embedded.
#[wasm_bindgen]
pub fn to_svg_with_metadata(mol_json: &JsValue) -> Result<String, JsValue> {
    use chematic::depict::{Layout, Point, RenderOptions, render_svg_with_metadata};

    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    let coords = dto_to_coords(&mol);

    let layout = Layout {
        // dto_to_coords counts y upwards, SVG downwards.
        coords: coords.into_iter().map(|(x, y)| Point { x, y: -y }).collect(),
    };

    let opts = RenderOptions::with_cpk_colors_for(&chem_mol);
    let smiles = chematic::smiles::canonical_smiles(&chem_mol);

    Ok(render_svg_with_metadata(&chem_mol, &layout, &opts, &smiles))
}

#[cfg(test)]
mod bondless_tests {
    use super::*;

    #[test]
    fn far_apart_ions_keep_their_places_through_a_file() {
        for apart in [5.0, 100.0, 266.0, 267.0, 300.0, 2000.0] {
            let mut drawn = parse_any_impl("[Na+].[Cl-]").unwrap();
            (drawn.atoms[0].x, drawn.atoms[0].y, drawn.atoms[1].x, drawn.atoms[1].y) = (0.0, 0.0, apart, 0.0);
            let mut read = drawn.clone();
            for (atom, (x, y)) in read.atoms.iter_mut().zip(file_coords(&drawn)) {
                (atom.x, atom.y) = (x, y);
            }
            let read = to_canvas(read);
            assert!((read.atoms[1].x - apart).abs() < 0.01, "{apart} came back as {}", read.atoms[1].x);
        }
    }
}

#[cfg(test)]
mod input_tests {
    use super::*;

    #[test]
    fn reads_inchi_cxsmiles_and_rdf() {
        let ethanol = parse_any_impl("InChI=1S/C2H6O/c1-2-3/h3H,2H2,1H3").unwrap();
        assert_eq!(ethanol.atoms.len(), 3);
        let labelled = parse_any_impl("*C(=O)O |$R1;;;$|").unwrap();
        assert_eq!(labelled.atoms[0].wildcard_label.as_deref(), Some("R1"));
        let placed = parse_any_impl("CCO |(0,0,;1.5,0,;3,0,)|").unwrap();
        assert!((placed.atoms[1].x - placed.atoms[0].x - CANVAS_BOND).abs() < 1e-6);
        let block = "\n\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.5000    0.0000    0.0000 O   0  0\n  1  2  1  0\nM  END\n";
        let rdf = format!("$RDFILE 1\n$DATM    01/01/26 00:00\n$MFMT\n{block}");
        assert_eq!(parse_any_impl(&rdf).unwrap().atoms.len(), 2, "{rdf}");
    }
}
