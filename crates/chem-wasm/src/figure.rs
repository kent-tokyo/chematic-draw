//! Depiction SVG for figures: the default look and the ACS journal settings.

use super::{MoleculeDto, dto_to_chem, dto_to_coords};
use chematic::depict::{LabelColors, Layout, Point, RenderOptions, render_svg_with_label_colors};
use wasm_bindgen::prelude::*;

/// Font size, in SVG units, that the renderer gives atom labels.
const LABEL_UNITS: f64 = 12.0;
// ACS Document 1996: fixed bond length, line width and label size in points.
const ACS_BOND_PT: f64 = 14.4;
const ACS_LINE_PT: f64 = 0.6;
const ACS_LABEL_PT: f64 = 10.0;

fn median_bond_length(dto: &MoleculeDto) -> Option<f64> {
    let at = |id: u32| dto.atoms.iter().find(|a| a.id == id);
    let mut lengths: Vec<f64> = dto
        .bonds
        .iter()
        .filter_map(|b| Some((at(b.from)?, at(b.to)?)))
        .map(|(a, b)| (a.x - b.x).hypot(a.y - b.y))
        .filter(|length| *length > 0.0)
        .collect();
    lengths.sort_by(f64::total_cmp);
    lengths.get(lengths.len() / 2).copied()
}

/// Aromatic rings are drawn with alternating double bonds, and element colours
/// go on the letters only.
fn render(dto: &MoleculeDto, scale: f64, padding: f64, black: bool) -> Result<String, JsValue> {
    let molecule = dto_to_chem(dto)?;
    let layout = Layout {
        coords: dto_to_coords(dto)
            .into_iter()
            .map(|(x, y)| Point {
                x: x * scale,
                y: y * scale,
            })
            .collect(),
    };
    let options = RenderOptions {
        kekulize: true,
        padding,
        ..RenderOptions::default()
    };
    let mut labels = LabelColors::new();
    if black {
        for (idx, _) in molecule.atoms() {
            labels = labels.with_atom(idx, "#000000");
        }
    }
    Ok(render_svg_with_label_colors(
        &molecule, &layout, &options, &labels,
    ))
}

/// The value of `name="…"` in an SVG tag.
fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let start = tag.find(&format!(" {name}=\""))? + name.len() + 3;
    tag[start..].split('"').next()
}

fn with_attribute(tag: &str, name: &str, value: &str) -> String {
    match attribute(tag, name) {
        Some(old) => tag.replacen(
            &format!(" {name}=\"{old}\""),
            &format!(" {name}=\"{value}\""),
            1,
        ),
        None => tag.to_string(),
    }
}

/// Apply the ACS line width, font and physical size. The white boxes behind
/// labels are sized for longer bonds, so they are fitted to the text.
fn acs_finish(svg: &str, units_per_bond: f64) -> String {
    let line = ACS_LINE_PT / ACS_BOND_PT * units_per_bond;
    // CSS pixels per SVG unit that make a label 10 pt (1 pt = 4/3 px).
    let pixels = ACS_LABEL_PT * 4.0 / 3.0 / LABEL_UNITS;
    let lines: Vec<&str> = svg.split('\n').collect();
    let mut out = Vec::with_capacity(lines.len());
    for (i, tag) in lines.iter().enumerate() {
        let trimmed = tag.trim_start();
        if trimmed.starts_with("<svg") {
            let mut tag = tag.to_string();
            for name in ["width", "height"] {
                if let Some(value) = attribute(&tag, name).and_then(|v| v.parse::<f64>().ok()) {
                    tag = with_attribute(&tag, name, &format!("{:.2}", value * pixels));
                }
            }
            out.push(tag);
            continue;
        }
        let label = lines.get(i + 1).filter(|next| {
            trimmed.starts_with("<rect") && next.trim_start().starts_with("<text")
        });
        if let Some(text) = label {
            let chars = text
                .split('>')
                .nth(1)
                .and_then(|t| t.split('<').next())
                .map_or(1, |t| t.chars().count());
            let (width, height) = ((8.0 * chars as f64).max(9.0), 10.0);
            let centre =
                |name: &str| attribute(text, name).and_then(|v| v.parse::<f64>().ok());
            if let (Some(x), Some(y)) = (centre("x"), centre("y")) {
                let mut tag = with_attribute(tag, "x", &format!("{:.2}", x - width / 2.0));
                tag = with_attribute(&tag, "y", &format!("{:.2}", y - height / 2.0));
                tag = with_attribute(&tag, "width", &format!("{width:.2}"));
                out.push(with_attribute(&tag, "height", &format!("{height:.2}")));
                continue;
            }
        }
        out.push(
            tag.replace("stroke-width=\"1.5\"", &format!("stroke-width=\"{line:.2}\""))
                .replace(
                    "font-family=\"sans-serif\"",
                    "font-family=\"Arial, Helvetica, sans-serif\"",
                ),
        );
    }
    out.join("\n")
}

#[wasm_bindgen]
pub fn to_svg(mol_json: &JsValue) -> Result<String, JsValue> {
    let dto: MoleculeDto = serde_wasm_bindgen::from_value(mol_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;
    render(&dto, 1.0, 20.0, false)
}

/// The depiction with the ACS Document 1996 drawing settings, in black.
#[wasm_bindgen]
pub fn to_svg_acs(mol_json: &JsValue) -> Result<String, JsValue> {
    let dto: MoleculeDto = serde_wasm_bindgen::from_value(mol_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;
    let units = LABEL_UNITS * ACS_BOND_PT / ACS_LABEL_PT;
    let scale = median_bond_length(&dto).map_or(1.0, |length| units / length);
    Ok(acs_finish(&render(&dto, scale, 10.0, true)?, units))
}
