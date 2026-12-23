import { importSchemeFromJSON } from '../renderer/lib/schemeExport';
import { canPreserveCdxml, captureRichCdxmlSession, cdxmlLossSummary } from '../renderer/lib/cdxmlWorkflow';
import { parseCdxmlDrawing, withCdxmlSru } from '../renderer/lib/cdxmlDrawing';
import { parseKet } from '../renderer/lib/ket';
import { validateMoleculeDocument } from '../renderer/lib/documentCommands';
import { assertFileSize, MAX_STRUCTURE_FILE_BYTES } from '../lib/fileSize';

const atom = { id: 1, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 };

describe('older reaction documents', () => {
  const load = (step: object) => importSchemeFromJSON(JSON.stringify({ scheme: { id: 'x', steps: [{ id: 's', ...step }] } }));
  const reactants = [{ atoms: [atom], bonds: [] }];

  it('refuses a coefficient that is not a number', () => {
    expect(load({ reactants, reactantCoefficients: ['</text><script/>'] })).toBeNull();
    expect(load({ reactants, reactantCoefficients: '2' })).toBeNull();
  });

  it('refuses values outside the known forms', () => {
    expect(load({ mechanismType: '",=1+1' })).toBeNull();
    expect(load({ conditions: { temperature: 5 } })).toBeNull();
  });

  it('still opens a step that omits the optional fields', () => {
    expect(load({ reactants, reactantCoefficients: [2] })?.steps[0].reactantCoefficients).toEqual([2]);
  });
});

describe('damaged CDXML is read in linear time', () => {
  const size = 100_000;
  const cases = [
    `<CDXML>${'<n '.repeat(size)}`,
    `<CDXML>${'<a'.repeat(size)}`,
    `<CDXML>${'<!--'.repeat(size)}`,
    `<CDXML>${'<![CDATA['.repeat(size)}`,
    `<CDXML>${'<t >'.repeat(size)}`,
    `<CDXML>${'<objecttag >'.repeat(size)}`,
    `<CDXML><t p="0 0">${'<s >'.repeat(size)}</t>`,
    `<CDXML>${'<fragment>'.repeat(size / 5)}${'</fragment>'.repeat(size / 5)}`,
  ];

  // Quadratic scanning took several seconds for each of these.
  it.each(cases)('case %#', (source) => {
    const molecule = { atoms: [atom], bonds: [] };
    const started = performance.now();
    cdxmlLossSummary(source, 'en');
    parseCdxmlDrawing(source);
    canPreserveCdxml(molecule, 'a.cdxml', captureRichCdxmlSession(source, 'a.cdxml', { atoms: [], bonds: [] }));
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('KET values', () => {
  const ket = (value: object) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [value], bonds: [] } });

  it.each([
    { label: 'C', location: ['x', 0] },
    { label: 'C', charge: 'q' },
    { label: 'C', isotope: '<b>' },
    { label: 'constructor' },
  ])('refuses %j', (value) => {
    expect(() => parseKet(ket(value))).toThrow();
  });
});

test('files over the limit are refused', () => {
  expect(() => assertFileSize({ size: MAX_STRUCTURE_FILE_BYTES + 1 } as Blob)).toThrow('too large');
  expect(() => assertFileSize({ size: 10 } as Blob)).not.toThrow();
});

describe('repeating units', () => {
  const atom = { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 };

  it('refuses a label that would add lines to a saved file', () => {
    const sru = [{ id: 'sru-1', atoms: [0], label: 'n\nM  END', connect: 'ht' as const }];
    expect(validateMoleculeDocument({ atoms: [atom], bonds: [], sru })).toEqual(['Repeating units are invalid']);
  });

  it('reads unclosed CDXML groups in linear time', () => {
    const start = performance.now();
    withCdxmlSru('<bracketedgroup BracketUsage="SRU">'.repeat(20_000) + '<n '.repeat(20_000), { atoms: [atom] });
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
