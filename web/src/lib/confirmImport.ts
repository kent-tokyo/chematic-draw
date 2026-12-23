import { isKet, ketSimplifiesContent } from '../renderer/lib/ket';

/** CDXML import flattens pages and styling into the molecule editor. */
export function confirmStructureImport(text: string, language: string, keepsCdxml = false): boolean {
  if (isKet(text) && ketSimplifiesContent(text)) {
    return window.confirm(language === 'ja'
      ? 'この KET のクエリ結合、配位結合、原子リストなどは単純な形で表示します。KET で保存すれば元のまま残ります。続けますか？'
      : 'Query and coordination bonds and atom lists in this KET file are shown in a simpler form. Saving as KET keeps them. Continue?');
  }
  if (!/<CDXML(?:\s|>)/.test(text)) return true;
  if (keepsCdxml) {
    return window.confirm(language === 'ja'
      ? 'CDXML から分子構造、文字、矢印を読み込みます。書式やその他の図形はエディタや他の形式には保持されません。CDXML で書き出すと、編集内容が許す範囲で元の内容を残します。続けますか？'
      : 'Structures, text and arrows are imported from CDXML. Text styling, other graphics and layout settings are not preserved in the editor or in other formats. A CDXML export keeps them where your edits allow it. Continue?');
  }
  return window.confirm(language === 'ja'
    ? 'CDXML から分子構造、文字、矢印を読み込みます。書式やその他の図形は保持されません。続けますか？'
    : 'Structures, text and arrows are imported from CDXML. Text styling, other graphics and layout settings are not preserved. Continue?');
}
