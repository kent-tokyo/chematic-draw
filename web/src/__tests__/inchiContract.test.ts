/**
 * @jest-environment node
 *
 * Real WASM: parse_any -> mol_to_inchi must give the standard InChI.
 * Reference values come from RDKit 2026.09.3 (Chem.MolFromSmiles + MolToInchi).
 */
export {};

const REFERENCE: Array<[string, string, string]> = [
  ["CCO", 'InChI=1S/C2H6O/c1-2-3/h3H,2H2,1H3', 'LFQSCWFLJHTTHZ-UHFFFAOYSA-N'],
  ["c1ccccc1", 'InChI=1S/C6H6/c1-2-4-6-5-3-1/h1-6H', 'UHOVQNZJYSORNB-UHFFFAOYSA-N'],
  ["CC(C)Cc1ccc(cc1)[C@H](C)C(=O)O", 'InChI=1S/C13H18O2/c1-9(2)8-11-4-6-12(7-5-11)10(3)13(14)15/h4-7,9-10H,8H2,1-3H3,(H,14,15)/t10-/m0/s1', 'HEFNNWSXXWATRW-JTQLQIEISA-N'],
  ["N[C@@H](C)C(=O)O", 'InChI=1S/C3H7NO2/c1-2(4)3(5)6/h2H,4H2,1H3,(H,5,6)/t2-/m0/s1', 'QNAYBMKLOCPYGJ-REOHCLBHSA-N'],
  ["N[C@H](C)C(=O)O", 'InChI=1S/C3H7NO2/c1-2(4)3(5)6/h2H,4H2,1H3,(H,5,6)/t2-/m1/s1', 'QNAYBMKLOCPYGJ-UWTATZPHSA-N'],
  ["C/C=C/C", 'InChI=1S/C4H8/c1-3-4-2/h3-4H,1-2H3/b4-3+', 'IAQRGUVFOMOMEM-ONEGZZNKSA-N'],
  ["C/C=C\\C", 'InChI=1S/C4H8/c1-3-4-2/h3-4H,1-2H3/b4-3-', 'IAQRGUVFOMOMEM-ARJAWSKDSA-N'],
  ["[13CH4]", 'InChI=1S/CH4/h1H4/i1+1', 'VNWKTOKETHGBQD-OUBTZVSYSA-N'],
  ["CC(=O)[O-]", 'InChI=1S/C2H4O2/c1-2(3)4/h1H3,(H,3,4)/p-1', 'QTBSBXVTEAMEQO-UHFFFAOYSA-M'],
  ["[Na+].[Cl-]", 'InChI=1S/ClH.Na/h1H;/q;+1/p-1', 'FAPWRFPIFSIZLT-UHFFFAOYSA-M'],
  ["OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O", 'InChI=1S/C6H12O6/c7-1-2-3(8)4(9)5(10)6(11)12-2/h2-11H,1H2/t2-,3-,4+,5-,6?/m1/s1', 'WQZGKKKJIJFFOK-GASJEMHNSA-N'],
  ["Cn1c(=O)c2c(ncn2C)n(C)c1=O", 'InChI=1S/C8H10N4O2/c1-10-4-9-6-5(10)7(13)12(3)8(14)11(6)2/h4H,1-3H3', 'RYYVLZVUVIJVGH-UHFFFAOYSA-N'],
];

const WRITERS = ['to_mol_v2000', 'to_mol_v3000', 'to_sdf', 'to_cml', 'to_smiles'];

describe('standard InChI and InChIKey', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const wasm = require('../renderer/wasm/pkg-node/chem_wasm');

  it.each(REFERENCE)('%s', (smiles, inchi, key) => {
    const generated = wasm.mol_to_inchi(wasm.parse_any(smiles));
    expect(generated).toBe(inchi);
    expect(wasm.inchi_to_inchikey(generated)).toBe(key);
  });

  it.each(WRITERS)('%s round trip keeps the structure, stereo included', (writer) => {
    for (const [smiles, inchi] of REFERENCE) {
      const reread = wasm.parse_any(wasm[writer](wasm.parse_any(smiles)));
      expect([smiles, wasm.mol_to_inchi(reread)]).toEqual([smiles, inchi]);
    }
  });

  it('keeps atom map numbers through CML', () => {
    const reread = wasm.parse_any(wasm.to_cml(wasm.parse_any('[CH3:1][OH:2]')));
    expect(reread.atoms.map((atom: { atom_map: number }) => atom.atom_map)).toEqual([1, 2]);
  });
});
