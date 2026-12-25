import { MoleculeDto, ReactionSchemeContext } from '../renderer/store/types';
import { moleculeFingerprint } from '../renderer/lib/moleculeKey';
import { createSessionBundle, serializeSessionBundle, parseSessionBundle } from '../renderer/lib/sessionBundle';
import { exportSchemeAsJSON, importSchemeFromJSON } from '../renderer/lib/schemeExport';

export const MAX_RECOVERY_TEXT_LENGTH = 10_000_000;

export function documentFingerprint(molecule: MoleculeDto, scheme: ReactionSchemeContext | null): string {
  const authoredScheme = scheme && (scheme.title || scheme.description || scheme.steps.length > 0) ? scheme : null;
  // Joined by hand: stringifying the molecule text again would escape all of it on every drag frame.
  return `[${moleculeFingerprint(molecule)},${JSON.stringify(authoredScheme)}]`;
}

export function serializeBrowserSession(molecule: MoleculeDto, scheme: ReactionSchemeContext | null): string {
  const bundle = {
    schema: 'chematic-draw/browser-session',
    schema_version: 1,
    session: JSON.parse(serializeSessionBundle(molecule, null)),
    reaction_document: scheme ? JSON.parse(exportSchemeAsJSON(scheme, null, null, null)) : null,
  };
  const text = `${JSON.stringify(bundle, null, 2)}\n`;
  parseBrowserSession(text);
  return text;
}

export function parseBrowserSession(text: string): { molecule: MoleculeDto; scheme: ReactionSchemeContext | null; desktopRecovery: boolean } {
  if (text.length > MAX_RECOVERY_TEXT_LENGTH) throw new Error('Session bundle is too large.');
  const bundle = JSON.parse(text);
  if (bundle && typeof bundle === 'object' && !Array.isArray(bundle) && bundle.schema === undefined && bundle.molecule !== undefined) {
    if (bundle.filePath !== undefined && bundle.filePath !== null && (typeof bundle.filePath !== 'string' || bundle.filePath.length > 4096)) {
      throw new Error('Invalid desktop recovery file path.');
    }
    return { molecule: createSessionBundle(bundle.molecule, null).document.molecule, scheme: null, desktopRecovery: true };
  }
  if (bundle?.schema !== 'chematic-draw/browser-session') {
    return { molecule: parseSessionBundle(text).document.molecule, scheme: null, desktopRecovery: false };
  }
  if (bundle.schema_version !== 1) throw new Error('Unsupported browser session version.');
  const molecule = parseSessionBundle(JSON.stringify(bundle.session)).document.molecule;
  if (bundle.reaction_document === null) return { molecule, scheme: null, desktopRecovery: false };
  const scheme = importSchemeFromJSON(JSON.stringify(bundle.reaction_document));
  if (!scheme) throw new Error('Invalid reaction document in session bundle.');
  return { molecule, scheme, desktopRecovery: false };
}
