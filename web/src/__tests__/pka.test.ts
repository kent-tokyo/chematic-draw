/**
 * @jest-environment node
 *
 * pKa estimates against textbook values in water at 25 °C.
 */
import * as path from 'path';
import reference from './fixtures/pka-reference.json';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));
const sites = (smiles: string) => wasm.predict_pka(wasm.parse_any(smiles)) as { pka: number; acid: boolean; group: string }[];

it('keeps its mean error over 30 compounds', () => {
  const errors = (reference as [string, string, number, string][]).map(([name, smiles, value, type]) => {
    const found = sites(smiles).filter((site) => site.acid === (type === 'acid')).map((site) => site.pka);
    if (!found.length) throw new Error(`no ${type} site in ${name}`);
    return Math.abs((type === 'acid' ? Math.min(...found) : Math.max(...found)) - value);
  });
  const mean = errors.reduce((sum, error) => sum + error, 0) / errors.length;
  console.info(`pKa: mean error ${mean.toFixed(2)}, within 1 unit ${errors.filter((e) => e <= 1).length}/${errors.length}`);
  expect(mean).toBeLessThan(0.85);
});

it('does not take a nitro or sulfonamide nitrogen for a basic amine', () => {
  expect(sites('O=[N+]([O-])c1ccccc1')).toEqual([]);
  expect(sites('NS(=O)(=O)c1ccccc1')).toMatchObject([{ acid: true, group: 'sulfonamide' }]);
});
