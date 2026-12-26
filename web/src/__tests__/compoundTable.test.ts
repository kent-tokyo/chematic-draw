/**
 * @jest-environment node
 *
 * The compound table: reading SDF, CSV and SMILES, properties, substructure
 * filter, sorting and export.
 */
import * as path from 'path';
import { describeCompounds, matchCompounds, renderCompounds, type CompoundEngine } from '../renderer/lib/compoundAnalysis';
import { readCompounds, sortRows, toCsv, toSdfList, toSmilesList } from '../renderer/lib/compoundTable';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));
const engine: CompoundEngine = {
  parse: (text) => wasm.parse_any(text),
  properties: (molecule) => wasm.get_properties(molecule),
  smiles: (molecule) => wasm.to_canonical_smiles(molecule),
  match: (molecule, smarts) => wasm.smarts_search(molecule, smarts),
  svg: (molecule) => wasm.to_svg(molecule),
  molfile: (molecule) => wasm.to_sdf(molecule),
};

const record = (smiles: string, name: string, data: string) => {
  const lines = (wasm.to_sdf(wasm.parse_any(smiles)) as string).split('\n');
  const end = lines.findIndex((line) => line.startsWith('M  END'));
  return `${[name, ...lines.slice(1, end + 1)].join('\n')}\n${data}$$$$\n`;
};
const sdf = record('CCO', 'ethanol', '>  <pIC50>\n5.2\n\n>  <Note>\nline one\nline two\n\n')
  + record('c1ccccc1O', 'phenol', '>  <pIC50>\n7\n\n')
  + record('CCCCCC', 'hexane', '');

describe('compound files', () => {
  it('reads SDF with every data item', () => {
    const file = readCompounds('set.sdf', sdf);
    expect(file.rows.map((row) => row.name)).toEqual(['ethanol', 'phenol', 'hexane']);
    expect(file.columns).toEqual(['pIC50', 'Note']);
    expect(file.rows[0].fields.get('Note')).toBe('line one\nline two');
    expect(describeCompounds(file.rows, engine).map((facts) => facts.formula)).toEqual(['C2H6O', 'C6H6O', 'C6H14']);
  });

  it('writes SDF back byte for byte', () => {
    expect(toSdfList(readCompounds('set.sdf', sdf).rows, new Map())).toBe(sdf);
  });

  it('reads CSV with quoted cells and keeps the columns through CSV and SDF', () => {
    const file = readCompounds('set.csv', '\uFEFFName,SMILES,Comment,pIC50\r\n"a, b",CCO,"say ""x""\nnext",5\r\nbad,not a smiles,,\r\n');
    expect(file.columns).toEqual(['Comment', 'pIC50']);
    expect(file.rows[0]).toMatchObject({ name: 'a, b', structure: 'CCO' });
    const facts = new Map(describeCompounds(file.rows, engine).map((value, i) => [file.rows[i].id, value]));
    expect(facts.get(2)?.error).toBeDefined();
    const again = readCompounds('again.csv', toCsv(file, file.rows, facts));
    expect(again.rows[0].fields.get('Comment')).toBe('say "x"\nnext');
    expect(again.rows[0].fields.get('MW')).toBe('46.07');
    const molfiles = renderCompounds(file.rows, 'molfile', engine);
    const written = readCompounds('out.sdf', toSdfList(file.rows, new Map(molfiles.map((text, i) => [i + 1, text]))));
    expect(written.rows).toHaveLength(1);
    expect(written.rows[0].name).toBe('a, b');
    expect([...written.rows[0].fields]).toEqual([['Comment', 'say "x"\nnext'], ['pIC50', '5']]);
  });

  it('reads a SMILES list and writes it back', () => {
    const file = readCompounds('set.smi', 'SMILES name\nCCO ethyl alcohol\n\nc1ccccc1\n');
    expect(file.rows.map((row) => [row.structure, row.name])).toEqual([['CCO', 'ethyl alcohol'], ['c1ccccc1', '']]);
    expect(toSmilesList(file.rows, new Map())).toBe('CCO\tethyl alcohol\nc1ccccc1\n');
  });

  it('asks for a SMILES column in CSV', () => {
    expect(() => readCompounds('set.csv', 'a,b\n1,2\n')).toThrow('SMILES');
  });

  it('filters by substructure and rejects a pattern it cannot read', () => {
    const { rows } = readCompounds('set.sdf', sdf);
    expect(matchCompounds(rows, '[OX2H]', engine)).toEqual([true, true, false]);
    expect(matchCompounds(rows, 'c1ccccc1', engine)).toEqual([false, true, false]);
    expect(() => matchCompounds(rows, '[[[', engine)).toThrow();
  });

  it('sorts numbers as numbers with empty cells last both ways', () => {
    const { rows } = readCompounds('set.sdf', sdf);
    const by = (descending: boolean) => sortRows(rows, new Map(), { kind: 'field', name: 'pIC50' }, descending).map((row) => row.name);
    expect(by(false)).toEqual(['ethanol', 'phenol', 'hexane']);
    expect(by(true)).toEqual(['phenol', 'ethanol', 'hexane']);
  });

  it('opens 10,000 records within 5 s and loses no data item', () => {
    const one = record('CC(=O)Oc1ccccc1C(=O)O', 'aspirin', '>  <A>\n1\n\n>  <B>\ntwo\n\n');
    const text = one.repeat(10_000);
    const started = performance.now();
    const file = readCompounds('big.sdf', text);
    const took = performance.now() - started;
    console.info(`10,000 records (${(text.length / 1e6).toFixed(1)} MB) read in ${took.toFixed(0)} ms`);
    expect(took).toBeLessThan(5000);
    expect(file.rows).toHaveLength(10_000);
    expect(file.rows.every((row) => row.fields.get('A') === '1' && row.fields.get('B') === 'two')).toBe(true);
    const some = performance.now();
    describeCompounds(file.rows.slice(0, 500), engine);
    console.info(`properties of 500 in ${(performance.now() - some).toFixed(0)} ms`);
  });
});
