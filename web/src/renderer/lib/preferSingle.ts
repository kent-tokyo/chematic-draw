/**
 * Keeps single compounds when a name also records mixtures or salts, so that
 * "アセトアミノフェン" does not offer its combination with codeine.
 */
export function preferSingleCompounds(smiles: string[]): string[] {
  const single = smiles.filter((item) => !item.includes('.'));
  return single.length > 0 ? single : smiles;
}
