/**
 * Saved figures (PNG, SVG, PDF) carry the drawing they show, so opening one, or
 * a Word or PowerPoint file that holds one, brings the drawing back to edit.
 * Only what the figure shows is stored: no SDF data fields or KET extras.
 */
import type { MoleculeDto } from '../store/types';
import { parseSessionBundle, serializeSessionBundle, MAX_SESSION_BUNDLE_TEXT_LENGTH } from './sessionBundle';
import { crc32 } from './svgToPng';

const PNG_KEYWORD = 'chematic-draw';
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SVG_MARK = 'chematic-draw-data';
const PDF_MARK = '%chematic-draw:';
/** Largest picture read out of a document, and how many pictures are looked at. */
const MAX_ENTRY_BYTES = 30 * 1024 * 1024;
const MAX_ENTRIES = 500;

/** The drawing as text, without what a figure does not show. */
export function figurePayload(molecule: MoleculeDto): string {
  const visible: MoleculeDto = { ...molecule };
  delete visible.sdf_fields;
  delete visible.ket;
  return serializeSessionBundle({
    ...visible,
    atoms: visible.atoms.map(({ ket: _a, ket_node: _n, selected: _s, ...atom }) => atom),
    bonds: visible.bonds.map(({ ket: _b, selected: _s, ...bond }) => bond),
  }, null);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): string {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

const encode = (text: string) => new TextEncoder().encode(text);

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let position = 0;
  for (const part of parts) {
    out.set(part, position);
    position += part.length;
  }
  return out;
}

const isPng = (bytes: Uint8Array) => bytes.length > 20 && PNG_SIGNATURE.every((byte, i) => bytes[i] === byte);

/** Chunks of a PNG as `[type, start, end]`, with `end` after the CRC. */
function* pngChunks(bytes: Uint8Array): Generator<[string, number, number]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const end = offset + 12 + view.getUint32(offset);
    if (end > bytes.length) return;
    yield [String.fromCharCode(...bytes.subarray(offset + 4, offset + 8)), offset, end];
    offset = end;
  }
}

/** Add the drawing to a PNG as an `iTXt` chunk. */
export function embedInPng(png: Uint8Array<ArrayBuffer>, payload: string): Uint8Array<ArrayBuffer> {
  if (!isPng(png)) return png;
  // keyword, NUL, not compressed, method 0, empty language and translated keyword, text
  const data = concat([encode(PNG_KEYWORD), new Uint8Array(5), encode(payload)]);
  const chunk = concat([new Uint8Array(4), encode('iTXt'), data, new Uint8Array(4)]);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  view.setUint32(chunk.length - 4, crc32(chunk.subarray(4, chunk.length - 4)));
  for (const [type, start] of pngChunks(png)) {
    if (type === 'IEND') return concat([png.subarray(0, start), chunk, png.subarray(start)]);
  }
  return png;
}

function readFromPng(png: Uint8Array): string | null {
  if (!isPng(png)) return null;
  const decoder = new TextDecoder();
  for (const [type, start, end] of pngChunks(png)) {
    if (type !== 'iTXt') continue;
    const data = png.subarray(start + 8, end - 4);
    if (decoder.decode(data.subarray(0, PNG_KEYWORD.length)) !== PNG_KEYWORD || data[PNG_KEYWORD.length] !== 0) continue;
    return decoder.decode(data.subarray(PNG_KEYWORD.length + 5));
  }
  return null;
}

/** Add the drawing to an SVG as a `<metadata>` element. */
export function embedInSvg(svg: string, payload: string): string {
  const at = svg.lastIndexOf('</svg>');
  if (at < 0) return svg;
  return `${svg.slice(0, at)}<metadata id="${SVG_MARK}">${toBase64(encode(payload))}</metadata>${svg.slice(at)}`;
}

function readFromSvg(svg: string): string | null {
  const found = new RegExp(`<metadata[^>]*\\bid=["']${SVG_MARK}["'][^>]*>([A-Za-z0-9+/=\\s]*)</metadata>`).exec(svg);
  return found ? fromBase64(found[1].replace(/\s/g, '')) : null;
}

const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/**
 * Add the drawing to a PDF as a comment just before `startxref`. A comment
 * there moves no object, so the cross-reference table stays correct.
 */
export function embedInPdf(pdf: Uint8Array<ArrayBuffer>, payload: string): Uint8Array<ArrayBuffer> {
  const tailStart = Math.max(0, pdf.length - 2048);
  const at = latin1(pdf.subarray(tailStart)).lastIndexOf('startxref');
  if (at < 0) return pdf;
  const position = tailStart + at;
  return concat([pdf.subarray(0, position), encode(`${PDF_MARK}${toBase64(encode(payload))}\n`), pdf.subarray(position)]);
}

function readFromPdf(pdf: Uint8Array): string | null {
  const text = latin1(pdf);
  const at = text.lastIndexOf(PDF_MARK);
  if (at < 0) return null;
  const found = /^[A-Za-z0-9+/=]*/.exec(text.slice(at + PDF_MARK.length));
  return found && found[0] ? fromBase64(found[0]) : null;
}

/** The drawing inside one picture, or null when it carries none. */
function readPicture(bytes: Uint8Array): string | null {
  if (isPng(bytes)) return readFromPng(bytes);
  const head = latin1(bytes.subarray(0, 1024));
  if (head.startsWith('%PDF-')) return readFromPdf(bytes);
  if (head.includes('<svg') || head.startsWith('<?xml')) return readFromSvg(new TextDecoder().decode(bytes));
  return null;
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_ENTRY_BYTES) throw new Error('A picture in the document is too large.');
    parts.push(value);
  }
  return concat(parts);
}

/** Pictures of a Word, PowerPoint or Excel file (a ZIP archive), in the order stored. */
async function documentPictures(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is in the last 64 KiB, after a comment of at most that size.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
    if (view.getUint32(at, true) === 0x06054b50) { end = at; break; }
  }
  if (end < 0) throw new Error('Not a Word or PowerPoint file.');
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const pictures: Uint8Array[] = [];
  for (let i = 0; i < count && offset + 46 <= bytes.length && view.getUint32(offset, true) === 0x02014b50; i++) {
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const local = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (!/^(?:word|ppt|xl)\/media\/[^/]+\.(?:png|svg)$/i.test(name) || size > MAX_ENTRY_BYTES || local + 30 > bytes.length) continue;
    if (pictures.length >= MAX_ENTRIES) break;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + compressed);
    if (method === 0) pictures.push(data);
    else if (method === 8) pictures.push(await inflate(data));
  }
  return pictures;
}

export const FIGURE_FILE = /\.(?:png|svg|pdf|docx|pptx|xlsx)$/i;

/**
 * The drawings held by a figure or office file, each as session bundle text.
 * A picture saved twice (an SVG and its PNG fallback) counts once.
 */
export async function readFigureDrawings(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string[]> {
  const pictures = /\.(?:docx|pptx|xlsx)$/i.test(name) ? await documentPictures(bytes) : [bytes];
  const found = new Map<string, string>();
  for (const picture of pictures) {
    const payload = readPicture(picture);
    if (payload === null || payload.length > MAX_SESSION_BUNDLE_TEXT_LENGTH) continue;
    found.set(parseSessionBundle(payload).provenance.structure_hash, payload);
  }
  return [...found.values()];
}
