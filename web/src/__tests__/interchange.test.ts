/**
 * @jest-environment node
 *
 * CDX, MRV, MOL2 and CXSMILES written by the editor read back as the same
 * molecules, over thousands of them.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import { exportLosses } from '../renderer/lib/exportLoss';
import { exportRxnV3000, exportReactionSmiles, exportRdf, importRxn, importReactionSmiles, rdfReactions } from '../renderer/lib/rxnExport';
import type { MoleculeDto } from '../renderer/store/types';

const CORPUS = JSON.parse(
  gunzipSync(readFileSync(join(__dirname, 'fixtures/nci-accuracy/molfiles.json.gz'))).toString(),
) as Record<'nci' | 'cage', [molfile: string, inchi: string][]>;
const MOLECULES = [...CORPUS.nci, ...CORPUS.cage];

let wasm: any;

beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../renderer/wasm/pkg-node/chem_wasm');
});

/** InChI without the layers a format cannot state. */
const without = (inchi: string, layers: RegExp) => inchi.split('/').filter((layer) => !layers.test(layer[0])).join('/');

function failures(write: (molecule: MoleculeDto) => string, layers?: RegExp): number[] {
  return MOLECULES.flatMap(([molfile, inchi], index) => {
    const back = wasm.mol_to_inchi(wasm.parse_any(write(wasm.parse_any(molfile))));
    return (layers ? without(back, layers) === without(inchi, layers) : back === inchi) ? [] : [index];
  });
}

it.each(['to_mrv', 'to_cxsmiles'])('keeps every molecule through %s', (writer) => {
  expect(failures((molecule) => wasm[writer](molecule))).toEqual([]);
}, 300_000);

it('keeps molecules through CDX', () => {
  const cdx = (molecule: MoleculeDto) => wasm.cdx_to_cdxml(wasm.cdxml_to_cdx(exportCdxml(molecule)));
  expect(failures(cdx).length).toBeLessThanOrEqual(0);
}, 300_000);

it('keeps skeleton and stereocentres through MOL2', () => {
  // MOL2 states no charges and cannot leave a double bond open.
  expect(failures((molecule) => wasm.to_mol2(molecule), /[bqp]/).length).toBeLessThanOrEqual(15);
}, 300_000);

it('reads ChemDoodle and PubChem JSON', () => {
  const chemdoodle = JSON.stringify({ m: [{ a: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0, l: 'O' }], b: [{ b: 0, e: 1 }, { b: 1, e: 2 }] }] });
  expect(wasm.to_canonical_smiles(wasm.parse_any(chemdoodle))).toBe(wasm.to_canonical_smiles(wasm.parse_any('CCO')));
  const pubchem = JSON.stringify({ PC_Compounds: [{ id: { id: { cid: 702 } }, atoms: { aid: [1, 2, 3, 4, 5, 6, 7, 8, 9], element: [8, 6, 6, 1, 1, 1, 1, 1, 1] }, bonds: { aid1: [1, 2, 1, 2, 2, 3, 3, 3], aid2: [2, 3, 4, 5, 6, 7, 8, 9], order: [1, 1, 1, 1, 1, 1, 1, 1] }, charge: 0 }] });
  expect(wasm.to_canonical_smiles(wasm.parse_any(pubchem))).toBe(wasm.to_canonical_smiles(wasm.parse_any('CCO')));
});

it('warns of what MOL2 and CDX cannot hold', () => {
  const molecule = wasm.parse_any('[13CH3][NH3+]');
  expect(exportLosses(molecule, 'mol2').map((loss) => loss.code)).toEqual(['unsupported-format', 'isotope']);
  expect(exportLosses(molecule, 'mrv')).toEqual([]);
  const drawn = { ...wasm.parse_any('CCO'), drawing: { texts: [{ id: 't', x: 0, y: 0, value: 'note' }], arrows: [{ id: 'a', x1: 0, y1: 0, x2: 10, y2: 0 }], brackets: [] } };
  expect(exportLosses(drawn, 'cdx')).toHaveLength(1);
  expect(exportLosses(drawn, 'cdxml')).toEqual([]);
});

describe('reaction files', () => {
  const read = (smiles: string): MoleculeDto => wasm.parse_any(smiles);
  const reaction = () => ({ reactants: [read('C[C@H](O)C(=O)O'), read('[13CH3]O')], products: [read('C[C@H](O)C(=O)O[13CH3]')], agents: [read('OS(=O)(=O)O')] });
  const smiles = (molecules: MoleculeDto[] | undefined) => (molecules ?? []).map((m) => wasm.to_canonical_smiles(m));
  const same = (got: ReturnType<typeof reaction>, want: ReturnType<typeof reaction>) => {
    for (const side of ['reactants', 'products', 'agents'] as const) expect(smiles(got[side])).toEqual(smiles(want[side]));
  };

  it('keeps agents and stereo through RXN V3000', () => {
    const text = exportRxnV3000(reaction(), wasm.to_mol_v3000);
    expect(text).toContain('M  V30 COUNTS 2 1 1');
    same(importRxn(text, wasm.parse_any) as ReturnType<typeof reaction>, reaction());
  });

  it('keeps agents and stereo through reaction SMILES', () => {
    same(importReactionSmiles(exportReactionSmiles(reaction(), wasm.to_canonical_smiles), wasm.parse_any) as ReturnType<typeof reaction>, reaction());
    expect(() => importReactionSmiles('CCO', wasm.parse_any)).toThrow(/reactants>agents>products/);
  });

  it('writes one RDF record for each step', () => {
    const second = { reactants: [read('CCO')], products: [read('CC=O')] };
    const records = rdfReactions(exportRdf([reaction(), second], wasm.to_mol_v3000));
    expect(records).toHaveLength(2);
    same(importRxn(records[0], wasm.parse_any) as ReturnType<typeof reaction>, reaction());
    expect(smiles(importRxn(records[1], wasm.parse_any).products)).toEqual(smiles(second.products));
  });
});
