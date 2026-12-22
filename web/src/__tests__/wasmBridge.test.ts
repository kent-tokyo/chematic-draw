import * as wasmBridge from '../renderer/wasm/wasmBridge';
import * as wasmModule from '../wasm/pkg';

jest.mock('../wasm/pkg');

describe('wasmBridge', () => {
  const mockMolecule = {
    atoms: [
      { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 },
      { id: 1, element: 'C', x: 1, y: 0, charge: 0, atom_map: 0 },
    ],
    bonds: [{ id: 0, from: 0, to: 1, order: 1, stereo: 0 }],
  };

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('3D Coordinate Generation', () => {
    it('should generate 3D coordinates', () => {
      const mockCoords = {
        atoms: [
          { id: 0, element: 'C', x: 0.5, y: 0.5, z: 0 },
          { id: 1, element: 'C', x: 1.5, y: 0.5, z: 0 },
        ],
      };
      (wasmModule.generate_3d_coords as jest.Mock).mockReturnValue(mockCoords);

      const result = wasmBridge.generate3dCoords(mockMolecule);

      expect(result).toEqual(mockCoords);
      expect(result.atoms).toHaveLength(2);
      expect(result.atoms[0].z).toBeDefined();
    });

    it('should minimize 3D coordinates with UFF', () => {
      const mockInputCoords = {
        atoms: [
          { id: 0, element: 'C', x: 0, y: 0, z: 0 },
          { id: 1, element: 'C', x: 1, y: 0, z: 0 },
        ],
      };

      const mockOptimized = {
        atoms: [
          { id: 0, element: 'C', x: 0.4, y: 0.3, z: 0.1 },
          { id: 1, element: 'C', x: 1.4, y: 0.3, z: 0.1 },
        ],
      };

      (wasmModule.minimize_3d_uff as jest.Mock).mockReturnValue(mockOptimized);

      const result = wasmBridge.minimize3d(mockMolecule, mockInputCoords);

      expect(result).toEqual(mockOptimized);
      expect(wasmModule.minimize_3d_uff).toHaveBeenCalledWith(mockMolecule, mockInputCoords);
    });
  });

  describe('Fingerprint & Similarity', () => {
    it('should generate ECFP4 fingerprint', () => {
      const mockFp = 'ecfp4_C2H2';
      (wasmModule.get_fingerprint as jest.Mock).mockReturnValue(mockFp);

      const result = wasmBridge.getFingerprint(mockMolecule);

      expect(result).toBe(mockFp);
      expect(wasmModule.get_fingerprint).toHaveBeenCalledWith(mockMolecule);
    });

    it('should calculate Tanimoto similarity', () => {
      const fp1 = 'ecfp4_C2H2';
      const fp2 = 'ecfp4_C3H4';
      (wasmModule.tanimoto_similarity as jest.Mock).mockReturnValue(0.75);

      const result = wasmBridge.tanimotoSimilarity(fp1, fp2);

      expect(result).toBe(0.75);
      expect(wasmModule.tanimoto_similarity).toHaveBeenCalledWith(fp1, fp2);
    });

    it('should calculate Dice similarity', () => {
      const fp1 = 'ecfp4_C2H2';
      const fp2 = 'ecfp4_C3H4';
      (wasmModule.dice_similarity as jest.Mock).mockReturnValue(0.8);

      const result = wasmBridge.diceSimilarity(fp1, fp2);

      expect(result).toBe(0.8);
      expect(wasmModule.dice_similarity).toHaveBeenCalledWith(fp1, fp2);
    });
  });

  describe('stereochemistry editing', () => {
    it('keeps renderer IDs, coordinates, and selection when the WASM result is normalized', () => {
      const input = {
        atoms: [
          { id: 10, element: 'C', x: 12, y: 24, charge: 0, atom_map: 0, selected: true },
          { id: 20, element: 'F', x: 30, y: 24, charge: 0, atom_map: 0 },
        ],
        bonds: [{ id: 30, from: 10, to: 20, order: 1, stereo: 1, selected: true }],
      };
      const normalized = {
        atoms: [
          { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 },
          { id: 1, element: 'F', x: 40, y: 0, charge: 0, atom_map: 0 },
        ],
        bonds: [{ id: 2, from: 0, to: 1, order: 1, stereo: 2 }],
      };

      expect(wasmBridge.preserveMoleculeIdentity(input, normalized)).toEqual({
        atoms: [
          { id: 10, element: 'C', x: 12, y: 24, charge: 0, atom_map: 0, selected: true },
          { id: 20, element: 'F', x: 30, y: 24, charge: 0, atom_map: 0, selected: undefined },
        ],
        bonds: [{ id: 30, from: 10, to: 20, order: 1, stereo: 2, selected: true }],
      });
    });
  });

  describe('MCS Search', () => {
    it('should find maximum common substructure', () => {
      const mol1 = mockMolecule;
      const mol2 = {
        atoms: [
          { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 },
          { id: 1, element: 'C', x: 1, y: 0, charge: 0, atom_map: 0 },
          { id: 2, element: 'O', x: 2, y: 0, charge: 0, atom_map: 0 },
        ],
        bonds: [
          { id: 0, from: 0, to: 1, order: 1, stereo: 0 },
          { id: 1, from: 1, to: 2, order: 1, stereo: 0 },
        ],
      };

      const mockMcs = {
        common_atoms: [0, 1],
        common_bonds: [0],
        similarity: 0.67,
      };

      (wasmModule.find_mcs as jest.Mock).mockReturnValue(mockMcs);

      const result = wasmBridge.findMcs(mol1, mol2);

      expect(result.similarity).toBeGreaterThan(0);
      expect(result.similarity).toBeLessThanOrEqual(1);
      expect(wasmModule.find_mcs).toHaveBeenCalledWith(mol1, mol2);
    });
  });

  describe('Reaction Execution', () => {
    it('should execute SMIRKS reaction', () => {
      const smirks = '[C:1](=[O])[OH]>>[C:1](=[O])[NH2]';
      const mockProducts = [
        {
          atoms: [
            { id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 },
          ],
          bonds: [],
        },
      ];

      // The real WASM binary returns the tagged ReactionOutcome shape directly
      // (see chem-wasm's #[serde(tag = "status")]) — wasmBridge.runReactants no
      // longer post-processes an array into this shape, it passes it through.
      (wasmModule.run_reactants as jest.Mock).mockReturnValue({
        status: 'applied',
        products: mockProducts,
      });

      const result = wasmBridge.runReactants(mockMolecule, smirks);

      expect(result.status).toBe('applied');
      if (result.status === 'applied') {
        expect(result.products).toHaveLength(1);
      }
      expect(wasmModule.run_reactants).toHaveBeenCalledWith(mockMolecule, smirks);
    });

    it('should pass explicit multi-reactant inputs through unchanged', () => {
      const nitrogen = { atoms: [{ id: 2, element: 'N', x: 0, y: 0, charge: 0, atom_map: 0 }], bonds: [] };
      const molecules = [mockMolecule, nitrogen];
      (wasmModule.run_reactants_multi as jest.Mock).mockReturnValue({
        status: 'applied',
        products: [{ atoms: [{ id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 }, { id: 1, element: 'N', x: 1, y: 0, charge: 0, atom_map: 0 }], bonds: [{ id: 0, from: 0, to: 1, order: 1, stereo: 0 }] }],
      });

      const result = wasmBridge.runReactantsMulti(molecules, '[C:1].[N:2]>>[C:1][N:2]');

      expect(result.status).toBe('applied');
      expect(wasmModule.run_reactants_multi).toHaveBeenCalledWith(molecules, '[C:1].[N:2]>>[C:1][N:2]');
    });

    it('should report no_match, invalid_reaction, unsupported_chemistry, and error distinctly', () => {
      const smirks = '[C:1](=[O])[OH]>>[C:1](=[O])[NH2]';

      (wasmModule.run_reactants as jest.Mock).mockReturnValue({ status: 'no_match' });
      const noMatch = wasmBridge.runReactants(mockMolecule, smirks);
      expect(noMatch.status).toBe('no_match');

      (wasmModule.run_reactants as jest.Mock).mockReturnValue({
        status: 'invalid_reaction',
        message: 'SMIRKS parse error: reaction SMILES must contain \'>>\'',
      });
      const invalid = wasmBridge.runReactants(mockMolecule, 'not smirks');
      expect(invalid.status).toBe('invalid_reaction');

      (wasmModule.run_reactants as jest.Mock).mockReturnValue({
        status: 'unsupported_chemistry',
        message: 'reactant count mismatch: expected 2, got 1',
      });
      const unsupported = wasmBridge.runReactants(mockMolecule, '[C:1].[N:2]>>[C:1][N:2]');
      expect(unsupported.status).toBe('unsupported_chemistry');

      // A thrown exception (FFI-level failure, e.g. malformed input JSON) is
      // still caught and mapped to the generic 'error' status.
      (wasmModule.run_reactants as jest.Mock).mockImplementation(() => {
        throw new Error('JSON decode failed');
      });
      const errored = wasmBridge.runReactants(mockMolecule, smirks);
      expect(errored.status).toBe('error');
      if (errored.status === 'error') {
        expect(errored.message).toContain('JSON decode failed');
      }
    });
  });
});

describe('wasmBridge operations that rebuild the structure', () => {
  const source = {
    atoms: [{ id: 0, element: 'C', x: 0, y: 0, charge: 0, atom_map: 0 }],
    bonds: [],
    drawing: { texts: [], arrows: [] },
    sdf_fields: [['ID', '42']] as [string, string][],
  };
  const rebuilt = { atoms: source.atoms, bonds: [] };

  afterEach(() => jest.clearAllMocks());

  it.each([
    ['cleanLayout', 'clean_layout' as const, () => wasmBridge.cleanLayout(source)],
    ['standardizeMolecule', 'standardize_molecule' as const, () => wasmBridge.standardizeMolecule(source)],
    ['invertStereocenter', 'invert_stereocenter' as const, () => wasmBridge.invertStereocenter(source, 0)],
  ])('%s keeps annotations and SDF data fields', (_name, exportName, run) => {
    (wasmModule[exportName] as jest.Mock).mockReturnValue(rebuilt);
    const result = run();
    expect(result.drawing).toBe(source.drawing);
    expect(result.sdf_fields).toBe(source.sdf_fields);
  });
});
