/**
 * Vector PDF export for the browser build, dependency free.
 *
 * Converts the depiction SVG that `to_svg` produces (the same source as SVG
 * and PNG export) into a single-page PDF. Bonds stay vector lines and labels
 * stay real text in the standard Helvetica font, so the result scales for
 * print and its atom labels remain searchable. The desktop app prints the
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

const SUBSCRIPTS: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-' };
const SUPERSCRIPTS: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-' };

type Shift = 'base' | 'sub' | 'sup';
interface TextRun { text: string; shift: Shift }

function charWidth(ch: string): number {
  const code = ch.charCodeAt(0);
  return code >= 32 && code <= 126 ? HELVETICA_WIDTHS[code - 32] : 556;
}

/** Split a label into baseline / subscript / superscript runs of WinAnsi text. */
export function splitScripts(text: string): TextRun[] {
  const runs: TextRun[] = [];
  for (const raw of text) {
    let ch = raw;
    let shift: Shift = 'base';
    if (SUBSCRIPTS[raw]) { ch = SUBSCRIPTS[raw]; shift = 'sub'; }
    else if (SUPERSCRIPTS[raw]) { ch = SUPERSCRIPTS[raw]; shift = 'sup'; }
    else if (raw === '−' || raw === '–') ch = '-';
    else if (raw.charCodeAt(0) < 32 || raw.charCodeAt(0) > 126) ch = '?';
    const last = runs[runs.length - 1];
    if (last && last.shift === shift) last.text += ch;
    else runs.push({ text: ch, shift });
  }
  return runs;
}

function runSize(fontSize: number, shift: Shift): number {
  return shift === 'base' ? fontSize : fontSize * 0.7;
}

function textWidth(runs: TextRun[], fontSize: number): number {
  return runs.reduce((sum, run) => sum + [...run.text].reduce((w, ch) => w + charWidth(ch), 0) * runSize(fontSize, run.shift) / 1000, 0);
}

function pdfString(text: string): string {
  return `(${text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')})`;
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
    const opacity = parseFloat(paint(el, 'opacity') ?? '1');
    const fill = parseColor(tag === 'line' || tag === 'polyline' ? 'none' : (paint(el, 'fill') ?? 'black'));
    const stroke = parseColor(paint(el, 'stroke'));
    const strokeWidth = parseFloat(paint(el, 'stroke-width') ?? '1') || 1;
    const draw = (path: string) => {
      ops.push('q');
      if (Number.isFinite(opacity) && opacity < 1) ops.push(`/${gsFor(opacity)} gs`);
      if (fill) ops.push(rgbOp(fill, 'rg'));
      if (stroke) ops.push(rgbOp(stroke, 'RG'), `${num(strokeWidth * scale)} w`, '1 J 1 j');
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
      const runs = splitScripts(content);
      const w = textWidth(runs, fontSize);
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
      for (const run of runs) {
        const size = runSize(fontSize, run.shift);
        const rise = run.shift === 'sub' ? -0.2 * fontSize : run.shift === 'sup' ? 0.4 * fontSize : 0;
        ops.push(`/F1 ${num(size * scale)} Tf`, `1 0 0 1 ${num(X(cursor))} ${num(Y(y) + rise * scale)} Tm`, `${pdfString(run.text)} Tj`);
        cursor += [...run.text].reduce((acc, ch) => acc + charWidth(ch), 0) * size / 1000;
      }
      ops.push('ET', 'Q');
    }
  };
  walk(svg, 0, 0);

  const content = ops.join('\n');
  const gsDict = [...alphas.entries()].map(([alpha, name]) => `/${name} << /Type /ExtGState /ca ${alpha} /CA ${alpha} >>`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] /Resources << /Font << /F1 4 0 R >>${gsDict ? ` /ExtGState << ${gsDict} >>` : ''} >> /Contents 5 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Producer (Chematic Draw) /Creator (Chematic Draw) >>',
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

/** Base64 of the PDF, for hosts that write binary from base64. */
export function svgToPdfBase64(svgText: string): string {
  const bytes = svgToPdf(svgText);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
