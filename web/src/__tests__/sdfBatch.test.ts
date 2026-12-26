/** @jest-environment node */
import { convert } from '../cli/convert';
import { createSdfBatch, type SdfEngine } from '../renderer/lib/sdfBatch';
import { addMolSru } from '../renderer/lib/sru';
import * as wasmBridge from '../renderer/wasm/wasmBridge';

jest.mock('../wasm/pkg', () => jest.requireActual('../renderer/wasm/pkg-node/chem_wasm'));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
const engine: SdfEngine = {
  convertSdf: (text, to) => wasm.convert_sdf(text, to),
  parse: (record) => wasmBridge.parseMolecule(record),
  toSdf: (molecule) => addMolSru(wasm.to_sdf(molecule), molecule),
  toSmiles: (molecule) => wasm.to_canonical_smiles(molecule),
};

const record = (name: string, smiles: string, data = '') => {
  const lines = (wasm.to_mol_v2000(wasm.parse_any(smiles)) as string).trimEnd().split('\n');
  lines[0] = name;
  return `${lines.join('\n')}\n${data}$$$$\n`;
};
const polymer = record('polymer', 'CCCC', '>  <ID>\n9\n\n')
  .replace('M  END', 'M  STY  1   1 SRU\nM  SAL   1  2   2   3\nM  SMT   1 n\nM  END');

function run(sdf: string, to: 'sdf' | 'smiles', chunk = 7) {
  const batch = createSdfBatch(to, engine);
  for (let at = 0; at < sdf.length; at += chunk) batch.push(sdf.slice(at, at + chunk));
  const result = batch.finish();
  return { ...result, text: result.parts.join('') };
}

it('gives the same result however the file is cut into pieces', () => {
  const sdf = `${record('a', 'CCO')}broken\n$$$$\n$$$$\n${record('b', 'c1ccccc1', '>  <名称>\n苯\n\n')}`;
  const whole = wasm.convert_sdf(sdf, 'sdf');
  for (const chunk of [1, 13, sdf.length]) {
    const result = run(sdf, 'sdf', chunk);
    expect(result.text).toBe(whole.text);
    expect(result.errors).toEqual(whole.errors);
  }
  expect(run(sdf.replace(/\n/g, '\r\n'), 'sdf').converted).toBe(2);
});

it('numbers records across batches', () => {
  const result = run(`${record('a', 'CCO').repeat(501)}broken\n$$$$\n`, 'smiles', 4096);
  expect(result.converted).toBe(501);
  expect(result.errors.map((error) => error.record)).toEqual([502]);
});

it('keeps repeating units, in order, between other records', () => {
  const result = run(record('a', 'CCO') + polymer + record('b', 'CCN'), 'sdf');
  expect(result.warnings).toEqual([]);
  expect(result.converted).toBe(3);
  const records = result.text.split('$$$$\n').filter(Boolean);
  expect(records.map((item) => item.split('\n')[0])).toEqual(['a', 'polymer', 'b']);
  expect(records[1]).toContain('M  STY  1   1 SRU');
  expect(records[1]).toContain('>  <ID>\n9\n');
  expect(run(polymer, 'smiles').warnings).toEqual([{ record: 1, message: 'S-groups are not carried over' }]);
});

it('writes a bond as 1.5 and draws what it reads at canvas size', () => {
  const molfile = wasm.to_mol_v2000(wasm.parse_any('CCO'));
  expect(molfile).toContain('    1.5000');
  const [first, second] = wasm.parse_any(molfile).atoms;
  expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeCloseTo(40, 1);
});

it('converts on the command line as opening and saving does', () => {
  const sdf = record('a', 'C[C@H](N)O', '>  <ID>\n1\n\n') + record('b', 'C/C=C/C(=O)O');
  for (const format of ['smi', 'sdf'] as const) {
    const result = convert(sdf, format);
    expect(result.errors).toEqual([]);
    const opened = sdf.split('$$$$\n').filter(Boolean).map((text) => wasmBridge.parseMolecule(text));
    if (format === 'smi') expect(result.output.split('\n')[0]).toBe(`${wasm.to_canonical_smiles(opened[0])}\ta`);
    else expect(result.output).toContain('>  <ID>\n1\n');
  }
});
