/**
 * @jest-environment node
 */
import { preferSingleCompounds, pubchemStructures } from '../renderer/lib/nameLookup';

let names: any;
let english: any;
let chem: any;
beforeAll(() => {
  /* eslint-disable @typescript-eslint/no-require-imports -- the generated nodejs builds are CommonJS */
  names = require('../renderer/wasm/names-cjk-node');
  english = require('../renderer/wasm/names-en-node');
  chem = require('../renderer/wasm/pkg-node');
  /* eslint-enable @typescript-eslint/no-require-imports */
});

/** Everyday names with their structures, written independently of the table. */
const COMMON: Array<[string, string]> = [
  ['水', 'O'],
  ['メタノール', 'CO'],
  ['エタノール', 'CCO'],
  ['2-プロパノール', 'CC(C)O'],
  ['アセトン', 'CC(C)=O'],
  ['酢酸', 'CC(=O)O'],
  ['ギ酸', 'OC=O'],
  ['酢酸エチル', 'CCOC(C)=O'],
  ['ジエチルエーテル', 'CCOCC'],
  ['テトラヒドロフラン', 'C1CCOC1'],
  ['ベンゼン', 'c1ccccc1'],
  ['トルエン', 'Cc1ccccc1'],
  ['ヘキサン', 'CCCCCC'],
  ['シクロヘキサン', 'C1CCCCC1'],
  ['クロロホルム', 'ClC(Cl)Cl'],
  ['ジクロロメタン', 'ClCCl'],
  ['アセトニトリル', 'CC#N'],
  ['ジメチルスルホキシド', 'CS(C)=O'],
  ['ピリジン', 'c1ccncc1'],
  ['トリエチルアミン', 'CCN(CC)CC'],
  ['アニリン', 'Nc1ccccc1'],
  ['フェノール', 'Oc1ccccc1'],
  ['安息香酸', 'OC(=O)c1ccccc1'],
  ['ベンズアルデヒド', 'O=Cc1ccccc1'],
  ['サリチル酸', 'OC(=O)c1ccccc1O'],
  ['アスピリン', 'CC(=O)Oc1ccccc1C(=O)O'],
  ['アセトアミノフェン', 'CC(=O)Nc1ccc(O)cc1'],
  ['イブプロフェン', 'CC(C)Cc1ccc(cc1)C(C)C(=O)O'],
  ['カフェイン', 'Cn1cnc2c1c(=O)n(C)c(=O)n2C'],
  ['ニコチン', 'CN1CCCC1c1cccnc1'],
  ['グルコース', 'OCC1OC(O)C(O)C(O)C1O'],
  ['尿素', 'NC(N)=O'],
  ['グリシン', 'NCC(=O)O'],
  ['アラニン', 'CC(N)C(=O)O'],
  ['コレステロール', 'CC(C)CCCC(C)C1CCC2C1(CCC1C2CC=C2CC(O)CCC12C)C'],
  ['乳酸', 'CC(O)C(=O)O'],
  ['クエン酸', 'OC(=O)CC(O)(CC(=O)O)C(=O)O'],
  ['グリセリン', 'OCC(O)CO'],
  ['エチレングリコール', 'OCCO'],
  ['ホルムアルデヒド', 'C=O'],
  ['アセトアルデヒド', 'CC=O'],
  ['ナフタレン', 'c1ccc2ccccc2c1'],
  ['スチレン', 'C=Cc1ccccc1'],
  ['キシレン', 'Cc1ccccc1C'],
  ['ニトロベンゼン', '[O-][N+](=O)c1ccccc1'],
  ['無水酢酸', 'CC(=O)OC(C)=O'],
  ['ジメチルホルムアミド', 'CN(C)C=O'],
  ['イミダゾール', 'c1c[nH]cn1'],
  ['インドール', 'c1ccc2[nH]ccc2c1'],
  ['ドーパミン', 'NCCc1ccc(O)c(O)c1'],
];

describe('offline Japanese names', () => {
  // Stereo layers are left out: the table is often more specific than the name.
  const constitution = (smiles: string): string => chem.mol_to_inchi(chem.parse_any(smiles)).split(/\/[btms]/)[0];

  it('finds 48 of 50 common compounds, and never offers only wrong ones', () => {
    const missing: string[] = [];
    for (const [name, expected] of COMMON) {
      const found = preferSingleCompounds(JSON.parse(names.lookup_name(name)));
      if (found.length === 0) missing.push(name);
      else expect([name, found.map(constitution)]).toEqual([name, expect.arrayContaining([constitution(expected)])]);
    }
    // Both are names of several compounds, so PubChem or the user decides.
    expect(missing).toEqual(['グルコース', 'キシレン']);
  });
});

describe('offline English names', () => {
  it('reads trivial names from the English table', () => {
    for (const name of ['aspirin', 'Caffeine', 'propofol']) expect([name, JSON.parse(english.lookup_name(name)).length]).toEqual([name, 1]);
    expect(JSON.parse(english.lookup_name('not a compound'))).toEqual([]);
  });
});

describe('PubChem lookup', () => {
  const reply = (status: number, body: unknown) => (async () => ({ status, ok: status < 400, json: async () => body })) as unknown as typeof fetch;

  it('reads structures, treats 404 as unknown and reports other failures', async () => {
    const body = { PropertyTable: { Properties: [{ SMILES: 'CCO' }, { IsomericSMILES: 'CCO' }] } };
    await expect(pubchemStructures('ethanol', reply(200, body))).resolves.toEqual(['CCO']);
    await expect(pubchemStructures('nothing', reply(404, {}))).resolves.toEqual([]);
    await expect(pubchemStructures('x', reply(503, {}))).rejects.toThrow('503');
  });
});
