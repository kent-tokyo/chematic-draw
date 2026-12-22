/** CDXML import flattens chemical fragments into the molecule editor. */
export function confirmStructureImport(text: string, language: string): boolean {
  if (!/<CDXML(?:\s|>)/.test(text)) return true;
  return window.confirm(language === 'ja'
    ? 'CDXML から分子構造のみを読み込みます。ページ上の文字、矢印、レイアウトなどは保持されません。続けますか？'
    : 'Only molecular structures are imported from CDXML. Page text, arrows, layout and other document content are not preserved. Continue?');
}
