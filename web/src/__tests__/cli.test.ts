/** @jest-environment node */
import { convert, splitRecords } from '../cli/convert';
import { handleLine } from '../cli/mcp';

jest.mock('../wasm/pkg', () => jest.requireActual('../renderer/wasm/pkg-node/chem_wasm'));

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
    expect(convert('CCO', 'svg', { style: 'acs' }).output).toContain('<svg');
    expect(convert('CCO', 'tsv').output.split('\n')[1]).toContain('C2H6O');
    expect(() => convert('', 'smi')).toThrow('no structure');
    expect(() => convert('C\nN\n', 'svg', { inputName: 'a.smi' })).toThrow('one structure');
  });

  it('serves the converter over MCP', () => {
    expect(call('initialize', { protocolVersion: '2025-06-18' }).result.serverInfo.name).toBe('chematic-draw');
    expect(call('ping').result).toEqual({});
    expect(call('tools/list').result.tools).toHaveLength(2);
    expect(call('tools/call', { name: 'convert_structure', arguments: { input: 'OCC', format: 'smi' } }).result.content[0].text).toContain('C(C)O');
    expect(call('tools/call', { name: 'describe_structure', arguments: { input: 'OCC' } }).result.content[0].text).toContain('C2H6O');
    for (const params of [{ name: 'convert_structure', arguments: { input: 'C', format: 'pdf' } }, { name: 'nope', arguments: { input: 'C' } }, { name: 'describe_structure', arguments: {} }, { name: 'describe_structure', arguments: { input: 'C(' } }]) {
      expect(call('tools/call', params).result.isError).toBe(true);
    }
    expect(call('resources/list').error.code).toBe(-32601);
    expect(handleLine('{"jsonrpc":"2.0","method":"notifications/initialized"}', '1')).toBeNull();
    expect(JSON.parse(handleLine('nonsense', '1')!).error.code).toBe(-32700);
  });
});
