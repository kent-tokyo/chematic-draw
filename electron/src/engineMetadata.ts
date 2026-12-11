// Keep the runtime engine identity in one place for the Electron main and
// renderer bundles. The public contract repeats the literal in its type
// declarations so consumers do not need to import Electron code.
export const APP_NAME = 'chematic-draw' as const;
export const ENGINE_VERSION = '1.3.4' as const;
export const ENGINE_ID = `chematic ${ENGINE_VERSION}` as const;
export const LEGACY_ENGINE_IDS = ['chematic 1.0.12', 'chematic 1.0.19', 'chematic 1.0.25', 'chematic 1.0.26', 'chematic 1.0.31', 'chematic 1.0.36', 'chematic 1.0.38', 'chematic 1.0.40', 'chematic 1.1.0', 'chematic 1.1.1', 'chematic 1.2.0', 'chematic 1.2.1', 'chematic 1.2.3', 'chematic 1.2.6', 'chematic 1.2.7', 'chematic 1.2.11'] as const;

export function isCompatibleEngineId(value: unknown): value is typeof ENGINE_ID | (typeof LEGACY_ENGINE_IDS)[number] {
  return value === ENGINE_ID || LEGACY_ENGINE_IDS.some((engineId) => value === engineId);
}
