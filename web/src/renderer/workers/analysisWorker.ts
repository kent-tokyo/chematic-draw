import { addMolSru, withMolSru } from '../lib/sru';
import initWasm, { find_mcs, get_extended_properties, get_fingerprint, get_properties, inchi_to_inchikey, mol_to_inchi, parse_any, tanimoto_similarity, to_canonical_smiles, to_cml, to_mol_v2000, to_mol_v3000, to_sdf, assign_cip, to_svg, generate_3d_coords, minimize_3d_uff, standardize_molecule, mass_analysis, nmr_estimate, convert_sdf } from '../../../../web/src/wasm/pkg/chem_wasm';
import initNames, { smiles_to_name } from '../../wasm/names/names_wasm';
import { MoleculeDto } from '../store/types';
import { parseCdxmlDrawing, withCdxmlSru } from '../lib/cdxmlDrawing';
import { parseSdfFields, withSdfFields } from '../lib/sdfData';
import { parseSessionBundle, serializeSessionBundle } from '../lib/sessionBundle';

export type AnalysisOperation = 'properties' | 'extended-properties' | 'mass' | 'nmr-estimate' | 'fingerprint' | 'similarity' | 'iupac' | 'identifiers' | 'mcs' | 'parse' | 'parse-session' | 'serialize-session' | 'canonical-smiles' | 'mol-v2000' | 'mol-v3000' | 'sdf' | 'cml' | 'svg' | 'cip' | 'coords-3d' | 'minimize-3d' | 'standardize' | 'convert-sdf';
export interface AnalysisTask { id: string; operation: AnalysisOperation; molecule?: MoleculeDto; comparison?: MoleculeDto; text?: string; coords?: unknown; format?: string; }

let ready: Promise<unknown> | null = null;
// Fetched only when a name is asked for.
let namesReady: Promise<unknown> | null = null;
function ensureNames(): Promise<unknown> {
  namesReady ??= initNames().catch((error: unknown) => {
    namesReady = null;
    throw error;
  });
  return namesReady;
}
function ensureReady(): Promise<unknown> {
  ready ??= initWasm(new URL('../../../../web/src/wasm/pkg/chem_wasm_bg.wasm', import.meta.url));
  return ready;
}

self.onmessage = (event: MessageEvent<AnalysisTask>) => {
  void (async () => {
    try {
      const { id, operation, molecule, comparison, text, coords, format } = event.data;
      let value: unknown;
      if (operation === 'parse-session') {
        value = parseSessionBundle(text ?? '').document.molecule;
      } else if (operation === 'serialize-session') {
        if (!molecule) throw new Error('Molecule is required for session serialization');
        value = serializeSessionBundle(molecule, text ?? null);
      } else {
        await ensureReady();
        if (operation === 'convert-sdf') {
          value = convert_sdf(text ?? '', format ?? 'sdf');
        } else if (operation === 'parse') {
          value = parse_any(text ?? '');
          if (value && text?.includes('<CDXML')) (value as MoleculeDto).drawing = parseCdxmlDrawing(text);
          const fields = parseSdfFields(text ?? '');
          if (value && fields.length > 0) (value as MoleculeDto).sdf_fields = fields;
          if (value) value = text?.includes('<CDXML') ? withCdxmlSru(text, value as MoleculeDto) : withMolSru(text ?? '', value as MoleculeDto);
        } else {
          if (!molecule) throw new Error('Molecule is required for this analysis operation');
          switch (operation) {
            case 'properties': value = get_properties(molecule); break;
            case 'extended-properties': value = get_extended_properties(molecule); break;
            case 'mass': value = mass_analysis(molecule); break;
            case 'nmr-estimate': value = nmr_estimate(molecule); break;
            case 'fingerprint': value = get_fingerprint(molecule); break;
            case 'similarity': {
              if (!comparison) throw new Error('Similarity comparison molecule is required');
              value = tanimoto_similarity(get_fingerprint(molecule), get_fingerprint(comparison));
              break;
            }
            case 'canonical-smiles': value = to_canonical_smiles(molecule); break;
            case 'mol-v2000': value = addMolSru(to_mol_v2000(molecule), molecule); break;
            case 'mol-v3000': value = addMolSru(to_mol_v3000(molecule), molecule); break;
            case 'sdf': value = withSdfFields(addMolSru(to_sdf(molecule), molecule), molecule.sdf_fields); break;
            case 'cml': value = to_cml(molecule); break;
            case 'svg': value = to_svg(molecule); break;
            case 'cip': value = assign_cip(molecule); break;
            case 'coords-3d': value = generate_3d_coords(molecule); break;
            case 'minimize-3d': value = minimize_3d_uff(molecule, coords); break;
            case 'standardize': value = standardize_molecule(molecule); break;
            case 'iupac':
              await ensureNames();
              value = smiles_to_name(to_canonical_smiles(molecule));
              break;
            case 'identifiers': {
              const inchi = mol_to_inchi(molecule);
              value = { inchi, inchikey: inchi_to_inchikey(inchi) };
              break;
            }
            case 'mcs':
              if (!comparison) throw new Error('MCS comparison molecule is required');
              value = find_mcs(molecule, comparison);
              break;
            default: throw new Error(`Unknown analysis operation: ${String(operation)}`);
          }
        }
      }
      if (operation === 'parse' && !value) throw new Error('Failed to parse molecule');
      self.postMessage({ id, operation, value });
    } catch (error) {
      self.postMessage({ id: event.data?.id, error: error instanceof Error ? error.message : String(error) });
    }
  })();
};

export {};
