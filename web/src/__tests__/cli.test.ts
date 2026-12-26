/** @jest-environment node */
import { convert, splitRecords } from '../cli/convert';
import { handleLine } from '../cli/mcp';
import { search } from '../cli/tools';

jest.mock('../wasm/pkg', () => jest.requireActual('../renderer/wasm/pkg-node/chem_wasm'));
// jest.config maps the three name modules to one stand-in, so one mock serves all.
jest.mock('../wasm/names/names_wasm', () => {
  const rules = jest.requireActual('../renderer/wasm/names-node/names_wasm');
  const tables = ['names-en-node/names_en', 'names-cjk-node/names_cjk'].map((path) => jest.requireActual(`../renderer/wasm/${path}`));
  return {
    ...rules,
    lookup_name: (name: string) => tables.map((table) => table.lookup_name(name)).find((found) => found !== '[]') ?? '[]',
  };
});

const call = (method: string, params?: object) => JSON.parse(handleLine(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), '1.0.0')!);

describe('command line conversion', () => {
  it('converts a SMILES list to SDF and back with the names', () => {
    const sdf = convert('CCO ethanol\n# comment\nc1ccccc1 benzene\n', 'sdf', { inputName: 'a.smi' });
    expect([sdf.converted, sdf.errors]).toEqual([2, []]);
    expect(splitRecords(sdf.output).map((record) => record.name)).toEqual(['ethanol', 'benzene']);
    expect(convert(sdf.output, 'smi').output).toBe('C(C)O\tethanol\nc1ccccc1\tbenzene\n');
  });

  it('keeps SDF data items and reports the records it cannot read', () => {
    const one = convert('CCO\n', 'sdf', { inputName: 'a.smi' }).output.replace('$$$$', () => '>  <ID>\n7\n\n$$$$');
    const result = convert(`${one}C(\n$$$$\n`, 'sdf');
    expect(result.output).toContain('>  <ID>\n7\n');
    expect(result.converted).toBe(1);
    expect(result.errors[0]).toMatch(/^Record 2: /);
  });

  it('writes the other formats', () => {
    expect(convert('CCO', 'mol').output).toContain('V2000');
    expect(convert('CCO', 'mol3000').output).toContain('V3000');
    expect(convert('CCO', 'cml').output).toContain('<molecule');
    expect(convert('PEPTIDE1{A.[dC]}$$$$', 'helm').output).toBe('PEPTIDE1{A.[dC]}$$$$V2.0\n');
    expect(convert('CCO', 'svg', { style: 'acs' }).output).toContain('<svg');
    expect(convert('CCO', 'tsv').output.split('\n')[1]).toContain('C2H6O');
    expect(() => convert('', 'smi')).toThrow('no structure');
    expect(() => convert('C\nN\n', 'svg', { inputName: 'a.smi' })).toThrow('one structure');
  });

  it('serves the converter over MCP', () => {
    expect(call('initialize', { protocolVersion: '2025-06-18' }).result.serverInfo.name).toBe('chematic-draw');
    expect(call('ping').result).toEqual({});
    expect(call('tools/list').result.tools).toHaveLength(10);
    expect(call('tools/call', { name: 'convert_structure', arguments: { input: 'OCC', format: 'smi' } }).result.content[0].text).toContain('C(C)O');
    expect(call('tools/call', { name: 'describe_structure', arguments: { input: 'OCC' } }).result.content[0].text).toContain('C2H6O');
    for (const params of [{ name: 'convert_structure', arguments: { input: 'C', format: 'pdf' } }, { name: 'nope', arguments: { input: 'C' } }, { name: 'describe_structure', arguments: {} }, { name: 'describe_structure', arguments: { input: 'C(' } }]) {
      expect(call('tools/call', params).result.isError).toBe(true);
    }
    expect(call('resources/list').error.code).toBe(-32601);
    expect(handleLine('{"jsonrpc":"2.0","method":"notifications/initialized"}', '1')).toBeNull();
    expect(JSON.parse(handleLine('nonsense', '1')!).error.code).toBe(-32700);
  });

  it('edits a structure over MCP, keeping the ids in json', () => {
    const run = (args: object) => call('tools/call', { name: 'edit_structure', arguments: args }).result as { isError?: boolean; content: [{ text: string }] };
    const benzene = call('tools/call', { name: 'convert_structure', arguments: { input: 'c1ccccc1', format: 'json' } }).result.content[0].text as string;
    const atomId = JSON.parse(benzene).atoms[0].id as number;
    const anisole = run({ input: benzene, edits: [{ type: 'grow', atomId, element: 'O' }, { type: 'set-label', atomId: 6, text: 'OMe' }] });
    expect(JSON.parse(anisole.content[0].text).atoms).toHaveLength(8);
    const bromo = run({ input: anisole.content[0].text, edits: [{ type: 'grow', atomId: 3, element: 'Br' }], format: 'smi' });
    expect(JSON.parse(call('tools/call', { name: 'compare_structures', arguments: { first: bromo.content[0].text.trim(), second: 'COc1ccc(Br)cc1' } }).result.content[0].text).same_inchi).toBe(true);
    // An impossible valence is written, and said.
    expect(run({ input: 'C', edits: [1, 2, 3, 4, 5].map(() => ({ type: 'grow', atomId: 0 })) }).content[0].text).toMatch(/valence/i);
    for (const args of [{ input: 'C' }, { input: 'C', edits: [{ type: 'melt' }] }, { input: 'C', edits: [], format: 'tsv' }, { input: 'C\nN', edits: [] }, { input: '{"atoms":[{}],"bonds":[]}', edits: [] }]) {
      expect(run(args).isError).toBe(true);
    }
  });

  it('answers questions about structures over MCP', () => {
    const answer = (name: string, args: object) => call('tools/call', { name, arguments: args }).result.content[0].text as string;
    const list = 'CCO ethanol\nc1ccccc1O phenol\n';
    const sdf = answer('convert_structure', { input: 'CCO', format: 'sdf' });
    expect(answer('convert_sdf', { input: sdf, format: 'smi' })).toContain('C(C)O');
    expect(call('tools/call', { name: 'convert_sdf', arguments: { input: sdf, format: 'svg' } }).result.isError).toBe(true);
    expect(JSON.parse(answer('validate_structure', { input: 'CCO' }))[0]).toMatchObject({ valid: true });
    expect(JSON.parse(answer('validate_structure', { input: 'C(' }))[0]).toMatchObject({ valid: false });
    expect(answer('name_structure', { input: 'CCO' })).toContain('ethanol');
    expect(answer('resolve_name', { name: 'aspirin' })).toContain('C');
    expect(answer('resolve_name', { name: 'アスピリン' })).toContain('C');
    expect(answer('resolve_name', { name: 'qwzx' })).toBe('Nothing found');
    expect(JSON.parse(answer('compare_structures', { first: 'OCC', second: 'CCO' }))).toMatchObject({ same_inchi: true, tanimoto: 1 });
    expect(JSON.parse(answer('compare_structures', { first: 'CCN', second: 'CCO' })).same_inchi).toBe(false);
    expect(JSON.parse(answer('search_substructure', { input: sdf, smarts: '[OH]' })).matches).toHaveLength(1);
    expect(search(list, 'c1ccccc1', 'a.smi').output).toContain('phenol');
    expect(search(list, '[N]', 'a.smi').ok).toBe(false);
    expect(call('tools/call', { name: 'search_substructure', arguments: { input: 'CCO', smarts: '[' } }).result.isError).toBe(true);
    expect(JSON.parse(answer('check_roundtrip', { input: 'N[C@@H](C)C(=O)O' })).failures).toEqual([]);
    expect(call('tools/call', { name: 'compare_structures', arguments: { first: 'C' } }).result.isError).toBe(true);
  });
});
