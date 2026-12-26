/**
 * @jest-environment node
 *
 * An InChI typed or pasted into the editor keeps naming the same structure.
 */
import * as fs from 'fs';
import * as path from 'path';
import { gunzipSync } from 'zlib';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));
const corpus = JSON.parse(
  gunzipSync(fs.readFileSync(path.join(__dirname, 'fixtures/nci-accuracy/molfiles.json.gz'))).toString(),
) as Record<'nci' | 'cage', [molfile: string, inchi: string][]>;

it.each([['nci', 4990, 0.99], ['cage', 128, 1]] as const)('opens the %s InChIs as the same structures', (set, count, floor) => {
  expect(corpus[set]).toHaveLength(count);
  const changed = corpus[set].filter(([, inchi]) => {
    try {
      return wasm.mol_to_inchi(wasm.parse_any(inchi)) !== inchi;
    } catch {
      return true;
    }
  });
  console.log(`${set}: ${count - changed.length}/${count}`, changed.slice(0, 5).map(([, inchi]) => inchi));
  expect((count - changed.length) / count).toBeGreaterThanOrEqual(floor);
}, 300_000);
