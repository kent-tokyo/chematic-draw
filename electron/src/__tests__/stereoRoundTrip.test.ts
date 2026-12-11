/**
 * @jest-environment node
 *
 * Stereo survives load -> export with no edits.
 *
 * MoleculeDto has no chirality field: a tetrahedral centre exists in the
 * editor only as a wedge/hash bond on 2D coordinates. Up to v1.0.15 a
 * molecule loaded from SMILES (no coordinates) or from a MOL file whose
 * centres carry no wedges (3D coordinates) reached the editor flat, so every
 * export dropped or scrambled its stereo: paclitaxel 11 -> 0 and cholesterol
 * 8 -> 0 defined centres in SMILES, MOL V2000 and MOL V3000 (checked with
 * RDKit), and cholesterol from a 3D MOL came back as another stereoisomer.
 *
 * CDXML page coordinates are y-down like the editor's, but were flipped on
 * the way in and out, so a ChemDraw drawing opened upside down and its
 * wedges read as the mirror image (13 stereo files of the ChemDraw corpus).
 *
 * Oracle: the canonical isomeric SMILES of the source as chematic parses it.
 * The MOL fixtures were written by RDKit 2026.09 from the PubChem isomeric
 * SMILES (InChIKeys RCINICONZNJXQF-MZXODVADSA-N, HVYWMOMLDIMFJA-DPAQBDIFSA-N).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { exportCdxml } from '../../../web/src/renderer/lib/cdxmlExport';

let wasm: any;

beforeAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  wasm = require('../../../web/src/renderer/wasm/pkg-node/chem_wasm');
});

const fixture = (name: string) => readFileSync(join(__dirname, '../../../web/e2e/fixtures/stereo', name), 'utf8');

const MOLECULES = {
  paclitaxel: {
    centres: 11,
    smiles:
      'CC1=C2[C@H](C(=O)[C@@]3([C@H](C[C@@H]4[C@]([C@H]3[C@@H]([C@@](C2(C)C)(C[C@@H]1OC(=O)[C@@H]([C@H](C5=CC=CC=C5)NC(=O)C6=CC=CC=C6)O)O)OC(=O)C7=CC=CC=C7)(CO4)OC(=O)C)O)C)OC(=O)C',
  },
  cholesterol: {
    centres: 8,
    smiles: 'C[C@H](CCCC(C)C)[C@H]1CC[C@@H]2[C@@]1(CC[C@H]3[C@H]2CC=C4[C@@]3(CC[C@@H](C4)O)C)C',
  },
} as const;

const SOURCES = ['smiles', 'v2000.mol', 'v3000.mol', '3d.mol'] as const;
const EXPORTS = ['to_smiles', 'to_mol_v2000', 'to_mol_v3000', 'cdxml'] as const;
const write = (writer: (typeof EXPORTS)[number], dto: unknown): string =>
  writer === 'cdxml' ? exportCdxml(dto as never) : wasm[writer](dto);

describe.each(Object.entries(MOLECULES))('%s stereo round trip', (name, { centres, smiles }) => {
  const expected = () => wasm.to_canonical_smiles(wasm.parse_any(smiles));

  it(`declares ${centres} defined stereocentres`, () => {
    const props = wasm.get_extended_properties(wasm.parse_any(smiles));
    expect(props.num_stereocenters).toBe(centres);
    expect(props.num_unspecified_stereocenters).toBe(0);
  });

  describe.each(SOURCES)('loaded from %s', (source) => {
    const text = () => (source === 'smiles' ? smiles : fixture(`${name}.${source}`));

    it('reaches the editor with a wedge or hash bond', () => {
      const dto = wasm.parse_any(text());
      expect(dto.bonds.some((bond: { stereo: number }) => bond.stereo !== 0)).toBe(true);
      expect(wasm.to_canonical_smiles(dto)).toBe(expected());
    });

    it.each(EXPORTS)('keeps the same stereoisomer through %s', (writer) => {
      const exported = write(writer, wasm.parse_any(text()));
      const reread = wasm.parse_any(exported);
      expect(wasm.to_canonical_smiles(reread)).toBe(expected());
      const props = wasm.get_extended_properties(reread);
      expect(props.num_stereocenters).toBe(centres);
      expect(props.num_unspecified_stereocenters).toBe(0);
    });
  });
});

describe('ChemDraw CDXML stereo', () => {
  // Expected stereo from RDKit 2026.09 reading the same files
  // (Chem.MolsFromCDXMLFile); chematic used to give the mirror image.
  it.each([
    ['stereo1.cdxml', 'C[C@H](I)[C@@H](N)O'],
    ['chirality1.cdxml', 'C[C@H](N)C[C@H](C)N'],
    ['fusion-chiral.cdxml', 'C[C@@H](O)[C@@H](C)O'],
  ])('%s opens as the drawn stereoisomer and survives a CDXML round trip', (file, rdkit) => {
    const source = readFileSync(join(__dirname, 'fixtures', 'chemdraw-cdxml', file), 'utf8');
    const expected = wasm.to_canonical_smiles(wasm.parse_any(rdkit));
    const opened = wasm.parse_any(source);
    expect(wasm.to_canonical_smiles(opened)).toBe(expected);
    expect(wasm.to_canonical_smiles(wasm.parse_any(exportCdxml(opened)))).toBe(expected);
  });
});
