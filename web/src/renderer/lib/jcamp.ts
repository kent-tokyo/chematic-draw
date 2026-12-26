/**
 * Reads one measured spectrum of a JCAMP-DX file (IR, UV/Vis, 1D NMR, MS):
 * XYDATA in any of its ASDF compressions, XYPOINTS and PEAK TABLE.
 */

export interface Spectrum1d {
  title: string;
  dataType: string;
  xUnits: string;
  yUnits: string;
  x: number[];
  y: number[];
  /** A peak list is drawn as sticks, not as a line. */
  peaks: boolean;
}

export const MAX_SPECTRUM_POINTS = 1_000_000;

const SQZ = '@ABCDEFGHI';
const SQZ_NEGATIVE = 'abcdefghi';
const DIF = '%JKLMNOPQR';
const DIF_NEGATIVE = 'jklmnopqr';
const DUP = 'STUVWXYZs';
// "E" is also a compressed digit, so only a signed exponent is one.
const TOKEN = /[@A-Ia-i%J-Rj-rS-Zs]\d*(?:\.\d*)?|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]\d+)?|\?/g;

/** The Y values of one XYDATA line, without its leading X. */
function decodeLine(line: string): { values: number[]; startsAsDifference: boolean } {
  const tokens = line.match(TOKEN) ?? [];
  tokens.shift();
  const values: number[] = [];
  let difference: number | null = null;
  let endsAsDifference = false;
  for (const token of tokens) {
    const first = token[0];
    const rest = token.slice(1);
    const signed = (digit: number, negative: boolean) => (negative ? -1 : 1) * Number(`${digit}${rest}`);
    if (DUP.includes(first)) {
      const count = Number(`${DUP.indexOf(first) + 1}${rest}`);
      if (values.length + count > MAX_SPECTRUM_POINTS) throw new Error('Too many points');
      for (let i = 1; i < count; i += 1) {
        values.push(difference === null ? values[values.length - 1] : values[values.length - 1] + difference);
      }
      continue;
    }
    if (DIF.includes(first) || DIF_NEGATIVE.includes(first)) {
      difference = DIF.includes(first) ? signed(DIF.indexOf(first), false) : signed(DIF_NEGATIVE.indexOf(first) + 1, true);
      values.push((values[values.length - 1] ?? 0) + difference);
      endsAsDifference = true;
      continue;
    }
    difference = null;
    endsAsDifference = false;
    if (SQZ.includes(first)) values.push(signed(SQZ.indexOf(first), false));
    else if (SQZ_NEGATIVE.includes(first)) values.push(signed(SQZ_NEGATIVE.indexOf(first) + 1, true));
    else values.push(first === '?' ? NaN : Number(token));
  }
  return { values, startsAsDifference: endsAsDifference };
}

/** Labels without spaces, dashes, slashes and underlines, upper case, as the standard compares them. */
function records(text: string): { label: string; value: string }[] {
  const found: { label: string; value: string }[] = [];
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.replace(/\$\$.*$/, '');
    const start = /^\s*##([^=]*)=(.*)$/.exec(line);
    if (start) found.push({ label: start[1].replace(/[\s\-/_]/g, '').toUpperCase(), value: start[2].trim() });
    else if (found.length && line.trim()) found[found.length - 1].value += `\n${line.trim()}`;
  }
  return found;
}

export function parseJcamp(text: string): Spectrum1d {
  const all = records(text);
  const dataAt = all.findIndex((record) => ['XYDATA', 'XYPOINTS', 'PEAKTABLE'].includes(record.label));
  if (dataAt < 0) {
    throw new Error(all.some((record) => record.label === 'NTUPLES') ? 'NTUPLES data (raw NMR) is not read' : 'No JCAMP-DX spectrum found');
  }
  const header = new Map<string, string>();
  for (const { label, value } of all.slice(0, dataAt)) header.set(label, value);
  const number = (label: string, fallback?: number) => {
    const value = Number(header.get(label) ?? fallback);
    if (!Number.isFinite(value)) throw new Error(`##${label} is missing`);
    return value;
  };
  const xFactor = number('XFACTOR', 1);
  const yFactor = number('YFACTOR', 1);
  const [form, ...lines] = all[dataAt].value.split('\n');
  const table = all[dataAt].label;
  const x: number[] = [];
  const y: number[] = [];

  if (table === 'XYDATA' && /X\+\+/.test(form)) {
    let checked = false;
    for (const line of lines) {
      const { values, startsAsDifference } = decodeLine(line);
      // After a line that ends in a difference, the next repeats its last Y as a check.
      if (checked && values.length) {
        const repeated = values.shift()!;
        if (Math.abs(repeated - y[y.length - 1]) > 0.5) throw new Error(`Y check failed at point ${y.length}`);
      }
      values.forEach((value) => y.push(value));
      checked = startsAsDifference;
      if (y.length > MAX_SPECTRUM_POINTS) throw new Error('Too many points');
    }
    const points = header.has('NPOINTS') ? number('NPOINTS') : y.length;
    if (points !== y.length) throw new Error(`The file declares ${points} points and holds ${y.length}`);
    const first = number('FIRSTX');
    const step = y.length > 1 ? (number('LASTX') - first) / (y.length - 1) : 0;
    for (let i = 0; i < y.length; i += 1) x.push(first + step * i);
    for (let i = 0; i < y.length; i += 1) y[i] *= yFactor;
  } else {
    // "x, y; x, y" pairs; a peak table may add a third column.
    const columns = /XYW|XYM|XYA/.test(form) ? 3 : 2;
    const groups = columns === 2
      ? lines.join(' ').match(/[+-]?[\d.]+(?:[Ee][+-]?\d+)?\s*,\s*[+-]?[\d.]+(?:[Ee][+-]?\d+)?/g) ?? []
      : lines.join(';').split(';').filter((group) => group.trim());
    for (const group of groups) {
      const [a, b] = group.split(',').map(Number);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      x.push(a * xFactor);
      y.push(b * yFactor);
      if (x.length > MAX_SPECTRUM_POINTS) throw new Error('Too many points');
    }
  }
  if (!y.length) throw new Error('No JCAMP-DX spectrum found');

  let xUnits = header.get('XUNITS') ?? '';
  const frequency = Number(header.get('.OBSERVEFREQUENCY'));
  // NMR stored in Hz reads in ppm.
  if (/^HZ$/i.test(xUnits) && frequency > 0) {
    for (let i = 0; i < x.length; i += 1) x[i] /= frequency;
    xUnits = 'PPM';
  }
  return {
    title: header.get('TITLE') ?? '',
    dataType: header.get('DATATYPE') ?? '',
    xUnits,
    yUnits: header.get('YUNITS') ?? '',
    x,
    y,
    peaks: table === 'PEAKTABLE',
  };
}

/** Wavenumbers and chemical shifts are read from right to left. */
export const reversedAxis = (spectrum: Spectrum1d) => /^(1\/CM|CM\^?-1|PPM)$/i.test(spectrum.xUnits.trim());

/** At most `2 * bins` points that keep every bin's lowest and highest value. */
export function thinSpectrum(spectrum: Spectrum1d, bins = 1000): { x: number; y: number }[] {
  const { x, y } = spectrum;
  const points = x.map((value, i) => ({ x: value, y: y[i] })).filter((point) => Number.isFinite(point.y));
  if (points.length <= bins * 2) return points;
  const out: { x: number; y: number }[] = [];
  for (let bin = 0; bin < bins; bin += 1) {
    const from = Math.floor((bin * points.length) / bins);
    const to = Math.floor(((bin + 1) * points.length) / bins);
    let low = from;
    let high = from;
    for (let i = from + 1; i < to; i += 1) {
      if (points[i].y < points[low].y) low = i;
      if (points[i].y > points[high].y) high = i;
    }
    out.push(points[Math.min(low, high)]);
    if (low !== high) out.push(points[Math.max(low, high)]);
  }
  return out;
}
