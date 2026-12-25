/**
 * Compound names to structures. Japanese, Chinese, Korean and common English
 * names come from offline tables, systematic English names from the engine; anything else is asked of PubChem, only when the user says
 * so, because the name leaves the machine.
 */
// The glue code is small; each .wasm is only fetched on use.
import initRules, * as rules from '../../wasm/names/names_wasm';
import initCjk, * as cjk from '../../wasm/names-cjk/names_cjk';
import initEnglish, * as english from '../../wasm/names-en/names_en';

/** Loads a module once; a failed download is tried again on the next use. */
function once(init: () => Promise<unknown>): () => Promise<unknown> {
  let ready: Promise<unknown> | null = null;
  return () => (ready ??= init().catch((error: unknown) => {
    ready = null;
    throw error;
  }));
}
const loadRules = once(() => initRules());
const loadCjk = once(() => initCjk());
const loadEnglish = once(() => initEnglish());

/** Only plain Latin text can be in the English table or be an English name. */
const isLatin = (name: string): boolean => /^[\x20-\x7e]*$/.test(name);

/**
 * Keeps single compounds when a name also records mixtures or salts, so that
 * "アセトアミノフェン" does not offer its combination with codeine.
 */
export function preferSingleCompounds(smiles: string[]): string[] {
  const single = smiles.filter((item) => !item.includes('.'));
  return single.length > 0 ? single : smiles;
}

/**
 * Starts the download of the table most likely to be asked, before the name has
 * been typed. A failure is left for the lookup to report.
 */
export function prepareNameLookup(language: string): void {
  void (language === 'ja' || language === 'zh' ? loadCjk : loadEnglish)().catch(() => undefined);
}

/**
 * Offline lookup, one download at a time: the English table, then the naming
 * rules (systematic names), and the Japanese/Chinese/Korean table, which also
 * records some Latin codes, only when neither knows the name.
 */
export async function localStructures(name: string): Promise<string[]> {
  if (isLatin(name)) {
    await loadEnglish();
    const found = JSON.parse(english.lookup_name(name)) as string[];
    if (found.length > 0) return preferSingleCompounds(found);
    await loadRules();
    const read = rules.english_name_to_smiles(name);
    if (read) return [read];
  }
  await loadCjk();
  return preferSingleCompounds(JSON.parse(cjk.lookup_name(name)) as string[]);
}

export async function pubchemStructures(name: string, fetcher: typeof fetch = fetch): Promise<string[]> {
  const response = await fetcher(
    `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(name)}/property/SMILES/JSON`,
  );
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`PubChem request failed: ${response.status}`);
  const body = await response.json() as { PropertyTable?: { Properties?: Array<{ SMILES?: string; IsomericSMILES?: string }> } };
  const found = (body.PropertyTable?.Properties ?? []).flatMap((item) => item.SMILES ?? item.IsomericSMILES ?? []);
  return preferSingleCompounds([...new Set(found)]);
}
