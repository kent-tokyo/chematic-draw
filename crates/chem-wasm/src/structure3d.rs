//! Reading structures that come with 3D coordinates: PDB, mmCIF, crystal CIF
//! and XYZ. They are shown as they are, not turned into a drawing.

use chematic::core::Element;
use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::js::to_js;

/// The viewer draws with a 2D canvas, which stays usable to about this size.
const MAX_ATOMS: usize = 5_000;

#[derive(Serialize)]
pub(crate) struct SiteDto {
    pub element: &'static str,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    /// Covalent radius in Å, from which the viewer infers bonds.
    pub radius: f32,
}

#[derive(Serialize)]
pub(crate) struct Structure3dDto {
    pub format: &'static str,
    pub atoms: Vec<SiteDto>,
    /// The unit cell's three edge vectors, for a crystal.
    pub cell: Option<[[f64; 3]; 3]>,
}

fn site(element: Element, x: f64, y: f64, z: f64) -> SiteDto {
    SiteDto {
        element: element.symbol(),
        x,
        y,
        z,
        radius: element.covalent_radius(),
    }
}

/// "CA" and "Ca" both name calcium.
fn element(symbol: &str) -> Option<Element> {
    let symbol = symbol.trim();
    let mut name = String::new();
    for (i, c) in symbol.chars().enumerate() {
        name.push(if i == 0 {
            c.to_ascii_uppercase()
        } else {
            c.to_ascii_lowercase()
        });
    }
    Element::from_symbol(if name == "D" { "H" } else { &name })
}

fn read_mmcif(text: &str) -> Result<Structure3dDto, String> {
    let result = chematic::mol::parse_mmcif(text).map_err(|e| format!("mmCIF: {e}"))?;
    let first = result.atoms.first().map(|a| a.model_num);
    let atoms = result
        .atoms
        .iter()
        .filter(|a| Some(a.model_num) == first && matches!(a.alt_loc, None | Some('A' | '1')))
        .map(|a| site(a.element, a.x, a.y, a.z))
        .collect();
    Ok(Structure3dDto {
        format: "mmCIF",
        atoms,
        cell: None,
    })
}

fn read_cif(text: &str) -> Result<Structure3dDto, String> {
    let result = chematic::mol::cif::parse_cif_periodic_structure(text)
        .map_err(|e| format!("CIF: {e:?}"))?;
    let lattice = result.structure.lattice();
    let atoms = result
        .structure
        .sites()
        .iter()
        .filter_map(|s| {
            let [x, y, z] = lattice.frac_to_cart(s.fractional).0;
            s.species.first().map(|sp| site(sp.element, x, y, z))
        })
        .collect();
    Ok(Structure3dDto {
        format: "CIF",
        atoms,
        cell: Some(lattice.matrix()),
    })
}

fn read_pdb(text: &str) -> Result<Structure3dDto, String> {
    // Only the first model of an ensemble.
    let model = text.split("\nENDMDL").next().unwrap_or(text);
    let mut atoms = Vec::new();
    for line in model.lines() {
        if !(line.starts_with("ATOM  ") || line.starts_with("HETATM")) {
            continue;
        }
        let column = |from: usize, to: usize| line.get(from..to.min(line.len())).unwrap_or("").trim();
        if !matches!(column(16, 17), "" | "A" | "1") {
            continue;
        }
        let number = |from, to| {
            column(from, to)
                .parse::<f64>()
                .ok()
                .filter(|v| v.is_finite())
                .ok_or_else(|| format!("PDB: bad coordinates in \"{line}\""))
        };
        // Old files leave the element column empty; the name starts with it.
        let symbol = match column(76, 78) {
            "" => column(12, 14).trim_start_matches(|c: char| c.is_ascii_digit()),
            symbol => symbol,
        };
        let found = element(symbol)
            .or_else(|| symbol.get(..1).and_then(element))
            .ok_or_else(|| format!("PDB: unknown element \"{symbol}\""))?;
        atoms.push(site(found, number(30, 38)?, number(38, 46)?, number(46, 54)?));
    }
    Ok(Structure3dDto {
        format: "PDB",
        atoms,
        cell: None,
    })
}

fn read_xyz(text: &str) -> Result<Structure3dDto, String> {
    let mut lines = text.trim_start().lines();
    let count: usize = lines
        .next()
        .and_then(|l| l.trim().parse().ok())
        .ok_or("Not a PDB, mmCIF, CIF or XYZ file")?;
    lines.next();
    let atoms = lines
        .take(count.min(MAX_ATOMS + 1))
        .map(|line| {
            let mut parts = line.split_whitespace();
            let found = parts.next().and_then(element);
            let mut number = || parts.next().and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite());
            match (found, number(), number(), number()) {
                (Some(e), Some(x), Some(y), Some(z)) => Ok(site(e, x, y, z)),
                _ => Err(format!("XYZ: cannot read \"{line}\"")),
            }
        })
        .collect::<Result<Vec<_>, _>>()?;
    if atoms.len() < count.min(MAX_ATOMS + 1) {
        return Err("XYZ: the file ends early".into());
    }
    Ok(Structure3dDto {
        format: "XYZ",
        atoms,
        cell: None,
    })
}

pub(crate) fn read_structure_impl(text: &str) -> Result<Structure3dDto, String> {
    let structure = if text.contains("_atom_site.") {
        read_mmcif(text)
    } else if text.contains("_cell_length_a") {
        read_cif(text)
    } else if text.lines().any(|l| l.starts_with("ATOM  ") || l.starts_with("HETATM")) {
        read_pdb(text)
    } else {
        read_xyz(text)
    }?;
    match structure.atoms.len() {
        0 => Err("The file holds no atoms".into()),
        n if n > MAX_ATOMS => Err(format!("More than {MAX_ATOMS} atoms")),
        _ => Ok(structure),
    }
}

/// A PDB, mmCIF, CIF or XYZ file as atoms in space.
#[wasm_bindgen]
pub fn read_structure_3d(text: &str) -> Result<JsValue, JsValue> {
    let structure = read_structure_impl(text).map_err(|e| JsValue::from_str(&e))?;
    to_js(&structure)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_crystal_with_its_cell() {
        let cif = "data_NaCl\n_cell_length_a 5.64\n_cell_length_b 5.64\n_cell_length_c 5.64\n\
            _cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\n\
            loop_\n_atom_site_label\n_atom_site_type_symbol\n\
            _atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n\
            Na1 Na 0.0 0.0 0.0\nCl1 Cl 0.5 0.5 0.5\n";
        let s = read_structure_impl(cif).unwrap();
        assert_eq!((s.format, s.atoms.len()), ("CIF", 2));
        assert!((s.atoms[1].x - 2.82).abs() < 1e-6);
        assert!((s.cell.unwrap()[0][0] - 5.64).abs() < 1e-6);
    }

    #[test]
    fn reads_the_first_model_of_a_pdb_file() {
        let atom = "HETATM    1 CA    CA A   1       1.000   2.000   3.000  1.00  0.00          CA";
        let pdb = format!("MODEL        1\n{atom}\nENDMDL\nMODEL        2\n{atom}\nENDMDL\n");
        let s = read_structure_impl(&pdb).unwrap();
        assert_eq!((s.atoms.len(), s.atoms[0].element, s.atoms[0].z), (1, "Ca", 3.0));
    }

    #[test]
    fn reads_mmcif_and_xyz() {
        let mmcif = "data_x\nloop_\n_atom_site.group_PDB\n_atom_site.id\n_atom_site.type_symbol\n\
            _atom_site.label_atom_id\n_atom_site.label_comp_id\n_atom_site.label_asym_id\n\
            _atom_site.label_seq_id\n_atom_site.Cartn_x\n_atom_site.Cartn_y\n_atom_site.Cartn_z\n\
            ATOM 1 N N ALA A 1 1.0 2.0 3.0\n";
        assert_eq!(read_structure_impl(mmcif).unwrap().atoms[0].element, "N");
        let s = read_structure_impl("2\nwater half\nO 0 0 0\nH 0.96 0 0\n").unwrap();
        assert_eq!((s.format, s.atoms.len()), ("XYZ", 2));
        assert!(read_structure_impl("3\nshort\nO 0 0 0\n").is_err());
        assert!(read_structure_impl("CCO").is_err());
    }
}
