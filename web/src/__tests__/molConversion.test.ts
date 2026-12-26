/**
 * @jest-environment node
 *
 * MOL and SDF conversion: nothing RDKit sees is lost, over thousands of
 * molecules, and the conversions that skip the editor give the same files.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';

const CORPUS = JSON.parse(
  gunzipSync(readFileSync(join(__dirname, 'fixtures/nci-accuracy/molfiles.json.gz'))).toString(),
) as Record<'nci' | 'cage', [molfile: string, inchi: string][]>;

let wasm: any;

beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../renderer/wasm/pkg-node/chem_wasm');
});

it.each([['nci', 4990], ['cage', 128]] as const)(
  'keeps every %s molecule through MOL V2000',
  (name, size) => {
    const molecules = CORPUS[name];
    expect(molecules).toHaveLength(size);
    const wrong = molecules.flatMap(([molfile, inchi], index) =>
      wasm.mol_to_inchi(wasm.parse_any(wasm.convert_text(molfile, 'mol'))) === inchi ? [] : [index]);
    expect(wrong).toEqual([]);
  },
  120_000,
);

it.each([
  ['mol', 'to_mol_v2000'],
  ['mol-v3000', 'to_mol_v3000'],
  ['sdf', 'to_sdf'],
  ['smiles', 'to_canonical_smiles'],
])('converts to %s as opening and saving does', (format, save) => {
  const inputs = [...CORPUS.nci.slice(0, 300), ...CORPUS.cage].map(([molfile]) => molfile);
  inputs.push('C/C=C/C(=O)O', 'C[C@H](N)C(=O)O', 'CC=CC');
  for (const input of inputs) expect(wasm.convert_text(input, format)).toBe(wasm[save](wasm.parse_any(input)));
});

describe('a whole SDF file', () => {
  const record = (name: string, smiles: string, data = '') => {
    const molfile = (wasm.to_mol_v2000(wasm.parse_any(smiles)) as string).split('\n');
    molfile[0] = name;
    return `${molfile.join('\n').trimEnd()}\n${data}$$$$\n`;
  };

  it('keeps names and data items and reports what it cannot read', () => {
    const sdf = record('ethanol', 'CCO', '>  <ID>\n7\n\n') + 'broken\nnot a molfile\n$$$$\n' + record('', 'C[C@H](N)O');
    const result = wasm.convert_sdf(sdf, 'sdf');
    expect(result.converted).toBe(2);
    expect(result.errors).toEqual([{ record: 2, message: 'no "M  END" line' }]);
    expect(result.text.startsWith('ethanol\n')).toBe(true);
    expect(result.text).toContain('M  END\n>  <ID>\n7\n\n$$$$\n');
    expect(result.text.match(/^\$\$\$\$$/gm)).toHaveLength(2);

    const smiles = wasm.convert_sdf(result.text, 'smiles').text.trimEnd().split('\n');
    expect(smiles).toHaveLength(2);
    expect(smiles[0]).toMatch(/\tethanol$/);
    expect(smiles[1]).toContain('@');
  });

  it('reads Windows line endings', () => {
    const sdf = record('a', 'CCO').replace(/\n/g, '\r\n').repeat(3);
    expect(wasm.convert_sdf(sdf, 'smiles').converted).toBe(3);
  });

  it('warns that S-groups are dropped, and refuses other formats', () => {
    const sdf = record('p', 'CCO').replace('M  END', 'M  STY  1   1 SRU\nM  END');
    expect(wasm.convert_sdf(sdf, 'sdf').warnings).toEqual([{ record: 1, message: 'S-groups are not carried over' }]);
    expect(() => wasm.convert_sdf(sdf, 'cml')).toThrow();
  });

  const v3000 = (name: string, smiles: string, data = '') => {
    const molfile = (wasm.to_mol_v3000(wasm.parse_any(smiles)) as string).split('\n');
    molfile[0] = name;
    return `${molfile.join('\n').trimEnd()}\n${data}$$$$\n`;
  };

  it.each(['CCO', 'c1ccccc1', 'C[C@H](O)C(=O)O'])('converts a V3000 record of %s with data items', (smiles) => {
    const data = '>  <ID>\n7\n\n>  <名称>\n乙醇 V3000\nsecond line\n\n';
    const sdf = v3000('a', smiles, data);
    for (const format of ['sdf', 'smiles']) expect(wasm.convert_sdf(sdf, format).errors).toEqual([]);
    expect(wasm.convert_sdf(sdf, 'sdf').text).toContain(`M  END\n${data}$$$$\n`);
    // Opening the file, and a record without its `$$$$` line, read the same structure.
    const expected = wasm.to_canonical_smiles(wasm.parse_any(smiles));
    for (const input of [sdf, sdf.replace('$$$$\n', ''), sdf.replace(/\n/g, '\r\n')]) {
      expect(wasm.to_canonical_smiles(wasm.parse_any(input))).toBe(expected);
    }
  });

  it('reads V2000 and V3000 records of one file', () => {
    const sdf = record('a', 'CCO', '>  <note>\nV3000\n\n') + v3000('b', 'CCN', '>  <ID>\n2\n\n');
    const result = wasm.convert_sdf(sdf, 'smiles');
    expect(result.errors).toEqual([]);
    expect(result.converted).toBe(2);
  });

  it('counts empty records when it names a position', () => {
    const result = wasm.convert_sdf(`${record('a', 'CCO')}$$$$\nbroken\n$$$$\n`, 'smiles');
    expect(result.errors.map((error: { record: number }) => error.record)).toEqual([2, 3]);
    expect(result.converted).toBe(1);
  });

  it('warns that V3000 S-groups are dropped', () => {
    const sdf = v3000('p', 'CCO').replace('COUNTS 3 2 0', 'COUNTS 3 2 1').replace('M  V30 END CTAB', 'M  V30 BEGIN SGROUP\nM  V30 1 SRU 1 ATOMS=(1 1)\nM  V30 END SGROUP\nM  V30 END CTAB');
    expect(wasm.convert_sdf(sdf, 'sdf').warnings).toEqual([{ record: 1, message: 'S-groups are not carried over' }]);
  });
});
