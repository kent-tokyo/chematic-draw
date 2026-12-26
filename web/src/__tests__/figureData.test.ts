/**
 * @jest-environment node
 *
 * A saved figure opens as the drawing it shows: every ChemDraw file of the
 * corpus goes through PNG, SVG, PDF and a Word file and comes back unchanged.
 */
import * as fs from 'fs';
import * as path from 'path';
import { deflateRawSync } from 'zlib';
import { embedInPdf, embedInPng, embedInSvg, figurePayload, readFigureDrawings } from '../renderer/lib/figureData';
import { parseSessionBundle } from '../renderer/lib/sessionBundle';
import type { MoleculeDto } from '../renderer/store/types';

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'chemdraw-cdxml');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));

/** Signature, an empty header chunk and the end chunk: enough of a PNG to carry data. */
const tinyPng = (): Uint8Array<ArrayBuffer> => new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0, 0, 0, 0, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0,
  0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);
const tinyPdf = () => new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\nxref\n0 1\ntrailer\n<<>>\nstartxref\n24\n%%EOF\n');

/** A ZIP archive with the given entries, deflated like the ones Office writes. */
function zip(entries: Array<[string, Uint8Array]>): Uint8Array<ArrayBuffer> {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const compressed = deflateRawSync(data);
    const file = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(file.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(8, 10);
    record.writeUInt32LE(compressed.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(file.length, 28);
    record.writeUInt32LE(offset, 42);
    locals.push(local, file, compressed);
    central.push(record, file);
    offset += 30 + file.length + compressed.length;
  }
  const size = central.reduce((total, part) => total + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, ...central, end]));
}

const corpus: Array<[string, MoleculeDto]> = fs.readdirSync(FIXTURE_DIR)
  .filter((name) => name.endsWith('.cdxml'))
  .flatMap((name): Array<[string, MoleculeDto]> => {
    try {
      const molecule = wasm.parse_any(fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8')) as MoleculeDto;
      return molecule.atoms.length > 0 ? [[name, molecule]] : [];
    } catch {
      return [];
    }
  });

function shape(payload: string) {
  const { molecule } = parseSessionBundle(payload).document;
  return {
    atoms: molecule.atoms.map((a) => [a.id, a.element, a.charge, a.x, a.y]),
    bonds: molecule.bonds.map((b) => [b.from, b.to, b.order, b.stereo]),
    drawing: molecule.drawing,
  };
}

describe('drawing data in figures', () => {
  it('brings back every corpus drawing from PNG, SVG and PDF', async () => {
    expect(corpus.length).toBe(69);
    for (const [name, molecule] of corpus) {
      const payload = figurePayload(molecule);
      const files: Array<[string, Uint8Array<ArrayBuffer>]> = [
        ['a.png', embedInPng(tinyPng(), payload)],
        ['a.svg', new TextEncoder().encode(embedInSvg(wasm.to_svg(molecule), payload))],
        ['a.pdf', embedInPdf(tinyPdf(), payload)],
      ];
      for (const [file, bytes] of files) {
        const found = await readFigureDrawings(file, bytes);
        expect([name, file, found.length]).toEqual([name, file, 1]);
        expect(shape(found[0])).toEqual(shape(payload));
      }
    }
  });

  it('lists each drawing of a Word file once, with its PNG fallback', async () => {
    const first = figurePayload(corpus[0][1]);
    const second = figurePayload(corpus.find(([, molecule]) => figurePayload(molecule) !== first)![1]);
    const docx = zip([
      ['word/document.xml', new TextEncoder().encode('<w:document/>')],
      ['word/media/image1.png', embedInPng(tinyPng(), first)],
      ['word/media/image2.svg', new TextEncoder().encode(embedInSvg('<svg></svg>', first))],
      ['word/media/image3.png', embedInPng(tinyPng(), second)],
      ['word/media/photo.png', tinyPng()],
    ]);
    expect(await readFigureDrawings('report.docx', docx)).toHaveLength(2);
  });

  it('finds nothing in a plain picture and leaves out data a figure does not show', async () => {
    expect(await readFigureDrawings('a.png', tinyPng())).toEqual([]);
    const payload = figurePayload({ ...corpus[0][1], sdf_fields: [{ name: 'IC50', value: 'secret-42' }] });
    expect(payload).not.toContain('secret-42');
  });

  it('keeps a PNG and a PDF valid around the added data', () => {
    const png = embedInPng(tinyPng(), 'x');
    expect(Array.from(png.slice(-8))).toEqual(Array.from(tinyPng().slice(-8)));
    const pdf = new TextDecoder().decode(embedInPdf(tinyPdf(), 'x'));
    expect(pdf).toMatch(/%chematic-draw:\S+\nstartxref\n24\n%%EOF\n$/);
  });
});
