import { isKet, ketDropsContent } from '../renderer/lib/ket';

/** CDXML import flattens pages and styling into the molecule editor. */
export function confirmStructureImport(text: string, language: string): boolean {
  if (isKet(text) && ketDropsContent(text)) {
    return window.confirm(language === 'ja'
      ? 'KET の S グループや図形の一部は読み込まれません。続けますか？'
      : 'S-groups and some graphics in this KET file are not imported. Continue?');
  }
  if (!/<CDXML(?:\s|>)/.test(text)) return true;
  return window.confirm(language === 'ja'
    ? 'CDXML から分子構造、文字、矢印を読み込みます。書式やその他の図形は保持されません。続けますか？'
    : 'Structures, text and arrows are imported from CDXML. Text styling, other graphics and layout settings are not preserved. Continue?');
}
