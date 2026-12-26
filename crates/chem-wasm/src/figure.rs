//! Depiction SVG for figures: the default look and the ACS journal settings.

use super::appearance::{Looks, is_color, looks_of, with_bond_looks};
use super::{MoleculeDto, dto_to_chem};
use chematic::depict::{LabelColors, Layout, Point, RenderOptions, render_svg_with_label_colors};
use serde::Deserialize;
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

/// Royal Society of Chemistry: 0.43 cm (12.2 pt) bonds, 0.5 pt lines and
/// 7 pt labels.
const RSC: JournalStyle = JournalStyle {
    bond: 12.2,
    line: 0.5,
    label: 7.0,
};

pub(crate) fn median_bond_length(dto: &MoleculeDto) -> Option<f64> {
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

/// A structural repeating unit, read beside the molecule: only figures need it.
#[derive(Default, Deserialize)]
struct UnitDto {
    atoms: Vec<u32>,
    label: String,
}

#[derive(Deserialize)]
struct UnitsDto {
    #[serde(default)]
    sru: Vec<UnitDto>,
}

fn units_of(mol_json: &JsValue) -> Vec<UnitDto> {
    serde_wasm_bindgen::from_value::<UnitsDto>(mol_json.clone()).map_or_else(|_| Vec::new(), |d| d.sru)
}

/// A small caption beside the structure (atom number, R/S, E/Z), placed by the
/// caller in the molecule's coordinates.
#[derive(Deserialize)]
struct NoteDto {
    x: f64,
    y: f64,
    text: String,
}

#[derive(Deserialize)]
struct NotesDto {
    #[serde(default)]
    notes: Vec<NoteDto>,
}

fn notes_of(mol_json: &JsValue) -> Vec<NoteDto> {
    serde_wasm_bindgen::from_value::<NotesDto>(mol_json.clone())
        .map_or_else(|_| Vec::new(), |d| d.notes)
}

/// Writes the notes over a depiction, widening the page to hold them.
fn with_notes(svg: String, notes: &[NoteDto], scale: f64) -> String {
    if notes.is_empty() {
        return svg;
    }
    let size = LABEL_UNITS * 0.75;
    let mut drawn = String::new();
    let mut points = Vec::new();
    for note in notes {
        let (x, y) = (note.x * scale, note.y * scale);
        let text = escape_text(&note.text);
        drawn.push_str(&format!(
            "<text x=\"{x:.2}\" y=\"{y:.2}\" font-family=\"sans-serif\" font-size=\"{size}\" fill=\"#000000\" text-anchor=\"middle\" dominant-baseline=\"central\">{text}</text>\n"
        ));
        let half = size * 0.3 * note.text.chars().count() as f64;
        points.extend([(x - half, y - size / 2.0), (x + half, y + size / 2.0)]);
    }
    draw_over(svg, &drawn, &points)
}

/// Where the atoms go on the page. SVG and the canvas both count y downwards, so
/// the drawing is used as it is: a figure with y flipped is a mirror image, and
/// with its wedges kept that reads as the other enantiomer.
fn page_coords(dto: &MoleculeDto) -> Vec<(f64, f64)> {
    dto.atoms.iter().map(|atom| (atom.x, atom.y)).collect()
}

/// The page's text, arrows and brackets, as plain shapes in the molecule's
/// coordinates (`lib/pageObjects.ts` makes them for the canvas too).
#[derive(Deserialize, Default)]
struct PageDto {
    #[serde(default)]
    lines: Vec<[f64; 4]>,
    #[serde(default)]
    polygons: Vec<Vec<[f64; 2]>>,
    #[serde(default)]
    texts: Vec<TextDto>,
    #[serde(default)]
    paths: Vec<PathDto>,
}

#[derive(Deserialize, Default)]
struct PathDto {
    points: Vec<[f64; 2]>,
    #[serde(default)]
    closed: bool,
    #[serde(default)]
    color: Option<String>,
    #[serde(default)]
    fill: Option<f64>,
    #[serde(default)]
    dashed: bool,
    #[serde(default)]
    bold: bool,
}

#[derive(Deserialize)]
struct TextDto {
    x: f64,
    y: f64,
    text: String,
    #[serde(default)]
    spans: Vec<SpanDto>,
}

#[derive(Deserialize)]
struct SpanDto {
    text: String,
    /// CDXML's bits: 1 bold, 2 italic, 4 underline, 32 subscript, 64 superscript.
    #[serde(default)]
    face: u8,
    #[serde(default)]
    size: Option<f64>,
    #[serde(default)]
    color: Option<String>,
}

/// The parts of a formatted line as `<tspan>`s, and the line's width.
fn spans_of(spans: &[SpanDto], scale: f64) -> (String, f64) {
    let mut drawn = String::new();
    let mut wide = 0.0;
    // How far the line has been moved down for a subscript or up for a superscript.
    let mut lowered = 0.0;
    for span in spans {
        let script = match span.face & 96 {
            32 => Some(0.3),
            64 => Some(-0.45),
            _ => None,
        };
        let full = span.size.map_or(LABEL_UNITS, |size| size * scale);
        let size = if script.is_some() { full * 0.7 } else { full };
        let shift = script.map_or(0.0, |s| s * full);
        let mut style = format!(" font-size=\"{size:.2}\" dy=\"{:.2}\"", shift - lowered);
        lowered = shift;
        if span.face & 1 != 0 {
            style.push_str(" font-weight=\"bold\"");
        }
        if span.face & 2 != 0 {
            style.push_str(" font-style=\"italic\"");
        }
        if span.face & 4 != 0 {
            style.push_str(" text-decoration=\"underline\"");
        }
        if let Some(color) = span.color.as_deref().filter(|c| is_color(c)) {
            style.push_str(&format!(" fill=\"{color}\""));
        }
        drawn.push_str(&format!("<tspan{style}>{}</tspan>", escape_text(&span.text)));
        wide += text_width(&span.text) * size;
    }
    (drawn, wide)
}

fn text_width(text: &str) -> f64 {
    text.chars()
        .map(|c| if c > '\u{2e7f}' { 1.0 } else { 0.6 })
        .sum()
}

#[derive(Deserialize)]
struct PagedDto {
    #[serde(default)]
    page: PageDto,
}

fn page_of(mol_json: &JsValue) -> PageDto {
    serde_wasm_bindgen::from_value::<PagedDto>(mol_json.clone())
        .map_or_else(|_| PageDto::default(), |d| d.page)
}

/// Draws the page's shapes over a depiction, widening it to hold them. Texts
/// are the size of the atom labels and start at their point.
fn with_page(svg: String, page: &PageDto, scale: f64) -> String {
    let mut drawn = String::new();
    let mut points = Vec::new();
    for line in &page.lines {
        let [x1, y1, x2, y2] = line.map(|v| v * scale);
        drawn.push_str(&format!(
            "<line x1=\"{x1:.2}\" y1=\"{y1:.2}\" x2=\"{x2:.2}\" y2=\"{y2:.2}\" stroke=\"#000000\" stroke-width=\"1.5\"/>\n"
        ));
        points.extend([(x1, y1), (x2, y2)]);
    }
    for polygon in &page.polygons {
        let corners: Vec<(f64, f64)> = polygon.iter().map(|p| (p[0] * scale, p[1] * scale)).collect();
        let path: Vec<String> = corners.iter().map(|(x, y)| format!("{x:.2},{y:.2}")).collect();
        drawn.push_str(&format!("<polygon points=\"{}\" fill=\"#000000\"/>\n", path.join(" ")));
        points.extend(corners);
    }
    for path in &page.paths {
        let corners: Vec<(f64, f64)> = path.points.iter().map(|p| (p[0] * scale, p[1] * scale)).collect();
        let at: Vec<String> = corners.iter().map(|(x, y)| format!("{x:.2},{y:.2}")).collect();
        let color = path.color.as_deref().filter(|c| is_color(c)).unwrap_or("#000000");
        let mut style = format!(
            " stroke=\"{color}\" stroke-width=\"{}\"",
            if path.bold { "6" } else { "1.5" }
        );
        if path.dashed {
            style.push_str(" stroke-dasharray=\"6 4\"");
        }
        match path.fill.filter(|f| *f > 0.0) {
            Some(fill) => style.push_str(&format!(" fill=\"{color}\" fill-opacity=\"{fill}\"")),
            None => style.push_str(" fill=\"none\""),
        }
        let tag = if path.closed { "polygon" } else { "polyline" };
        drawn.push_str(&format!("<{tag} points=\"{}\"{style}/>\n", at.join(" ")));
        points.extend(corners);
    }
    for note in &page.texts {
        let (x, y) = (note.x * scale, note.y * scale);
        if !note.spans.is_empty() {
            let (spans, wide) = spans_of(&note.spans, scale);
            drawn.push_str(&format!(
                "<text x=\"{x:.2}\" y=\"{y:.2}\" font-family=\"sans-serif\" font-size=\"{LABEL_UNITS}\" fill=\"#000000\" xml:space=\"preserve\">{spans}</text>\n"
            ));
            let tall = note.spans.iter().filter_map(|s| s.size).fold(LABEL_UNITS, f64::max) * scale.max(1.0);
            points.extend([(x, y - tall), (x + wide, y + tall * 0.3)]);
            continue;
        }
        let text = escape_text(&note.text);
        drawn.push_str(&format!(
            "<text x=\"{x:.2}\" y=\"{y:.2}\" font-family=\"sans-serif\" font-size=\"{LABEL_UNITS}\" fill=\"#000000\" xml:space=\"preserve\">{text}</text>\n"
        ));
        let wide = text_width(&note.text);
        points.extend([(x, y - LABEL_UNITS), (x + wide * LABEL_UNITS, y + LABEL_UNITS * 0.3)]);
    }
    if points.is_empty() {
        return svg;
    }
    draw_over(svg, &drawn, &points)
}

type Line = [(f64, f64); 4];

/// The unit's brackets (tick, end, end, tick) and label position, in the
/// molecule's coordinates. The same geometry as `lib/sru.ts`.
fn unit_brackets(dto: &MoleculeDto, unit: &UnitDto) -> Option<(Vec<Line>, (f64, f64))> {
    let coords = page_coords(dto);
    let at = |id: u32| dto.atoms.iter().position(|a| a.id == id).map(|i| coords[i]);
    let members: Vec<u32> = unit.atoms.iter().copied().filter(|id| at(*id).is_some()).collect();
    if members.is_empty() {
        return None;
    }
    let length = median_bond_length(dto).unwrap_or(40.0);
    let (half, tick) = (length * 0.45, length * 0.15);
    let crossing: Vec<_> = dto
        .bonds
        .iter()
        .filter(|b| members.contains(&b.from) != members.contains(&b.to))
        .filter_map(|b| {
            let (inside, outside) = if members.contains(&b.from) { (b.from, b.to) } else { (b.to, b.from) };
            Some((at(inside)?, at(outside)?))
        })
        .collect();
    let lines: Vec<Line> = if crossing.len() == 2 {
        crossing
            .iter()
            .map(|&(i, o)| {
                let size = (i.0 - o.0).hypot(i.1 - o.1).max(f64::EPSILON);
                let inward = ((i.0 - o.0) / size, (i.1 - o.1) / size);
                let middle = ((i.0 + o.0) / 2.0, (i.1 + o.1) / 2.0);
                let a = (middle.0 - inward.1 * half, middle.1 + inward.0 * half);
                let b = (middle.0 + inward.1 * half, middle.1 - inward.0 * half);
                let turn = |p: (f64, f64)| (p.0 + inward.0 * tick, p.1 + inward.1 * tick);
                [turn(a), a, b, turn(b)]
            })
            .collect()
    } else {
        let points: Vec<(f64, f64)> = members.iter().filter_map(|id| at(*id)).collect();
        let bound = |pick: fn(f64, f64) -> f64, of: fn(&(f64, f64)) -> f64| {
            points.iter().map(of).reduce(pick).unwrap_or(0.0)
        };
        let (left, right) = (bound(f64::min, |p| p.0), bound(f64::max, |p| p.0));
        let (low, high) = (bound(f64::min, |p| p.1), bound(f64::max, |p| p.1));
        let (middle, tall) = ((low + high) / 2.0, (high - low) / 2.0 + half);
        [(left - half, 1.0), (right + half, -1.0)]
            .iter()
            .map(|&(x, inward): &(f64, f64)| {
                [
                    (x + inward * tick, middle - tall),
                    (x, middle - tall),
                    (x, middle + tall),
                    (x + inward * tick, middle + tall),
                ]
            })
            .collect()
    };
    let right = *lines
        .iter()
        .max_by(|a, b| (a[1].0 + a[2].0).total_cmp(&(b[1].0 + b[2].0)))?;
    let lower = if right[1].1 > right[2].1 { right[1] } else { right[2] };
    Some((lines, (lower.0 + tick, lower.1)))
}

/// Draws the repeating units over a depiction whose coordinates are the
/// molecule's times `scale`, widening the page to hold them.
fn with_units(svg: String, dto: &MoleculeDto, units: &[UnitDto], scale: f64) -> String {
    let mut drawn = String::new();
    let mut points = Vec::new();
    for unit in units {
        let Some((lines, label)) = unit_brackets(dto, unit) else {
            continue;
        };
        for line in lines {
            let path: Vec<String> = line
                .iter()
                .map(|p| format!("{:.2},{:.2}", p.0 * scale, p.1 * scale))
                .collect();
            drawn.push_str(&format!(
                "<polyline points=\"{}\" fill=\"none\" stroke=\"#000000\" stroke-width=\"1.5\"/>\n",
                path.join(" ")
            ));
            points.extend(line.iter().map(|p| (p.0 * scale, p.1 * scale)));
        }
        let (x, y) = (label.0 * scale, label.1 * scale);
        let text = escape_text(&unit.label);
        drawn.push_str(&format!(
            "<text x=\"{x:.2}\" y=\"{y:.2}\" font-family=\"sans-serif\" font-size=\"{LABEL_UNITS}\" font-style=\"italic\" dominant-baseline=\"central\">{text}</text>\n"
        ));
        let wide = LABEL_UNITS * 0.6 * unit.label.chars().count() as f64;
        points.extend([(x + wide, y - LABEL_UNITS), (x + wide, y + LABEL_UNITS)]);
    }
    if points.is_empty() {
        return svg;
    }
    draw_over(svg, &drawn, &points)
}

/// Adds the elements in `drawn` on top of the depiction, widening the page to
/// hold `points`.
fn draw_over(svg: String, drawn: &str, points: &[(f64, f64)]) -> String {
    let mut lines: Vec<String> = svg.lines().map(str::to_string).collect();
    include_in_view(&mut lines, points);
    let svg = lines.join("\n");
    match svg.rfind("</svg>") {
        Some(end) => format!("{}{drawn}{}", &svg[..end], &svg[end..]),
        None => svg,
    }
}

fn escape_text(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

/// Grows the view box, and the page background with it, to hold `points`.
fn include_in_view(lines: &mut [String], points: &[(f64, f64)]) {
    let Some(root) = lines.iter().position(|line| line.trim_start().starts_with("<svg")) else {
        return;
    };
    let parts: Vec<f64> = attribute(&lines[root], "viewBox")
        .unwrap_or("")
        .split_whitespace()
        .filter_map(|v| v.parse().ok())
        .collect();
    let [x, y, width, height] = parts[..] else {
        return;
    };
    let (mut left, mut top, mut right, mut bottom) = (x, y, x + width, y + height);
    for &(px, py) in points {
        left = left.min(px - 4.0);
        top = top.min(py - 4.0);
        right = right.max(px + 4.0);
        bottom = bottom.max(py + 4.0);
    }
    let (wide, tall) = (right - left, bottom - top);
    let view = format!("{left:.2} {top:.2} {wide:.2} {tall:.2}");
    let mut tag = with_attribute(&lines[root], "viewBox", &view);
    for (name, old, new) in [("width", width, wide), ("height", height, tall)] {
        if let Some(shown) = attribute(&tag, name).and_then(|v| v.parse::<f64>().ok()) {
            tag = with_attribute(&tag, name, &format!("{:.2}", shown * new / old));
        }
    }
    lines[root] = tag;
    if let Some(background) = lines.get_mut(root + 1)
        && background.trim_start().starts_with("<rect")
    {
        let mut moved = background.clone();
        for (name, value) in [("x", left), ("y", top), ("width", wide), ("height", tall)] {
            moved = with_attribute(&moved, name, &format!("{value:.2}"));
        }
        *background = moved;
    }
}

/// Aromatic rings are drawn with alternating double bonds, and element colours
/// go on the letters only.
/// What a figure draws beside the molecule itself, read next to it.
#[derive(Default)]
struct Extras {
    units: Vec<UnitDto>,
    notes: Vec<NoteDto>,
    page: PageDto,
    looks: Looks,
}

fn extras_of(mol_json: &JsValue) -> Extras {
    Extras {
        units: units_of(mol_json),
        notes: notes_of(mol_json),
        page: page_of(mol_json),
        looks: looks_of(mol_json),
    }
}

fn render(
    dto: &MoleculeDto,
    extras: &Extras,
    scale: f64,
    padding: f64,
    black: bool,
) -> Result<String, JsValue> {
    let Extras { units, notes, page, looks } = extras;
    let molecule = dto_to_chem(dto)?;
    let layout = Layout {
        coords: page_coords(dto)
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
    // A chosen colour shows also where the style is otherwise black.
    for (look, atom) in looks
        .atoms
        .iter()
        .filter_map(|look| Some((look, dto.atoms.iter().position(|a| a.id == look.id)?)))
    {
        if let (Some(color), Some((idx, _))) = (&look.color, molecule.atoms().nth(atom)) {
            labels = labels.with_atom(idx, color);
        }
    }
    let svg = render_svg_with_label_colors(&molecule, &layout, &options, &labels);
    let svg = hydrogens_outward(&svg, &left_end_atoms(dto, scale));
    let svg = with_bond_looks(dashed_hydrogen_bonds(svg, dto, scale), dto, looks, scale);
    let svg = with_wildcard_labels(svg, dto, scale);
    Ok(with_page(with_notes(with_units(svg, dto, units, scale), notes, scale), page, scale))
}

/// The renderer draws a hydrogen bond as a solid line; dash it, so that it does
/// not read as a covalent bond.
fn dashed_hydrogen_bonds(svg: String, dto: &MoleculeDto, scale: f64) -> String {
    let coords = page_coords(dto);
    let at = |id: u32| dto.atoms.iter().position(|a| a.id == id).map(|i| coords[i]);
    let starts: Vec<String> = dto
        .bonds
        .iter()
        .filter(|b| b.order == 0)
        .filter_map(|b| Some((at(b.from)?, at(b.to)?)))
        .map(|(a, b)| {
            let [x1, y1, x2, y2] = [a.0, a.1, b.0, b.1].map(|v| v * scale);
            format!("<line x1=\"{x1:.2}\" y1=\"{y1:.2}\" x2=\"{x2:.2}\" y2=\"{y2:.2}\"")
        })
        .collect();
    if starts.is_empty() {
        return svg;
    }
    let lines: Vec<String> = svg
        .split('\n')
        .map(|line| match starts.iter().find(|start| line.trim_start().starts_with(*start)) {
            Some(start) => line.replacen(start, &format!("{start} stroke-dasharray=\"3 3\""), 1),
            None => line.to_string(),
        })
        .collect();
    lines.join("\n")
}

/// Writes R-group, query and element-list labels, which the renderer leaves
/// out: without them the atom looks like a carbon.
fn with_wildcard_labels(svg: String, dto: &MoleculeDto, scale: f64) -> String {
    let mut drawn = String::new();
    let mut points = Vec::new();
    for (atom, (x, y)) in dto.atoms.iter().zip(page_coords(dto)).filter(|(a, _)| a.wildcard) {
        let (x, y) = (x * scale, y * scale);
        let mut label = atom.wildcard_label.clone().unwrap_or_else(|| "*".to_string());
        match atom.charge {
            0 => {}
            1 => label.push('⁺'),
            -1 => label.push('⁻'),
            charge => label.push_str(&format!("({charge:+})")),
        }
        let width = 8.0 * label.chars().count() as f64;
        let wide = width.max(16.0);
        let text = escape_text(&label);
        drawn.push_str(&format!(
            "  <rect x=\"{:.2}\" y=\"{:.2}\" width=\"{wide:.2}\" height=\"14.00\" fill=\"white\"/>\n  <text x=\"{x:.2}\" y=\"{y:.2}\" font-family=\"sans-serif\" font-size=\"{LABEL_UNITS}\" text-anchor=\"middle\" dominant-baseline=\"central\" fill=\"#000000\">{text}</text>\n",
            x - wide / 2.0,
            y - 7.0,
        ));
        points.extend([(x - wide / 2.0, y - 7.0), (x + wide / 2.0, y + 7.0)]);
    }
    if points.is_empty() {
        return svg;
    }
    draw_over(svg, &drawn, &points)
}

/// Positions of chain ends whose only bond leaves to the right: their
/// hydrogens are written first (HO, H₂N), as a chemist writes them.
fn left_end_atoms(dto: &MoleculeDto, scale: f64) -> Vec<(f64, f64)> {
    let coords = page_coords(dto);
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
        if i > 0 && lines[i - 1].trim_start().starts_with("<rect")
            && let Some(width) = attribute(&lines[i - 1], "width").and_then(|v| v.parse::<f64>().ok())
            {
                lines[i - 1] = with_attribute(&lines[i - 1], "x", &format!("{:.2}", end - width));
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
pub(crate) fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let start = tag.find(&format!(" {name}=\""))? + name.len() + 3;
    tag[start..].split('"').next()
}

pub(crate) fn with_attribute(tag: &str, name: &str, value: &str) -> String {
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
            tag.replace("stroke-width=\"6\"", &format!("stroke-width=\"{:.2}\"", line * 4.0))
                .replace("stroke-width=\"1.5\"", &format!("stroke-width=\"{line:.2}\""))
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
    render(&dto, &extras_of(mol_json), 1.0, 20.0, false)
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

/// The depiction with the Royal Society of Chemistry's drawing settings, in black.
#[wasm_bindgen]
pub fn to_svg_rsc(mol_json: &JsValue) -> Result<String, JsValue> {
    journal_svg(mol_json, &RSC)
}

fn journal_svg(mol_json: &JsValue, style: &JournalStyle) -> Result<String, JsValue> {
    let dto: MoleculeDto = serde_wasm_bindgen::from_value(mol_json.clone())
        .map_err(|e| JsValue::from_str(&format!("JSON decode failed: {e}")))?;
    let units = LABEL_UNITS * style.bond / style.label;
    let scale = median_bond_length(&dto).map_or(1.0, |length| units / length);
    let svg = render(&dto, &extras_of(mol_json), scale, 10.0, true)?;
    Ok(journal_finish(&svg, style, units))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_notes_and_widens_the_page_for_them() {
        let svg = "<svg viewBox=\"0 0 10 10\" width=\"10\" height=\"10\">\n</svg>";
        let note = NoteDto {
            x: 30.0,
            y: 5.0,
            text: "(R)".to_string(),
        };
        let out = with_notes(svg.to_string(), &[note], 1.0);
        assert!(out.contains(">(R)</text>"), "{out}");
        assert!(!out.contains("viewBox=\"0 0 10 10\""), "{out}");
    }

    #[test]
    fn draws_page_shapes_and_widens_the_figure_for_them() {
        let svg = "<svg viewBox=\"0 0 10 10\" width=\"10\" height=\"10\">\n</svg>";
        let page = PageDto {
            lines: vec![[0.0, 0.0, 40.0, 0.0]],
            polygons: vec![vec![[40.0, 0.0], [32.0, -3.0], [32.0, 3.0]]],
            texts: vec![TextDto {
                x: 0.0,
                y: 30.0,
                text: "a<b".to_string(),
                spans: Vec::new(),
            }],
            paths: Vec::new(),
        };
        let out = with_page(svg.to_string(), &page, 1.0);
        for part in ["<line", "<polygon", ">a&lt;b</text>"] {
            assert!(out.contains(part), "{out}");
        }
        assert!(!out.contains("viewBox=\"0 0 10 10\""), "{out}");
    }

    #[test]
    fn keeps_the_drawing_the_right_way_up() {
        let dto: MoleculeDto = serde_json::from_str(
            r#"{"atoms":[{"id":1,"element":"C","x":0,"y":0,"charge":0,"atom_map":0},
                         {"id":2,"element":"O","x":0,"y":40,"charge":0,"atom_map":0}],
                "bonds":[{"id":1,"from":1,"to":2,"order":1,"stereo":0}]}"#,
        )
        .expect("molecule");
        assert_eq!(page_coords(&dto), vec![(0.0, 0.0), (0.0, 40.0)]);
    }

    #[test]
    fn labels_wildcards_and_dashes_hydrogen_bonds() {
        let dto: MoleculeDto = serde_json::from_str(
            r#"{"atoms":[{"id":1,"element":"O","x":0,"y":0,"charge":0,"atom_map":0},
                         {"id":2,"element":"C","x":40,"y":0,"charge":0,"atom_map":0,"wildcard":true,"wildcard_label":"R1"},
                         {"id":3,"element":"O","x":0,"y":40,"charge":0,"atom_map":0}],
                "bonds":[{"id":1,"from":1,"to":2,"order":1,"stereo":0},
                         {"id":2,"from":1,"to":3,"order":0,"stereo":0}]}"#,
        )
        .expect("molecule");
        let svg = render(&dto, &Extras::default(), 1.0, 20.0, true).expect("figure");
        assert!(svg.contains(">R1</text>"), "{svg}");
        assert_eq!(svg.matches("stroke-dasharray").count(), 1, "{svg}");
    }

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
