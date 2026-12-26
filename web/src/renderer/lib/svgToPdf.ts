/**
 * Vector PDF export for the browser build, dependency free.
 *
 * Converts the depiction SVG that `to_svg` produces (the same source as SVG
 * and PNG export) into a single-page PDF. Bonds stay vector lines and labels
 * stay real text, so the result scales for print and its labels remain
 * searchable. No font is embedded: Latin text uses Helvetica, Greek letters and
 * arrows the standard Symbol font, and Japanese the predefined HeiseiKakuGo
 * font that PDF viewers supply. The desktop app prints the
 * same SVG through Chromium; this path needs no browser print dialog.
 *
 * Supported SVG: <svg viewBox/width/height>, <g transform="translate()">,
 * <rect>, <circle>, <line>, <polygon>, <polyline>, <text>. Other elements
 * are skipped. One SVG user unit (CSS px) maps to 0.75 pt, so the page has
 * the same physical size as the SVG.
 */

const PX_TO_PT = 0.75;

// Helvetica advance widths (1/1000 em) for WinAnsi 32..126, from the
// standard Adobe Font Metrics.
const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const FONT_NAMES = { latin: 'F1', symbol: 'F2', cjk: 'F3', latinB: 'F4', latinI: 'F5', latinBI: 'F6' } as const;
/** Bold and italic are kept for Latin text; its widths are taken as the upright ones. */
const STYLED = { latinB: 'Helvetica-Bold', latinI: 'Helvetica-Oblique', latinBI: 'Helvetica-BoldOblique' } as const;
type FontStyle = '' | 'B' | 'I' | 'BI';

const SUBSCRIPTS: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-' };
const SUPERSCRIPTS: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };

type Shift = 'base' | 'sub' | 'sup';
/** latin: WinAnsi bytes; symbol: Symbol font bytes; cjk: UCS-2. */
type Face = 'latin' | 'symbol' | 'cjk';
interface TextRun { text: string; shift: Shift; face: Face }

// WinAnsi codes for the characters it holds outside Latin-1.
const WIN_ANSI: Record<string, number> = { '€': 128, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '…': 133, '†': 134, '‡': 135, '‰': 137, '™': 153 };

// Unicode -> Symbol font code: Greek letters, arrows and a few operators.
const GREEK_UPPER = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ';
const GREEK_LOWER = 'αβγδεζηθικλμνξοπρστυφχψω';
const SYMBOL: Record<string, number> = {
  ...Object.fromEntries([...GREEK_UPPER].map((ch, i) => [ch, 'ABGDEZHQIKLMNXOPRSTUFCYW'.charCodeAt(i)])),
  ...Object.fromEntries([...GREEK_LOWER].map((ch, i) => [ch, 'abgdezhqiklmnxoprstufcyw'.charCodeAt(i)])),
  '←': 172, '↑': 173, '→': 174, '↓': 175, '↔': 171, '⇒': 222, '≤': 163, '≥': 179, '≈': 187, '≠': 185, '∞': 165,
};

/** Font and code of one character; `?` when no font here has it. */
function encode(ch: string): { face: Face; text: string } {
  const code = ch.codePointAt(0)!;
  if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) return { face: 'latin', text: ch };
  if (ch === '−') return { face: 'latin', text: '-' };
  if (ch === '℃' || ch === '℉') return { face: 'latin', text: `°${ch === '℃' ? 'C' : 'F'}` };
  if (WIN_ANSI[ch]) return { face: 'latin', text: String.fromCharCode(WIN_ANSI[ch]) };
  if (SYMBOL[ch]) return { face: 'symbol', text: String.fromCharCode(SYMBOL[ch]) };
  // Japanese punctuation, kana, kanji and full-width forms.
  if ((code >= 0x3000 && code <= 0x30ff) || (code >= 0x4e00 && code <= 0x9fff) || (code >= 0xff00 && code <= 0xffef)) {
    return { face: 'cjk', text: ch };
  }
  return { face: 'latin', text: '?' };
}

function charWidth(ch: string, face: Face): number {
  const code = ch.charCodeAt(0);
  if (face === 'cjk') return code >= 0xff61 && code <= 0xff9f ? 500 : 1000;
  if (face === 'symbol') return code >= 171 && code <= 222 ? 987 : 550;
  return code >= 32 && code <= 126 ? HELVETICA_WIDTHS[code - 32] : 556;
}

const runWidth = (run: TextRun) => [...run.text].reduce((w, ch) => w + charWidth(ch, run.face), 0);

/** Split a label into runs of one font and one baseline / subscript / superscript. */
export function splitScripts(text: string): TextRun[] {
  const runs: TextRun[] = [];
  for (const raw of text) {
    let shift: Shift = 'base';
    let ch = raw;
    if (SUBSCRIPTS[raw]) { ch = SUBSCRIPTS[raw]; shift = 'sub'; }
    else if (SUPERSCRIPTS[raw]) { ch = SUPERSCRIPTS[raw]; shift = 'sup'; }
    const encoded = encode(ch);
    const last = runs[runs.length - 1];
    if (last && last.shift === shift && last.face === encoded.face) last.text += encoded.text;
    else runs.push({ text: encoded.text, shift, face: encoded.face });
  }
  return runs;
}

function runSize(fontSize: number, shift: Shift): number {
  return shift === 'base' ? fontSize : fontSize * 0.7;
}


/** A PDF string operand holding only ASCII, so the file stays one byte per char. */
function pdfString(run: TextRun): string {
  if (run.face === 'cjk') return `<${[...run.text].map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('')}>`;
  const escaped = run.text
    .replace(/[\\()]/g, '\\$&')
    .replace(/[^\x20-\x7e]/g, (ch) => `\\${ch.charCodeAt(0).toString(8).padStart(3, '0')}`);
  return `(${escaped})`;
}

const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], blue: [0, 0, 255], green: [0, 128, 0],
  gray: [128, 128, 128], grey: [128, 128, 128],
};

/** Parse an SVG paint to 0..1 RGB, or null for none/unsupported. */
export function parseColor(value: string | null | undefined): [number, number, number] | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v === 'none' || v === 'transparent' || v.startsWith('url(')) return null;
  let rgb: [number, number, number] | null = NAMED_COLORS[v] ?? null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    rgb = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(v);
  if (fn) {
    const parts = fn[1].split(',').map((p) => parseFloat(p));
    if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) rgb = [parts[0], parts[1], parts[2]];
  }
  return rgb ? [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255] : null;
}

const num = (n: number) => (Math.round(n * 1000) / 1000).toString();
const rgbOp = (c: [number, number, number], op: 'rg' | 'RG') => `${num(c[0])} ${num(c[1])} ${num(c[2])} ${op}`;

function attr(el: Element, name: string, fallback = 0): number {
  const v = parseFloat(el.getAttribute(name) ?? '');
  return Number.isFinite(v) ? v : fallback;
}

/** Inherited presentation attribute (or style property) lookup. */
function paint(el: Element, name: string): string | null {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = node.getAttribute('style');
    if (style) {
      const m = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(style);
      if (m) return m[1].trim();
    }
    const v = node.getAttribute(name);
    if (v !== null) return v;
    if (node.tagName.toLowerCase() === 'svg') break;
  }
  return null;
}

function translateOf(el: Element): [number, number] {
  const m = /translate\(\s*([-\d.eE]+)(?:[\s,]+([-\d.eE]+))?\s*\)/.exec(el.getAttribute('transform') ?? '');
  return m ? [parseFloat(m[1]) || 0, parseFloat(m[2] ?? '0') || 0] : [0, 0];
}

/** Convert depiction SVG text to PDF bytes. */
export function svgToPdf(svgText: string): Uint8Array {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.tagName.toLowerCase() !== 'svg') throw new Error('Not an SVG document');

  const vb = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(parseFloat);
  const hasViewBox = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  const width = attr(svg, 'width', hasViewBox ? vb[2] : 300);
  const height = attr(svg, 'height', hasViewBox ? vb[3] : 150);
  const [vx, vy, vw, vh] = hasViewBox ? vb : [0, 0, width, height];
  const pageW = width * PX_TO_PT;
  const pageH = height * PX_TO_PT;
  const sx = pageW / vw;
  const sy = pageH / vh;
  const scale = Math.min(sx, sy);

  const ops: string[] = [];
  const faces = new Set<keyof typeof FONT_NAMES>();
  const alphas = new Map<string, string>();
  const gsFor = (alpha: number) => {
    const key = num(Math.max(0, Math.min(1, alpha)));
    if (!alphas.has(key)) alphas.set(key, `GS${alphas.size}`);
    return alphas.get(key)!;
  };

  const walk = (el: Element, ox: number, oy: number) => {
    const [tx, ty] = translateOf(el);
    ox += tx;
    oy += ty;
    const X = (x: number) => (x + ox - vx) * sx;
    const Y = (y: number) => pageH - (y + oy - vy) * sy;
    const tag = el.tagName.toLowerCase();
    if (paint(el, 'display') === 'none' || paint(el, 'visibility') === 'hidden') return;
    const opacity = parseFloat(paint(el, 'opacity') ?? paint(el, 'fill-opacity') ?? '1');
    const fill = parseColor(tag === 'line' || tag === 'polyline' ? 'none' : (paint(el, 'fill') ?? 'black'));
    const stroke = parseColor(paint(el, 'stroke'));
    const strokeWidth = parseFloat(paint(el, 'stroke-width') ?? '1') || 1;
    const dashes = (paint(el, 'stroke-dasharray') ?? '').split(/[\s,]+/).map(parseFloat).filter((v) => v > 0);
    const draw = (path: string) => {
      ops.push('q');
      if (Number.isFinite(opacity) && opacity < 1) ops.push(`/${gsFor(opacity)} gs`);
      if (fill) ops.push(rgbOp(fill, 'rg'));
      if (stroke) ops.push(rgbOp(stroke, 'RG'), `${num(strokeWidth * scale)} w`, '1 J 1 j');
      if (stroke && dashes.length > 0) ops.push(`[${dashes.map((v) => num(v * scale)).join(' ')}] 0 d`);
      ops.push(path, fill && stroke ? 'B' : fill ? 'f' : stroke ? 'S' : 'n', 'Q');
    };

    if (tag === 'g' || tag === 'svg') {
      for (const child of Array.from(el.children)) walk(child, ox, oy);
    } else if (tag === 'rect') {
      const x = attr(el, 'x'); const y = attr(el, 'y');
      const w = attr(el, 'width'); const h = attr(el, 'height');
      if (w > 0 && h > 0) draw(`${num(X(x))} ${num(Y(y + h))} ${num(w * sx)} ${num(h * sy)} re`);
    } else if (tag === 'circle') {
      const cx = X(attr(el, 'cx')); const cy = Y(attr(el, 'cy'));
      const r = attr(el, 'r') * scale;
      if (r > 0) {
        const k = 0.5523 * r;
        draw([
          `${num(cx + r)} ${num(cy)} m`,
          `${num(cx + r)} ${num(cy + k)} ${num(cx + k)} ${num(cy + r)} ${num(cx)} ${num(cy + r)} c`,
          `${num(cx - k)} ${num(cy + r)} ${num(cx - r)} ${num(cy + k)} ${num(cx - r)} ${num(cy)} c`,
          `${num(cx - r)} ${num(cy - k)} ${num(cx - k)} ${num(cy - r)} ${num(cx)} ${num(cy - r)} c`,
          `${num(cx + k)} ${num(cy - r)} ${num(cx + r)} ${num(cy - k)} ${num(cx + r)} ${num(cy)} c`,
          'h',
        ].join(' '));
      }
    } else if (tag === 'line') {
      if (stroke) draw(`${num(X(attr(el, 'x1')))} ${num(Y(attr(el, 'y1')))} m ${num(X(attr(el, 'x2')))} ${num(Y(attr(el, 'y2')))} l`);
    } else if (tag === 'polygon' || tag === 'polyline') {
      const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(parseFloat).filter(Number.isFinite);
      if (pts.length >= 4) {
        const segs = [`${num(X(pts[0]))} ${num(Y(pts[1]))} m`];
        for (let i = 2; i + 1 < pts.length; i += 2) segs.push(`${num(X(pts[i]))} ${num(Y(pts[i + 1]))} l`);
        if (tag === 'polygon') segs.push('h');
        draw(segs.join(' '));
      }
    } else if (tag === 'text') {
      const content = el.textContent ?? '';
      if (!content.trim() || !fill) return;
      const fontSize = parseFloat(paint(el, 'font-size') ?? '12') || 12;
      // A formatted line is made of <tspan>s; otherwise the element is its only part.
      const parts = Array.from(el.children).filter((child) => child.tagName.toLowerCase() === 'tspan');
      let lowered = 0;
      const runs = (parts.length ? parts : [el]).flatMap((part) => {
        lowered += part === el ? 0 : attr(part, 'dy');
        const style = `${paint(part, 'font-weight') === 'bold' ? 'B' : ''}${paint(part, 'font-style') === 'italic' ? 'I' : ''}`;
        return splitScripts(part.textContent ?? '').map((run) => ({
          ...run,
          style: style as FontStyle,
          size: parseFloat(paint(part, 'font-size') ?? '12') || 12,
          color: parseColor(paint(part, 'fill')) ?? fill,
          underline: paint(part, 'text-decoration') === 'underline',
          down: lowered,
        }));
      });
      const w = runs.reduce((sum, run) => sum + runWidth(run) * runSize(run.size, run.shift) / 1000, 0);
      const anchor = paint(el, 'text-anchor');
      const baseline = paint(el, 'dominant-baseline');
      let x = attr(el, 'x');
      let y = attr(el, 'y');
      if (anchor === 'middle') x -= w / 2;
      else if (anchor === 'end') x -= w;
      // Helvetica cap height is 0.718 em: centre it on y for central/middle.
      if (baseline === 'central' || baseline === 'middle') y += fontSize * 0.359;
      else if (baseline === 'hanging' || baseline === 'text-before-edge') y += fontSize * 0.718;
      ops.push('q');
      if (Number.isFinite(opacity) && opacity < 1) ops.push(`/${gsFor(opacity)} gs`);
      ops.push(rgbOp(fill, 'rg'), 'BT');
      let cursor = x;
      const lines: string[] = [];
      for (const run of runs) {
        const size = runSize(run.size, run.shift);
        const rise = (run.shift === 'sub' ? -0.2 * fontSize : run.shift === 'sup' ? 0.4 * fontSize : 0) - run.down;
        const face = run.face === 'latin' && run.style ? (`latin${run.style}` as const) : run.face;
        faces.add(face);
        ops.push(rgbOp(run.color, 'rg'), `/${FONT_NAMES[face]} ${num(size * scale)} Tf`, `1 0 0 1 ${num(X(cursor))} ${num(Y(y) + rise * scale)} Tm`, `${pdfString(run)} Tj`);
        const width = runWidth(run) * size / 1000;
        if (run.underline) lines.push(`${rgbOp(run.color, 'rg')} ${num(X(cursor))} ${num(Y(y) + (rise - size * 0.15) * scale)} ${num(width * sx)} ${num(size * 0.06 * sy)} re f`);
        cursor += width;
      }
      ops.push('ET', ...lines);
      ops.push('Q');
    }
  };
  walk(svg, 0, 0);

  const content = ops.join('\n');
  const gsDict = [...alphas.entries()].map(([alpha, name]) => `/${name} << /Type /ExtGState /ca ${alpha} /CA ${alpha} >>`).join(' ');
  // Objects 1-6 are fixed; the other fonts follow when a label needs them.
  const extra: string[] = [];
  const fonts = ['/F1 4 0 R'];
  if (faces.has('symbol')) {
    fonts.push(`/F2 ${7 + extra.length} 0 R`);
    extra.push('<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>');
  }
  if (faces.has('cjk')) {
    const first = 7 + extra.length;
    fonts.push(`/F3 ${first} 0 R`);
    extra.push(
      `<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiKakuGo-W5 /Encoding /UniJIS-UCS2-H /DescendantFonts [${first + 1} 0 R] >>`,
      `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiKakuGo-W5 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 /W [231 389 500 631 631 500] /FontDescriptor ${first + 2} 0 R >>`,
      '<< /Type /FontDescriptor /FontName /HeiseiKakuGo-W5 /Flags 4 /FontBBox [-92 -250 1010 922] /ItalicAngle 0 /Ascent 752 /Descent -221 /CapHeight 737 /StemV 114 >>',
    );
  }
  for (const name of Object.keys(STYLED) as (keyof typeof STYLED)[]) {
    if (!faces.has(name)) continue;
    fonts.push(`/${FONT_NAMES[name]} ${7 + extra.length} 0 R`);
    extra.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${STYLED[name]} /Encoding /WinAnsiEncoding >>`);
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] /Resources << /Font << ${fonts.join(' ')} >>${gsDict ? ` /ExtGState << ${gsDict} >>` : ''} >> /Contents 5 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Producer (Chematic Draw) /Creator (Chematic Draw) >>',
    ...extra,
  ];
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character above is Latin-1 (content is ASCII), so one byte per char.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
