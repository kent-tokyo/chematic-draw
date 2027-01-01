import { MoleculeDto } from '../store/types';
import { validateMoleculeDocument } from './documentCommands';
import { APP_NAME, ENGINE_ID, isCompatibleEngineId } from '../../engineMetadata';
import type { SessionBundle as ContractSessionBundle } from '../../../../packages/chematic-contract/src/index';
export type { SessionBundle } from '../../../../packages/chematic-contract/src/index';

export const SESSION_BUNDLE_SCHEMA = 'chematic-draw/session-bundle';
export const SESSION_BUNDLE_VERSION = 2;
export const DOCUMENT_SCHEMA_VERSION = 1;
export const MAX_SESSION_BUNDLE_TEXT_LENGTH = 10_000_000;
export const MAX_SESSION_SOURCE_PATH_LENGTH = 4_096;

type SessionBundle = ContractSessionBundle;

interface VersionedInputBundle {
  schema?: unknown;
  schema_version?: unknown;
  app?: SessionBundle['app'];
  source?: SessionBundle['source'];
  molecule?: MoleculeDto;
  document?: SessionBundle['document'];
  provenance?: SessionBundle['provenance'];
}

function stableMoleculeJson(molecule: MoleculeDto): string {
  return JSON.stringify({
    atoms: molecule.atoms.map((atom) => ({
      atom_map: atom.atom_map, charge: atom.charge, display_label: atom.display_label ?? null,
      element: atom.element, hydrogen_count: atom.hydrogen_count ?? null, id: atom.id,
      isotope: atom.isotope ?? null, wildcard: atom.wildcard ?? false,
      // Only present when set, so bundles written before labels existed keep their hash.
      ...(atom.wildcard_label ? { wildcard_label: atom.wildcard_label } : {}),
      ...(atom.radical ? { radical: atom.radical } : {}),
      ...(atom.ket ? { ket: atom.ket } : {}),
      ...(atom.ket_node === undefined ? {} : { ket_node: atom.ket_node }),
      ...(atom.color ? { color: atom.color } : {}),
      x: atom.x, y: atom.y,
    })),
    bonds: molecule.bonds.map((bond) => ({ from: bond.from, id: bond.id, order: bond.order, stereo: bond.stereo, to: bond.to, ...(bond.either ? { either: true } : {}), ...(bond.ket ? { ket: bond.ket } : {}), ...(bond.color ? { color: bond.color } : {}), ...(bond.style ? { style: bond.style } : {}), ...(bond.query ? { query: bond.query } : {}) })),
    ...(molecule.drawing === undefined ? {} : { drawing: molecule.drawing }),
    ...(molecule.sdf_fields === undefined ? {} : { sdf_fields: molecule.sdf_fields }),
    ...(molecule.ket === undefined ? {} : { ket: molecule.ket }),
    ...(molecule.sru === undefined ? {} : { sru: molecule.sru }),
    ...(molecule.sgroups === undefined ? {} : { sgroups: molecule.sgroups }),
  });
}

// This is a deterministic review fingerprint, not a signing primitive.
function structureHash(molecule: MoleculeDto): string {
  let hash = 0x811c9dc5;
  for (const character of stableMoleculeJson(molecule)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fnv1a-32:${hash.toString(16).padStart(8, '0')}`;
}

export function createSessionBundle(molecule: MoleculeDto, filePath: string | null): SessionBundle {
  const moleculeErrors = validateMoleculeDocument(molecule);
  if (moleculeErrors.length > 0) {
    throw new Error(`Cannot create session bundle from an invalid molecule: ${moleculeErrors.join('; ')}`);
  }
  if (filePath !== null && (typeof filePath !== 'string' || filePath.length > MAX_SESSION_SOURCE_PATH_LENGTH)) {
    throw new Error('Cannot create session bundle with an invalid source path.');
  }
  return {
    schema: SESSION_BUNDLE_SCHEMA,
    schema_version: SESSION_BUNDLE_VERSION,
    app: { name: APP_NAME, engine: ENGINE_ID },
    source: { file_path: filePath },
    document: { schema_version: DOCUMENT_SCHEMA_VERSION, molecule },
    provenance: { operation: 'export-session-bundle', structure_hash: structureHash(molecule) },
  };
}

function isMolecule(value: unknown): value is MoleculeDto {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as { atoms?: unknown; bonds?: unknown };
  return Array.isArray(candidate.atoms) && Array.isArray(candidate.bonds);
}

function hasValidBundleMetadata(bundle: VersionedInputBundle): boolean {
  if (!bundle.app || typeof bundle.app !== 'object' || bundle.app.name !== APP_NAME || !isCompatibleEngineId(bundle.app.engine)) return false;
  if (!bundle.document || bundle.document.schema_version !== DOCUMENT_SCHEMA_VERSION) return false;
  if (!bundle.source || typeof bundle.source !== 'object') return false;
  const filePath = bundle.source.file_path;
  if (filePath !== null && (typeof filePath !== 'string' || filePath.length > MAX_SESSION_SOURCE_PATH_LENGTH)) return false;
  return bundle.provenance?.operation === 'export-session-bundle'
    && typeof bundle.provenance.structure_hash === 'string'
    && /^fnv1a-32:[0-9a-f]{8}$/.test(bundle.provenance.structure_hash);
}

export function parseSessionBundle(text: string): SessionBundle {
  if (text.length > MAX_SESSION_BUNDLE_TEXT_LENGTH) {
    throw new Error(`Session bundle exceeds the ${MAX_SESSION_BUNDLE_TEXT_LENGTH.toLocaleString()} character limit.`);
  }
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Session bundle is not valid JSON.'); }
  if (!value || typeof value !== 'object') throw new Error('Session bundle must be a JSON object.');
  const bundle = value as VersionedInputBundle;
  if (bundle.schema !== SESSION_BUNDLE_SCHEMA) {
    throw new Error('Unsupported or unrecognized session bundle.');
  }
  const normalized = bundle.schema_version === 1
    ? migrateV1Bundle(bundle)
    : bundle.schema_version === SESSION_BUNDLE_VERSION ? bundle : null;
  if (!normalized || !hasValidBundleMetadata(normalized) || !isMolecule(normalized.document.molecule)) {
    throw new Error('Session bundle does not contain a molecule.');
  }
  const errors = validateMoleculeDocument(normalized.document.molecule);
  if (errors.length > 0) throw new Error(`Session bundle contains an invalid molecule: ${errors.join('; ')}`);
  if (normalized.provenance?.structure_hash !== structureHash(normalized.document.molecule)) {
    throw new Error('Session bundle provenance hash does not match the molecule.');
  }
  return {
    ...normalized,
    // Keep files written by the previous engine readable, but expose the
    // current producer metadata after validation so a subsequent save does
    // not perpetuate the legacy engine identifier.
    app: { name: APP_NAME, engine: ENGINE_ID },
  } as SessionBundle;
}

function migrateV1Bundle(bundle: VersionedInputBundle): SessionBundle | null {
  const molecule = bundle.molecule;
  if (!isMolecule(molecule)) return null;
  return {
    schema: SESSION_BUNDLE_SCHEMA,
    schema_version: SESSION_BUNDLE_VERSION,
    // v1 stored the producer metadata at the top level and may have been
    // written by an older chematic engine. The v2 envelope describes the
    // current reader, so normalize metadata rather than carrying stale
    // values into v2 validation.
    app: { name: APP_NAME, engine: ENGINE_ID },
    source: bundle.source ?? { file_path: null },
    document: { schema_version: DOCUMENT_SCHEMA_VERSION, molecule },
    provenance: bundle.provenance ?? { operation: 'export-session-bundle', structure_hash: structureHash(molecule) },
  };
}

export function serializeSessionBundle(molecule: MoleculeDto, filePath: string | null): string {
  return `${JSON.stringify(createSessionBundle(molecule, filePath), null, 2)}\n`;
}
