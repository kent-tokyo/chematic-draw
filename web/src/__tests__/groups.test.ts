/**
 * @jest-environment node
 */
import { findGroup, GROUPS, placeGroup } from '../renderer/lib/groups';
import { freeBond, placeRing, sproutBond } from '../renderer/lib/drawing';
import type { MoleculeDto } from '../renderer/store/types';

let wasm: any;
beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- the generated nodejs build is CommonJS
  wasm = require('../renderer/wasm/pkg-node');
});

const parse = (smiles: string): MoleculeDto => wasm.parse_any(smiles);
const smiles = (molecule: MoleculeDto): string => wasm.to_canonical_smiles(molecule);
const reference = (text: string): string => smiles(parse(text));

/** Each group on a benzene ring, written out in full by hand. */
const ON_BENZENE: Record<string, string> = {
  Me: 'Cc1ccccc1', Et: 'CCc1ccccc1', Pr: 'CCCc1ccccc1', nPr: 'CCCc1ccccc1', iPr: 'CC(C)c1ccccc1',
  Bu: 'CCCCc1ccccc1', nBu: 'CCCCc1ccccc1', iBu: 'CC(C)Cc1ccccc1', sBu: 'CCC(C)c1ccccc1', tBu: 'CC(C)(C)c1ccccc1',
  Cy: 'C1CCC(CC1)c1ccccc1', Ph: 'c1ccc(cc1)-c1ccccc1', Bn: 'c1ccc(cc1)Cc1ccccc1', PMB: 'COc1ccc(Cc2ccccc2)cc1',
  Vinyl: 'C=Cc1ccccc1', Allyl: 'C=CCc1ccccc1', Ac: 'CC(=O)c1ccccc1', Bz: 'O=C(c1ccccc1)c1ccccc1', CHO: 'O=Cc1ccccc1',
  COOH: 'OC(=O)c1ccccc1', CO2H: 'OC(=O)c1ccccc1', CO2Me: 'COC(=O)c1ccccc1', CO2Et: 'CCOC(=O)c1ccccc1', CONH2: 'NC(=O)c1ccccc1',
  Boc: 'CC(C)(C)OC(=O)c1ccccc1', Cbz: 'O=C(OCc1ccccc1)c1ccccc1', Fmoc: 'O=C(OCC1c2ccccc2-c2ccccc12)c1ccccc1', MOM: 'COCc1ccccc1',
  OMe: 'COc1ccccc1', OEt: 'CCOc1ccccc1', OPh: 'c1ccc(cc1)Oc1ccccc1', OBn: 'c1ccc(cc1)COc1ccccc1', OAc: 'CC(=O)Oc1ccccc1',
  OTs: 'Cc1ccc(cc1)S(=O)(=O)Oc1ccccc1', OMs: 'CS(=O)(=O)Oc1ccccc1', OTf: 'FC(F)(F)S(=O)(=O)Oc1ccccc1', OTBS: 'CC(C)(C)[Si](C)(C)Oc1ccccc1',
  NHMe: 'CNc1ccccc1', NMe2: 'CN(C)c1ccccc1', NHAc: 'CC(=O)Nc1ccccc1', NHBoc: 'CC(C)(C)OC(=O)Nc1ccccc1',
  NO2: '[O-][N+](=O)c1ccccc1', CN: 'N#Cc1ccccc1', CF3: 'FC(F)(F)c1ccccc1', CCl3: 'ClC(Cl)(Cl)c1ccccc1', SO3H: 'OS(=O)(=O)c1ccccc1',
  TMS: 'C[Si](C)(C)c1ccccc1', TES: 'CC[Si](CC)(CC)c1ccccc1', TBS: 'CC(C)(C)[Si](C)(C)c1ccccc1', TBDMS: 'CC(C)(C)[Si](C)(C)c1ccccc1',
  TIPS: 'CC(C)[Si](C(C)C)(C(C)C)c1ccccc1', Ts: 'Cc1ccc(cc1)S(=O)(=O)c1ccccc1', Ms: 'CS(=O)(=O)c1ccccc1', Tf: 'FC(F)(F)S(=O)(=O)c1ccccc1',
};

describe('group abbreviations', () => {
  it('has a checked structure for every group', () => {
    expect(Object.keys(ON_BENZENE).sort()).toEqual(Object.keys(GROUPS).sort());
  });

  it.each(Object.keys(ON_BENZENE))('%s on a ring', (name) => {
    const ring = placeRing({ atoms: [], bonds: [] }, { point: { x: 0, y: 0 } }, { sides: 6, aromatic: true });
    const stub = sproutBond(ring, 1, { order: 1, stereo: 0 });
    const result = placeGroup(stub.molecule, { atomId: stub.atomId }, name, parse)!;
    expect(smiles(result)).toBe(reference(ON_BENZENE[name]));
    // No atom lands on another one.
    for (const a of result.atoms) {
      for (const b of result.atoms) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(8);
    }
  });

  it('works on a lone point, and refuses an atom inside a chain', () => {
    const free = placeGroup({ atoms: [], bonds: [] }, { point: { x: 10, y: 20 } }, 'OMe', parse)!;
    expect(smiles(free)).toBe(reference('CO'));
    expect(free.atoms[0]).toMatchObject({ element: 'O', x: 10, y: 20 });
    const chain = sproutBond(freeBond({ atoms: [], bonds: [] }, { x: 0, y: 0 }, { order: 1, stereo: 0 }), 2, { order: 1, stereo: 0 }).molecule;
    expect(placeGroup(chain, { atomId: 2 }, 'Ph', parse)).toBeNull();
  });

  it('reads names regardless of case when that is unambiguous', () => {
    expect(findGroup('ome')).toBe('OMe');
    expect(findGroup('boc')).toBe('Boc');
    expect(findGroup('Xx')).toBeNull();
  });
});
