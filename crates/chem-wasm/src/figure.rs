//! Depiction SVG for figures: the default look and the ACS journal settings.

use super::{MoleculeDto, dto_to_chem, dto_to_coords};
use chematic::depict::{LabelColors, Layout, Point, RenderOptions, render_svg_with_label_colors};
use wasm_bindgen::prelude::*;

/// Font size, in SVG units, that the renderer gives atom labels.
const LABEL_UNITS: f64 = 12.0;
/// Bond length, line width and label size of a journal, in points.
struct JournalStyle {
    bond: f64,
    line: f64,
    label: f64,
}

/// ACS Document 1996.
const ACS: JournalStyle = JournalStyle {
    bond: 14.4,
    line: 0.6,
    label: 10.0,
};
/// Nature Research chemical structures guide: 0.381 cm bonds, 0.021 cm lines
/// and 6 pt labels.
const NATURE: JournalStyle = JournalStyle {
    bond: 10.8,
    line: 0.6,
    label: 6.0,
};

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
    let svg = render_svg_with_label_colors(&molecule, &layout, &options, &labels);
    Ok(hydrogens_outward(&svg, &left_end_atoms(dto, scale)))
}

/// Positions of chain ends whose only bond leaves to the right: their
/// hydrogens are written first (HO, H₂N), as a chemist writes them.
fn left_end_atoms(dto: &MoleculeDto, scale: f64) -> Vec<(f64, f64)> {
    let coords = dto_to_coords(dto);
    let index = |id: u32| dto.atoms.iter().position(|a| a.id == id);
    let mut neighbours = vec![Vec::new(); dto.atoms.len()];
    for bond in &dto.bonds {
        if let (Some(from), Some(to)) = (index(bond.from), index(bond.to)) {
            neighbours[from].push(to);
            neighbours[to].push(from);
        }
    }
    let Some(length) = median_bond_length(dto) else {
        return Vec::new();
    };
    neighbours
        .iter()
        .enumerate()
        .filter(|(atom, others)| {
            others.len() == 1 && coords[others[0]].0 - coords[*atom].0 > 0.3 * length
        })
        .map(|(atom, _)| (coords[atom].0 * scale, coords[atom].1 * scale))
        .collect()
}

/// "OH" as "HO", "NH₂⁺" as "H₂N⁺"; other labels are left alone.
fn hydrogen_first(label: &str) -> Option<(String, usize)> {
    let h = label.find('H').filter(|&at| at > 0)?;
    let after = label[h + 1..]
        .find(|c: char| !('₀'..='₉').contains(&c))
        .map_or(label.len(), |at| h + 1 + at);
    let (element, hydrogens, charge) = (&label[..h], &label[h..after], &label[after..]);
    // The element and charge stay at the atom's end of the text.
    let anchored = element.chars().filter(char::is_ascii_alphabetic).count() + charge.chars().count();
    Some((format!("{hydrogens}{element}{charge}"), anchored))
}

/// Rewrite the labels at `atoms` so that they grow to the left, keeping the
/// element where the bond ends. The white box before a label moves with it.
fn hydrogens_outward(svg: &str, atoms: &[(f64, f64)]) -> String {
    let mut lines: Vec<String> = svg.split('\n').map(str::to_string).collect();
    let mut leftmost = f64::MAX;
    for i in 0..lines.len() {
        let line = lines[i].clone();
        if !line.trim_start().starts_with("<text") {
            continue;
        }
        let number = |name: &str| attribute(&line, name).and_then(|v| v.parse::<f64>().ok());
        let (Some(x), Some(y)) = (number("x"), number("y")) else {
            continue;
        };
        if !atoms.iter().any(|&(ax, ay)| (ax - x).abs() < 0.02 && (ay - y).abs() < 0.02) {
            continue;
        }
        let Some(label) = line.split('>').nth(1).and_then(|t| t.split('<').next()) else {
            continue;
        };
        let Some((text, anchored)) = hydrogen_first(label) else {
            continue;
        };
        // Half a 12 px capital for the first anchored character, whole for the rest.
        let end = x + 4.5 + 8.0 * anchored.saturating_sub(1) as f64;
        let moved = with_attribute(&line, "x", &format!("{end:.2}"));
        let moved = with_attribute(&moved, "text-anchor", "end");
        lines[i] = moved.replacen(&format!(">{label}<"), &format!(">{text}<"), 1);
        leftmost = leftmost.min(end - 9.0 * label.chars().count() as f64);
        if i > 0 && lines[i - 1].trim_start().starts_with("<rect") {
            if let Some(width) = attribute(&lines[i - 1], "width").and_then(|v| v.parse::<f64>().ok())
            {
                lines[i - 1] = with_attribute(&lines[i - 1], "x", &format!("{:.2}", end - width));
            }
        }
    }
    widen_to(&mut lines, leftmost - 2.0);
    lines.join("\n")
}

/// Extend the page to the left so that a label moved there is not cut off.
fn widen_to(lines: &mut [String], left: f64) {
    let Some(root) = lines.iter().position(|line| line.trim_start().starts_with("<svg")) else {
        return;
    };
    let Some(view) = attribute(&lines[root], "viewBox") else {
        return;
    };
    let parts: Vec<f64> = view.split_whitespace().filter_map(|v| v.parse().ok()).collect();
    let [x, y, width, height] = parts[..] else {
        return;
    };
    if left >= x {
        return;
    }
    let wider = width + x - left;
    let view = format!("{left:.2} {y:.2} {wider:.2} {height:.2}");
    let mut tag = with_attribute(&lines[root], "viewBox", &view);
    if let Some(shown) = attribute(&tag, "width").and_then(|v| v.parse::<f64>().ok()) {
        tag = with_attribute(&tag, "width", &format!("{:.2}", shown * wider / width));
    }
    lines[root] = tag;
    // The first box after the root is the page background.
    if let Some(background) = lines.get_mut(root + 1)
        && background.trim_start().starts_with("<rect")
    {
        let moved = with_attribute(background, "x", &format!("{left:.2}"));
        *background = with_attribute(&moved, "width", &format!("{wider:.2}"));
    }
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

/// Apply a journal's line width, font and physical size. The white boxes behind
/// labels are sized for longer bonds, so they are fitted to the text.
fn journal_finish(svg: &str, style: &JournalStyle, units_per_bond: f64) -> String {
    let line = style.line / style.bond * units_per_bond;
    // CSS pixels per SVG unit that give the label its size (1 pt = 4/3 px).
    let pixels = style.label * 4.0 / 3.0 / LABEL_UNITS;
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
            let shift = if attribute(text, "text-anchor") == Some("end") {
                width / 2.0
            } else {
                0.0
            };
            if let (Some(x), Some(y)) = (centre("x").map(|x| x - shift), centre("y")) {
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
    journal_svg(mol_json, &ACS)
}

/// The depiction with Nature's drawing settings, in black.
#[wasm_bindgen]
pub fn to_svg_nature(mol_json: &JsValue) -> Result<String, JsValue> {
    journal_svg(mol_json, &NATURE)
}

fn journal_svg(mol_json: &JsValue, style: &JournalStyle) -> Result<String, JsValue> {
    let dto: MoleculeDto = serde_wasm_bindgen::from_value(mol_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;
    let units = LABEL_UNITS * style.bond / style.label;
    let scale = median_bond_length(&dto).map_or(1.0, |length| units / length);
    Ok(journal_finish(&render(&dto, scale, 10.0, true)?, style, units))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_hydrogens_first_at_the_left_end() {
        assert_eq!(hydrogen_first("OH"), Some(("HO".to_string(), 1)));
        assert_eq!(hydrogen_first("NH₂"), Some(("H₂N".to_string(), 1)));
        assert_eq!(hydrogen_first("NH₃⁺"), Some(("H₃N⁺".to_string(), 2)));
        assert_eq!(hydrogen_first("H₂O"), None);
        assert_eq!(hydrogen_first("Cl"), None);
        let svg = "<rect x=\"-8.00\" y=\"0\" width=\"16.00\"/>\n<text x=\"0.00\" y=\"0.00\" text-anchor=\"middle\">OH</text>";
        let out = hydrogens_outward(svg, &[(0.0, 0.0)]);
        assert!(out.contains(">HO<") && out.contains("text-anchor=\"end\""), "{out}");
        assert!(out.contains("x=\"-11.50\""), "{out}");
    }
}
