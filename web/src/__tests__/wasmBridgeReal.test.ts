/**
 * @jest-environment node
 *
 * wasmBridge wrappers called against the real binary (see wasmContract.test.ts).
 */
import * as bridge from '../renderer/wasm/wasmBridge';
import type { MoleculeDto } from '../renderer/store/types';

jest.mock('../wasm/pkg', () => jest.requireActual('../renderer/wasm/pkg-node/chem_wasm'));

const parse = (text: string): MoleculeDto => bridge.parseMolecule(text);

describe('wasmBridge with the real binary', () => {
  it('writes CDXML as CDX and reads it back', () => {
    const cdxml = '<?xml version="1.0"?><CDXML><page><fragment>'
      + '<n id="1" p="0 0"/><n id="2" p="30 0" Element="8"/><b id="3" B="1" E="2"/>'
      + '</fragment></page></CDXML>';
    const bytes = bridge.cdxmlToCdx(cdxml);
    expect(bytes.length).toBeGreaterThan(0);
    expect(bridge.toCanonicalSmiles(parse(bridge.cdxToCdxml(bytes)))).toBe(bridge.toCanonicalSmiles(parse('CO')));
    expect(bridge.cdxmlDocumentJson(cdxml)).toEqual(expect.any(Object));
  });

  it('draws the atoms of a 3D file', () => {
    const structure = bridge.readStructure3d('3\nwater\nO 0 0 0\nH 0.96 0 0\nH -0.24 0.93 0\n');
    expect(structure.atoms.map((atom) => atom.element)).toEqual(['O', 'H', 'H']);
    const { molecule, sources } = bridge.structureFrom3d(structure.atoms);
    expect(molecule.atoms.map((atom) => atom.element)).toContain('O');
    expect(sources).toHaveLength(molecule.atoms.length);
  });

  it('maps the atoms of a reaction', () => {
    const { reactants, products } = bridge.mapReaction([parse('CCO')], [parse('CC=O')]);
    const maps = (side: MoleculeDto[]) => side.flatMap((mol) => mol.atoms.map((atom) => atom.atom_map)).filter(Boolean).sort();
    expect(maps(reactants).length).toBeGreaterThan(0);
    expect(maps(products)).toEqual(maps(reactants));
  });

  it('enumerates stereoisomers, assigns CIP labels and names functional groups', () => {
    const molecule = parse('CC(O)F');
    expect(bridge.enumerateStereoisomers(molecule).length).toBe(2);
    expect(bridge.assignCip(bridge.enumerateStereoisomers(molecule)[0])).toHaveLength(1);
    expect(bridge.identifyFunctionalGroups(parse('CCO')).length).toBeGreaterThan(0);
  });

  it('validates, edits and expands a semantic model', () => {
    const model = {
      schema: 'chematic.semantic.v1',
      atom_ids: ['a', 'b'],
      bond_ids: ['ab'],
      r_groups: [{ id: 'R1', attachment_atoms: ['a'], alternatives: ['[*]O'], selected_alternative: null }],
      polymer_units: [],
      extensions: {},
    };
    expect(bridge.validateSemanticModel(model)).toMatchObject({ valid: true, r_group_count: 1 });
    const selected = bridge.applySemanticCommand(model, { group_id: 'R1', alternative: 0 });
    expect(bridge.expandSemanticModel(selected, parse('CC')).smiles).toContain('O');
  });

  it('reports a multi-reactant failure as an error outcome', () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(bridge.runReactantsMulti([], '[C:1]>>[C:1]')).toMatchObject({ status: 'error' });
    log.mockRestore();
  });

  it('keeps KET s-groups and repeating units on the same atoms of a rebuilt structure', () => {
    const atom = (id: number) => ({ id, element: 'C', x: id, y: 0, charge: 0, atom_map: 0 });
    const source = {
      atoms: [atom(5), atom(6)],
      bonds: [],
      ket: { sgroups: [{ atoms: [6] }] },
      sru: [{ atoms: [5] }],
    } as unknown as MoleculeDto;
    const result = bridge.keepDocumentFields(source, { atoms: [atom(0), atom(1)], bonds: [] });
    expect(result.ket?.sgroups[0].atoms).toEqual([1]);
    expect(result.sru?.[0].atoms).toEqual([0]);
  });
});
