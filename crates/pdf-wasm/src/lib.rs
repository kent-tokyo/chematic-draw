//! Figure SVG to PDF with the fonts embedded, as journals ask for.

use wasm_bindgen::prelude::*;

/// Convert a depiction SVG into a one page PDF, embedding the used glyphs of
/// `font`. The SVG is in CSS pixels, so the page keeps its printed size.
#[wasm_bindgen]
pub fn svg_to_pdf_embedded(svg: &str, font: &[u8]) -> Result<Vec<u8>, JsValue> {
    pdf(svg, font).map_err(|message| JsValue::from_str(&message))
}

/// The characters of the SVG text that `has` rejects, each once.
fn missing_characters(svg: &str, has: impl Fn(char) -> bool) -> String {
    let mut missing = String::new();
    for element in svg.split("<text").skip(1) {
        let Some((_, rest)) = element.split_once('>') else {
            continue;
        };
        let text = rest
            .split('<')
            .next()
            .unwrap_or_default()
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&amp;", "&");
        for c in text.chars() {
            if !c.is_whitespace() && !has(c) && !missing.contains(c) {
                missing.push(c);
            }
        }
    }
    missing
}

fn pdf(svg: &str, font: &[u8]) -> Result<Vec<u8>, String> {
    if !font.is_empty() {
        let face = ttf_parser::Face::parse(font, 0).map_err(|error| error.to_string())?;
        // Missing glyphs would print as blanks without any error.
        let missing = missing_characters(svg, |c| face.glyph_index(c).is_some());
        if !missing.is_empty() {
            return Err(format!("The font has no glyphs for: {missing}"));
        }
    }
    let length = |name: &str| {
        let root = svg.split("<svg").nth(1)?.split('>').next()?;
        let start = root.find(&format!(" {name}=\""))? + name.len() + 3;
        root[start..].split('"').next()?.parse::<f32>().ok()
    };
    // PDF units are points: 1 px is 0.75 pt.
    let page_size = match (length("width"), length("height")) {
        (Some(width), Some(height)) => Some([width * 0.75, height * 0.75]),
        _ => None,
    };
    let options = harumi::SvgOptions {
        font_bytes: font,
        page_size,
    };
    harumi::svg_to_pdf_with_options(svg.as_bytes(), options).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_printed_size() {
        let svg = r#"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 100 50"><line x1="0" y1="0" x2="10" y2="10" stroke="black" stroke-width="1"/></svg>"#;
        let out = pdf(svg, &[]).unwrap();
        assert!(out.starts_with(b"%PDF-"));
        let text = String::from_utf8_lossy(&out);
        assert!(text.contains("150") && text.contains("75"), "{text}");
    }

    #[test]
    fn refuses_text_that_the_font_cannot_draw() {
        assert_eq!(missing_characters("<svg><text x=\"0\">a b</text></svg>", |c| c != 'b'), "b");
        assert_eq!(missing_characters("<svg><text>&lt;a</text></svg>", |c| c == '<' || c == 'a'), "");
    }
}
