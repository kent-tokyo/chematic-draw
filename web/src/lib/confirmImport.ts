/** CDXML import flattens pages and styling into the molecule editor. */
export function confirmStructureImport(text: string, language: string): boolean {
  if (!/<CDXML(?:\s|>)/.test(text)) return true;
  return window.confirm(language === 'ja'
    ? 'CDXML から分子構造、文字、矢印を読み込みます。書式やその他の図形は保持されません。続けますか？'
    : 'Structures, text and arrows are imported from CDXML. Text styling, other graphics and layout settings are not preserved. Continue?');
}
