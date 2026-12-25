//! Reading and writing molecule file formats.

use wasm_bindgen::prelude::*;
use crate::double_bond::mark_unstated;
use crate::dto::MoleculeDto;
use crate::js::{from_js, to_js};
use crate::molecule_conversion::{chem_to_dto, chem_to_file_dto, dto_to_chem, dto_to_coords};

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
        return Ok(to_dto(&mol, Some(&coords)));
    }

    // Try SDF (positional header, like MOL — do not trim)
    if sniff.contains("$$$$") {
        let records = mol::parse_sdf_with_coords(text)
            .map_err(|e| JsValue::from_str(&format!("SDF parse failed: {e}")))?;
        let (mol, _meta, coords) = records
            .into_iter()
            .next()
            .ok_or_else(|| JsValue::from_str("SDF: no records found"))?;
        return Ok(to_dto(&mol, Some(&coords)));
    }

    // Try MOL V3000 (must come before V2000; positional header, do not trim)
    if sniff.contains("V3000") {
        let (mol, _meta, coords) = mol::parse_mol_v3000_with_coords(text)
            .map_err(|e| JsValue::from_str(&format!("MOL V3000 parse failed: {e}")))?;
        return Ok(to_dto(&mol, Some(&coords)));
    }

    // Try MOL V2000 (positional header, do not trim)
    if sniff.contains("M  END") {
        let (mol, _meta, coords) = mol::parse_mol_with_coords(text)
            .map_err(|e| JsValue::from_str(&format!("MOL V2000 parse failed: {e}")))?;
        return Ok(to_dto(&mol, Some(&coords)));
    }

    // Fallback to SMILES
    let mol = smiles::parse(sniff)
        .map_err(|e| JsValue::from_str(&format!("SMILES parse failed: {e}")))?;
    let mut dto = to_dto(&mol, None);
    mark_unstated(&mut dto);
    Ok(dto)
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
    let chem_mol = dto_to_chem(mol)?;
    let coords = dto_to_coords(mol);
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
    let chem_mol = dto_to_chem(mol)?;
    let coords = dto_to_coords(mol);
    let meta = chematic::mol::MolMetadata::default();
    Ok(chematic::mol::write_mol_v3000(&chem_mol, &meta, &coords))
}

/// Generate SDF string (single record).
#[wasm_bindgen]
pub fn to_sdf(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    let coords = dto_to_coords(&mol);
    let meta = chematic::mol::MolMetadata::default();
    Ok(chematic::mol::write_sdf(&[(&chem_mol, &meta, &coords)]))
}

/// Generate CML string with coordinates.
#[wasm_bindgen]
pub fn to_cml(mol_json: &JsValue) -> Result<String, JsValue> {
    let mol: MoleculeDto = from_js(mol_json)?;
    let chem_mol = dto_to_chem(&mol)?;
    let coords = dto_to_coords(&mol);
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
                let chem = dto_to_chem(dto)?;
                let coords = dto_to_coords(dto);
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
                if record.lines().any(|line| line.starts_with("M  STY")) {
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

/// The records of an SDF file, without their `$$$$` lines.
fn sdf_records(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        while !rest.trim().is_empty() {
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
            if !record.trim().is_empty() {
                return Some(record);
            }
        }
        None
    })
}

fn convert_record(record: &str, target: Target) -> Result<String, JsValue> {
    let Some(end) = record.lines().position(|line| line.starts_with("M  END")) else {
        return Err(JsValue::from_str("no \"M  END\" line"));
    };
    let written = target.write(&parse_with(record, chem_to_file_dto)?)?;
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
