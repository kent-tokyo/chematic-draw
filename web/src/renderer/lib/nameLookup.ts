/**
 * Compound names to structures. Japanese, Chinese and Korean names come from
 * an offline table; anything else is asked of PubChem, only when the user says
 * so, because the name leaves the machine.
 */
// The glue code is small; the table inside the .wasm is only fetched on use.
import initNames, * as names from '../../wasm/names/names_wasm';

let ready: Promise<unknown> | null = null;

/**
 * Keeps single compounds when a name also records mixtures or salts, so that
 * "アセトアミノフェン" does not offer its combination with codeine.
 */
export function preferSingleCompounds(smiles: string[]): string[] {
  const single = smiles.filter((item) => !item.includes('.'));
  return single.length > 0 ? single : smiles;
}

export async function offlineStructures(name: string): Promise<string[]> {
  ready ??= initNames().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  await ready;
  return preferSingleCompounds(JSON.parse(names.lookup_name(name)) as string[]);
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
