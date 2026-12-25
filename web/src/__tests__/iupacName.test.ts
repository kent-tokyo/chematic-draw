/**
 * @jest-environment node
 *
 * Structure-to-name works for rings drawn or loaded as Kekulé structures.
 *
 * chematic's iupac::name recognises aromatic rings only. Drawn rings, MOL
 * files and CDXML reach the app as alternating single/double bonds, so up
 * to v1.0.16 benzene, pyridine and every substituted arene came back with an
 * empty name (7 of a 30-molecule set named; 13 with aromaticity perceived
 * first). Upstream: kent-tokyo/chematic#1907.
 */
let wasm: any;
let names: any;

beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../renderer/wasm/pkg-node/chem_wasm');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  names = require('../renderer/wasm/names-node');
});

function nameOf(smiles: string): string {
  const parsed = wasm.parse_any(smiles);
  return names.smiles_to_name(wasm.to_canonical_smiles(parsed.molecule ?? parsed));
}

describe('iupac_name on Kekulé input', () => {
  it.each([
    ['C1=CC=CC=C1', 'benzene'],
    ['CC1=CC=CC=C1', 'toluene'],
    ['OC1=CC=CC=C1', 'phenol'],
    ['C1=CC=NC=C1', 'pyridine'],
    ['OC(=O)C1=CC=CC=C1', 'benzoic acid'],
  ])('names %s as %s', (smiles, expected) => {
    expect(nameOf(smiles)).toBe(expected);
  });

  it('still names aliphatic molecules', () => {
    expect(nameOf('CCO')).toBe('ethanol');
  });
});
