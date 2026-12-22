/**
 * @jest-environment node
 *
 * SDF data fields survive parse -> write with the real WASM core.
 */
import { parseSdfFields, withSdfFields } from '../renderer/lib/sdfData';
import { exportLosses } from '../renderer/lib/exportLoss';
import type { MoleculeDto } from '@chematic/contract';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require('../renderer/wasm/pkg-node/chem_wasm');

const data = '>  <ID>\r\nCPD-001\r\n\r\n> 25 <NOTE> (batch 2)\r\nline one\r\n> not a header\r\n\r\n>  <EMPTY>\r\n\r\n$$$$\r\n>  <NEXT>\r\nother record\r\n\r\n';
const fields = [{ name: 'ID', value: 'CPD-001' }, { name: 'NOTE', value: 'line one\n> not a header' }, { name: 'EMPTY', value: '' }];

test('fields of the first record are kept through an SDF save and reopen', () => {
  const sdf = wasm.to_sdf(wasm.parse_any('CCO')) as string;
  const source = sdf.replace('$$$$', () => data);
  expect(parseSdfFields(source)).toEqual(fields);
  const record = source.slice(0, source.indexOf('>  <NEXT>'));
  const molecule = wasm.parse_any(record) as MoleculeDto;
  expect(molecule.atoms).toHaveLength(3);
  const saved = withSdfFields(wasm.to_sdf({ ...molecule, sdf_fields: fields }), fields);
  expect(parseSdfFields(saved)).toEqual(fields);
  expect(saved.match(/\$\$\$\$/g)).toHaveLength(1);
  expect((wasm.parse_any(saved) as MoleculeDto).atoms).toHaveLength(3);
});

test('text without data fields stays unchanged and other formats report the loss', () => {
  const sdf = wasm.to_sdf(wasm.parse_any('CCO')) as string;
  expect(parseSdfFields(sdf)).toEqual([]);
  expect(parseSdfFields('CCO')).toEqual([]);
  expect(withSdfFields(sdf, undefined)).toBe(sdf);
  const molecule = { ...(wasm.parse_any('CCO') as MoleculeDto), sdf_fields: fields };
  expect(exportLosses(molecule, 'sdf')).toEqual([]);
  expect(exportLosses(molecule, 'cdxml').map((loss) => loss.code)).toEqual(['sdf-data']);
});
