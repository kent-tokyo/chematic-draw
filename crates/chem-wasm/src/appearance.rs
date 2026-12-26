//! Highlight colours and bond line styles in figures. The renderer knows
//! neither, so its bond lines are found by where they are and rewritten.

use serde::Deserialize;
use wasm_bindgen::prelude::*;

use super::figure::{attribute, with_attribute};
use super::{MoleculeDto, figure::median_bond_length};

#[derive(Deserialize)]
pub(crate) struct AtomLook {
    pub id: u32,
    #[serde(default)]
    pub color: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct BondLook {
    from: u32,
    to: u32,
    #[serde(default)]
    color: Option<String>,
    #[serde(default)]
    style: Option<String>,
}

#[derive(Default, Deserialize)]
pub(crate) struct Looks {
    #[serde(default)]
    pub atoms: Vec<AtomLook>,
    #[serde(default)]
    bonds: Vec<BondLook>,
}

/// `#rrggbb` only: the value is written into the SVG as it is.
pub(crate) fn is_color(color: &str) -> bool {
    color.len() == 7 && color.starts_with('#') && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

pub(crate) fn looks_of(mol_json: &JsValue) -> Looks {
    let mut looks = serde_wasm_bindgen::from_value::<Looks>(mol_json.clone()).unwrap_or_default();
    looks.atoms.retain(|a| a.color.as_deref().is_some_and(is_color));
    for bond in &mut looks.bonds {
        bond.color = bond.color.take().filter(|c| is_color(c));
    }
    looks.bonds.retain(|b| b.color.is_some() || b.style.is_some());
    looks
}

type Point = (f64, f64);

fn distance_to_segment(p: Point, (a, b): (Point, Point)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let along = (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / (dx * dx + dy * dy).max(f64::EPSILON))
        .clamp(0.0, 1.0);
    (p.0 - a.0 - along * dx).hypot(p.1 - a.1 - along * dy)
}

/// The corners of a `<line>` or `<polygon>`.
fn points_of(tag: &str) -> Vec<Point> {
    let number = |name: &str| attribute(tag, name).and_then(|v| v.parse::<f64>().ok());
    if tag.starts_with("<line") {
        match (number("x1"), number("y1"), number("x2"), number("y2")) {
            (Some(x1), Some(y1), Some(x2), Some(y2)) => vec![(x1, y1), (x2, y2)],
            _ => Vec::new(),
        }
    } else if tag.starts_with("<polygon") {
        attribute(tag, "points")
            .unwrap_or("")
            .split_whitespace()
            .filter_map(|pair| {
                let (x, y) = pair.split_once(',')?;
                Some((x.parse().ok()?, y.parse().ok()?))
            })
            .collect()
    } else {
        Vec::new()
    }
}

/// A wave from `a` to `b` as polyline points.
fn wave((a, b): (Point, Point), bond: f64) -> String {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let length = dx.hypot(dy).max(f64::EPSILON);
    let waves = (length / (bond * 0.2)).round().max(2.0);
    let steps = (waves * 8.0) as usize;
    let height = bond * 0.08;
    (0..=steps)
        .map(|i| {
            let along = i as f64 / steps as f64;
            let off = height * (along * waves * std::f64::consts::TAU).sin();
            format!(
                "{:.2},{:.2}",
                a.0 + dx * along - dy / length * off,
                a.1 + dy * along + dx / length * off
            )
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Applies bond colours and styles to a depiction whose coordinates are the
/// molecule's times `scale`.
pub(crate) fn with_bond_looks(svg: String, dto: &MoleculeDto, looks: &Looks, scale: f64) -> String {
    if looks.bonds.is_empty() {
        return svg;
    }
    let at = |id: u32| {
        dto.atoms
            .iter()
            .find(|a| a.id == id)
            .map(|a| (a.x * scale, a.y * scale))
    };
    let segments: Vec<(u32, u32, (Point, Point))> = dto
        .bonds
        .iter()
        .filter_map(|b| Some((b.from, b.to, (at(b.from)?, at(b.to)?))))
        .collect();
    let length = median_bond_length(dto).unwrap_or(40.0) * scale;
    let mut arrows = Vec::new();
    let lines: Vec<String> = svg
        .split('\n')
        .map(|line| {
            let tag = line.trim_start();
            let points = points_of(tag);
            if points.is_empty() {
                return line.to_string();
            }
            // The bond that every corner of this shape lies along.
            let nearest = segments
                .iter()
                .map(|s| {
                    let far = points
                        .iter()
                        .map(|&p| distance_to_segment(p, s.2))
                        .fold(0.0, f64::max);
                    (far, s)
                })
                .min_by(|a, b| a.0.total_cmp(&b.0))
                .filter(|(far, _)| *far <= length * 0.2);
            let Some((_, &(from, to, ends))) = nearest else {
                return line.to_string();
            };
            let Some(look) = looks
                .bonds
                .iter()
                .find(|b| (b.from, b.to) == (from, to))
            else {
                return line.to_string();
            };
            let mut out = line.to_string();
            let color = look.color.as_deref().unwrap_or("#000000");
            if tag.starts_with("<polygon") {
                return with_attribute(&out, "fill", color);
            }
            out = with_attribute(&out, "stroke", color);
            match look.style.as_deref() {
                Some("bold") => out = with_attribute(&out, "stroke-width", "6"),
                Some("dashed") => {
                    let dash = format!(
                        "<line stroke-dasharray=\"{:.2} {:.2}\"",
                        length * 0.12,
                        length * 0.1
                    );
                    out = out.replacen("<line", &dash, 1);
                }
                Some("wavy") => {
                    let width = attribute(&out, "stroke-width").unwrap_or("1.5");
                    out = format!(
                        "<polyline points=\"{}\" fill=\"none\" stroke=\"{color}\" stroke-width=\"{width}\"/>",
                        wave((points[0], points[1]), length)
                    );
                }
                Some("dative") => {
                    let (a, b) = ends;
                    let size = (b.0 - a.0).hypot(b.1 - a.1).max(f64::EPSILON);
                    let (ux, uy) = ((b.0 - a.0) / size, (b.1 - a.1) / size);
                    // The tip is where the line stops, short of any label.
                    let tip = points[1];
                    let base = (tip.0 - ux * length * 0.22, tip.1 - uy * length * 0.22);
                    let half = length * 0.08;
                    arrows.push(format!(
                        "<polygon points=\"{:.2},{:.2} {:.2},{:.2} {:.2},{:.2}\" fill=\"{color}\"/>",
                        tip.0,
                        tip.1,
                        base.0 - uy * half,
                        base.1 + ux * half,
                        base.0 + uy * half,
                        base.1 - ux * half,
                    ));
                }
                _ => {}
            }
            out
        })
        .collect();
    let mut svg = lines.join("\n");
    if let Some(end) = svg.rfind("</svg>") {
        svg.insert_str(end, &arrows.iter().map(|a| format!("{a}\n")).collect::<String>());
    }
    svg
}
