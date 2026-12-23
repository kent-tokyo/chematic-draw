/**
 * @jest-environment node
 *
 * ChemDraw binary files from Ketcher's test data open with their structures.
 */
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
const corpus = JSON.parse(gunzipSync(readFileSync(`${__dirname}/fixtures/ketcher/cdx-corpus.json.gz`)).toString()) as Record<string, string>;

it('opens every CDX file that has atoms', () => {
  const failed: string[] = [];
  for (const [name, data] of Object.entries(corpus)) {
    try {
      const cdxml: string = wasm.cdx_to_cdxml(Buffer.from(data, 'base64'));
      // Files that only hold pictures have no structure to open.
      if (/<n[ >]/.test(cdxml)) wasm.parse_any(cdxml);
    } catch (error) {
      failed.push(`${name}: ${String(error)}`);
    }
  }
  expect(failed).toEqual([]);
});

it('refuses a file that is not CDX', () => {
  expect(() => wasm.cdx_to_cdxml(Buffer.from('not a cdx file'))).toThrow(/CDX read failed/);
});
