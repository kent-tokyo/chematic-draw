import { withPngDpi } from '../../../web/src/renderer/lib/svgToPng';

// 1x1 transparent PNG (IHDR, IDAT, IEND), base64.
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function chunks(base64: string): Array<{ type: string; data: Uint8Array }> {
  const bytes = Uint8Array.from(Buffer.from(base64, 'base64'));
  const view = new DataView(bytes.buffer);
  const out: Array<{ type: string; data: Uint8Array }> = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    out.push({ type: Buffer.from(bytes.subarray(offset + 4, offset + 8)).toString('ascii'), data: bytes.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  return out;
}

describe('withPngDpi', () => {
  it('writes a pHYs chunk right after IHDR with the requested resolution', () => {
    const result = chunks(withPngDpi(ONE_PIXEL_PNG, 300));
    expect(result.map((chunk) => chunk.type)).toEqual(['IHDR', 'pHYs', 'IDAT', 'IEND']);
    const phys = new DataView(result[1].data.buffer, result[1].data.byteOffset, 9);
    expect(phys.getUint32(0)).toBe(11811); // 300 dpi in pixels per metre
    expect(phys.getUint32(4)).toBe(11811);
    expect(phys.getUint8(8)).toBe(1);
  });

  it('replaces an existing pHYs chunk instead of duplicating it', () => {
    const twice = chunks(withPngDpi(withPngDpi(ONE_PIXEL_PNG, 150), 600));
    expect(twice.filter((chunk) => chunk.type === 'pHYs')).toHaveLength(1);
    expect(new DataView(twice[1].data.buffer, twice[1].data.byteOffset, 4).getUint32(0)).toBe(23622);
  });

  it('leaves non-PNG data unchanged', () => {
    expect(withPngDpi(Buffer.from('not a png at all, just some text here').toString('base64'), 300))
      .toBe(Buffer.from('not a png at all, just some text here').toString('base64'));
  });
});
