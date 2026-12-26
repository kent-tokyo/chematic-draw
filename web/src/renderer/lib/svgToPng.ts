const MAX_PIXELS = 200_000_000;

/** The depiction SVG without the white rectangle drawn behind it. */
export function withoutBackground(svgText: string): string {
  return svgText.replace(/<rect\b[^>]*\bfill="(?:white|#fff|#ffffff)"[^>]*\/>/i, '');
}

/**
 * Rasterizes an SVG string to the bytes of a PNG file. Renders the clean WASM `to_svg`
 * output, not a screenshot of the live interactive canvas — the same source
 * the SVG export already uses, so SVG/PNG exports stay visually identical.
 *
 * `transparent` leaves out the white background.
 *
 * `dpi` sets the output resolution: the SVG's CSS pixels are 1/96 inch, so
 * 300 dpi rasterizes at 3.125x and records 300 dpi in the PNG `pHYs` chunk so
 * Word, PowerPoint and journal submission systems size the image correctly.
 *
 * Uses a `data:` URI rather than `URL.createObjectURL` for the source image:
 * this app's CSP is `img-src 'self' data:`, which does not allow `blob:` —
 * a blob URL here fails silently (image never loads) under that policy.
 */
export function svgToPngBytes(svgText: string, dpi = 96, transparent = false): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const svgBytes = new TextEncoder().encode(transparent ? withoutBackground(svgText) : svgText);
    let binary = '';
    svgBytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    const dataUri = `data:image/svg+xml;base64,${btoa(binary)}`;
    const scale = Math.max(0.25, Math.min(12.5, dpi / 96));

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const cssWidth = img.naturalWidth || 800;
      const cssHeight = img.naturalHeight || 600;
      canvas.width = Math.round(cssWidth * scale);
      canvas.height = Math.round(cssHeight * scale);
      // Browsers return an empty image above their canvas limit.
      if (canvas.width * canvas.height > MAX_PIXELS) {
        reject(new Error(`The image would be ${canvas.width} × ${canvas.height} pixels; choose a lower resolution`));
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D context unavailable'));
        return;
      }
      if (!transparent) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      // toBlob encodes without holding the main thread and without a base64 copy.
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('Failed to encode PNG'));
          return;
        }
        blob.arrayBuffer().then((buffer) => resolve(setPngDpi(new Uint8Array(buffer), dpi)), reject);
      }, 'image/png');
    };
    img.onerror = () => reject(new Error('Failed to rasterize SVG'));
    img.src = dataUri;
  });
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** `svgToPngBytes` as base64 (no `data:` prefix), for `fileWriteBinary`. */
export async function svgToPngBase64(svgText: string, dpi = 96, transparent = false): Promise<string> {
  return toBase64(await svgToPngBytes(svgText, dpi, transparent));
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Insert (or replace) the PNG `pHYs` chunk so the file declares `dpi`.
 * A buffer that is not a PNG is returned unchanged.
 */
function setPngDpi(png: Uint8Array<ArrayBuffer>, dpi: number): Uint8Array<ArrayBuffer> {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.length < 33 || signature.some((byte, i) => png[i] !== byte)) return png;

  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const chunks: Uint8Array[] = [png.subarray(0, 8)];
  let offset = 8;
  let inserted = false;
  const ppm = Math.round(dpi / 0.0254);
  const phys = new Uint8Array(21);
  const physView = new DataView(phys.buffer);
  physView.setUint32(0, 9);
  phys.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  physView.setUint32(8, ppm);
  physView.setUint32(12, ppm);
  phys[16] = 1; // unit: metre
  physView.setUint32(17, crc32(phys.subarray(4, 17)));

  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    const end = offset + 12 + length;
    if (type !== 'pHYs') chunks.push(png.subarray(offset, end));
    if (type === 'IHDR' && !inserted) {
      chunks.push(phys);
      inserted = true;
    }
    offset = end;
  }

  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let position = 0;
  for (const chunk of chunks) {
    out.set(chunk, position);
    position += chunk.length;
  }
  return out;
}

/** `setPngDpi` on base64 without a `data:` prefix. */
export function withPngDpi(base64: string, dpi: number): string {
  const raw = atob(base64);
  const png = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) png[i] = raw.charCodeAt(i);
  const out = setPngDpi(png, dpi);
  return out === png ? base64 : toBase64(out);
}
