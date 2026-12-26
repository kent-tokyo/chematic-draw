import { addMolSru, withMolSru } from '../lib/sru';
import initWasm, { find_mcs, get_extended_properties, get_fingerprint, get_properties, inchi_to_inchikey, mol_to_inchi, parse_any, tanimoto_similarity, to_canonical_smiles, to_helm, to_cml, to_mrv, to_mol2, to_cxsmiles, to_mol_v2000, to_mol_v3000, to_sdf, assign_cip, to_svg, generate_3d_coords, minimize_3d_uff, standardize_molecule, mass_analysis, nmr_estimate, convert_sdf, map_reaction, smarts_search, predict_pka, generate_conformers } from '../../../../web/src/wasm/pkg/chem_wasm';
import initNames, { smiles_to_name } from '../../wasm/names/names_wasm';
import { MoleculeDto } from '../store/types';
import { parseCdxmlDrawing, withCdxmlSru } from '../lib/cdxmlDrawing';
import { withCdxmlAppearance } from '../lib/appearance';
import { parseSdfFields, withSdfFields } from '../lib/sdfData';
import { createSdfBatch, type SdfTarget } from '../lib/sdfBatch';
import { describeCompounds, matchCompounds, renderCompounds, type CompoundEngine, type CompoundInput } from '../lib/compoundAnalysis';
import { parseSessionBundle, serializeSessionBundle } from '../lib/sessionBundle';

export type AnalysisOperation = 'properties' | 'extended-properties' | 'mass' | 'nmr-estimate' | 'fingerprint' | 'similarity' | 'iupac' | 'identifiers' | 'mcs' | 'parse' | 'parse-session' | 'serialize-session' | 'canonical-smiles' | 'helm' | 'mol-v2000' | 'mol-v3000' | 'sdf' | 'cml' | 'mrv' | 'mol2' | 'cxsmiles' | 'inchi' | 'svg' | 'cip' | 'coords-3d' | 'minimize-3d' | 'standardize' | 'convert-sdf' | 'map-reaction' | 'compound-facts' | 'compound-match' | 'compound-svg' | 'compound-molfile' | 'pka' | 'conformers';
export interface SdfFileResult { text: Blob; converted: number; errors: { record: number; message: string }[]; warnings: { record: number; message: string }[]; }
export interface AnalysisTask { id: string; operation: AnalysisOperation; molecule?: MoleculeDto; comparison?: MoleculeDto; text?: string; coords?: unknown; format?: string; file?: Blob; }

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

const compoundEngine: CompoundEngine = {
  parse: (text) => parse_any(text) as MoleculeDto,
  properties: (molecule) => get_properties(molecule),
  smiles: (molecule) => to_canonical_smiles(molecule),
  match: (molecule, smarts) => smarts_search(molecule, smarts),
  svg: (molecule) => to_svg(molecule),
  molfile: (molecule) => to_sdf(molecule),
};

/** Reads the file in pieces, so its size is not limited by one string. */
async function convertSdfFile(id: string, file: Blob, to: SdfTarget): Promise<SdfFileResult> {
  const batch = createSdfBatch(to, {
    convertSdf: (text, target) => convert_sdf(text, target),
    parse: (record) => withMolSru(record, parse_any(record) as MoleculeDto),
    toSdf: (molecule) => addMolSru(to_sdf(molecule), molecule),
    toSmiles: (molecule) => to_canonical_smiles(molecule),
  });
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let read = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    batch.push(next.value);
    // Characters read against bytes: close enough for a percentage.
    read += next.value.length;
    self.postMessage({ id, progress: Math.min(99, Math.floor((read / Math.max(1, file.size)) * 100)) });
  }
  const { parts, ...rest } = batch.finish();
  return { ...rest, text: new Blob(parts, { type: 'text/plain;charset=utf-8' }) };
}

self.onmessage = (event: MessageEvent<AnalysisTask>) => {
  void (async () => {
    try {
      const { id, operation, molecule, comparison, text, coords, format, file } = event.data;
      let value: unknown;
      if (operation === 'parse-session') {
        value = parseSessionBundle(text ?? '').document.molecule;
      } else if (operation === 'serialize-session') {
        if (!molecule) throw new Error('Molecule is required for session serialization');
        value = serializeSessionBundle(molecule, text ?? null);
      } else {
        await ensureReady();
        if (operation === 'convert-sdf') {
          if (!file) throw new Error('A file is required for SDF conversion');
          value = await convertSdfFile(id, file, (format ?? 'sdf') as SdfTarget);
        } else if (operation.startsWith('compound-')) {
          const inputs = JSON.parse(text ?? '[]') as CompoundInput[];
          value = operation === 'compound-facts' ? describeCompounds(inputs, compoundEngine)
            : operation === 'compound-match' ? matchCompounds(inputs, format ?? '', compoundEngine)
              : renderCompounds(inputs, operation === 'compound-svg' ? 'svg' : 'molfile', compoundEngine);
        } else if (operation === 'map-reaction') {
          const sides = JSON.parse(text ?? '{}') as { reactants: MoleculeDto[]; products: MoleculeDto[] };
          value = map_reaction(sides.reactants, sides.products);
        } else if (operation === 'parse') {
          value = parse_any(text ?? '');
          if (value && text?.includes('<CDXML')) (value as MoleculeDto).drawing = parseCdxmlDrawing(text);
          const fields = parseSdfFields(text ?? '');
          if (value && fields.length > 0) (value as MoleculeDto).sdf_fields = fields;
          if (value) value = text?.includes('<CDXML') ? withCdxmlAppearance(text, withCdxmlSru(text, value as MoleculeDto)) : withMolSru(text ?? '', value as MoleculeDto);
        } else {
          if (!molecule) throw new Error('Molecule is required for this analysis operation');
          switch (operation) {
            case 'properties': value = get_properties(molecule); break;
            case 'extended-properties': value = get_extended_properties(molecule); break;
            case 'conformers': value = generate_conformers(molecule); break;
            case 'pka': value = predict_pka(molecule); break;
            case 'mass': value = mass_analysis(molecule); break;
            case 'nmr-estimate': value = nmr_estimate(molecule); break;
            case 'fingerprint': value = get_fingerprint(molecule); break;
            case 'similarity': {
              if (!comparison) throw new Error('Similarity comparison molecule is required');
              value = tanimoto_similarity(get_fingerprint(molecule), get_fingerprint(comparison));
              break;
            }
            case 'canonical-smiles': value = to_canonical_smiles(molecule); break;
            case 'helm': value = to_helm(molecule); break;
            case 'mol-v2000': value = addMolSru(to_mol_v2000(molecule), molecule); break;
            case 'mol-v3000': value = addMolSru(to_mol_v3000(molecule), molecule); break;
            case 'sdf': value = withSdfFields(addMolSru(to_sdf(molecule), molecule), molecule.sdf_fields); break;
            case 'cml': value = to_cml(molecule); break;
            case 'mrv': value = to_mrv(molecule); break;
            case 'mol2': value = to_mol2(molecule); break;
            case 'cxsmiles': value = to_cxsmiles(molecule); break;
            case 'inchi': value = mol_to_inchi(molecule); break;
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
