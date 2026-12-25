import { exportLosses } from '../renderer/lib/exportLoss';
import type { MoleculeDto } from '../renderer/store/types';
import * as wasm from '../renderer/wasm/wasmBridge';

type BrowserExportFormat = 'mol' | 'mol-v3000' | 'sdf' | 'cml' | 'cdxml' | 'ket' | 'smiles' | 'svg' | 'png' | 'pdf';

export function confirmBrowserExport(molecule: MoleculeDto, format: BrowserExportFormat, language: string): boolean {
  const ja = language === 'ja';
  if ((format === 'mol' || format === 'sdf') && (molecule.atoms.length > 999 || molecule.bonds.length > 999)) {
    window.alert(ja
      ? 'MOL V2000 と SDF は原子または結合が 999 個を超える構造に対応できません。MOL V3000 を選択してください。'
      : 'MOL V2000 and SDF cannot represent more than 999 atoms or bonds. Choose MOL V3000.');
    return false;
  }
  const chemical = format === 'mol' || format === 'mol-v3000' || format === 'sdf' || format === 'cml' || format === 'cdxml' || format === 'ket' || format === 'smiles';
  let lostLabels = false;
  // Figures show the page's text and arrows; only file formats can lose something.
  let losses = !chemical ? [] : exportLosses(molecule, format === 'sdf' || format === 'cml' || format === 'cdxml' || format === 'ket' ? format : format === 'mol' || format === 'mol-v3000' ? 'mol-v2000' : 'smiles');
  if ((format === 'mol' || format === 'mol-v3000' || format === 'sdf') && losses.some((loss) => loss.code === 'wildcard' || loss.code === 'isotope')) {
    try {
      const text = format === 'mol-v3000' ? wasm.toMolV3000(molecule) : format === 'sdf' ? wasm.toSdf(molecule) : wasm.toMolV2000(molecule);
      const roundTrip = wasm.parseMolecule(text);
      if (roundTrip.atoms.length === molecule.atoms.length) {
        const preserves = (property: 'isotope' | 'wildcard') => molecule.atoms.every((atom, index) =>
          (atom[property] ?? (property === 'wildcard' ? false : null)) === (roundTrip.atoms[index][property] ?? (property === 'wildcard' ? false : null)));
        // Element lists and G come back as a plain wildcard.
        lostLabels = preserves('wildcard') && molecule.atoms.some((atom, index) => atom.wildcard && /^(\[|G$)/.test(atom.wildcard_label ?? '')
          && atom.wildcard_label !== roundTrip.atoms[index].wildcard_label);
        losses = losses.filter((loss) => (loss.code !== 'wildcard' || !preserves('wildcard')) && (loss.code !== 'isotope' || !preserves('isotope')));
      }
    } catch {
      // Keep the conservative warnings if the round trip cannot be checked.
    }
  }
  const japanese: Record<string, string> = {
    drawing: 'テキスト、矢印、括弧などの描画要素は保存されません。',
    'sdf-data': 'SDFの属性データは、SDFかセッション以外の形式には保存されません。',
    wildcard: 'ワイルドカード原子は炭素として保存されます。',
    isotope: '同位体の指定は保存されません。',
  };
  const warnings = losses.map((loss) => ja ? (japanese[loss.code] ?? loss.message) : loss.message);
  // Wildcard molecules take the plain CML writer, which has no stereo or maps.
  const plainCml = format === 'cml' && molecule.atoms.some((atom) => atom.wildcard);
  if (plainCml && molecule.bonds.some((bond) => bond.stereo !== 0)) {
    warnings.push(ja ? '立体化学の指定は CML に保存されません。' : 'Stereochemistry is not preserved in CML.');
  }
  if (plainCml && molecule.atoms.some((atom) => atom.atom_map !== 0)) {
    warnings.push(ja ? '原子マップ番号は CML に保存されません。' : 'Atom mapping numbers are not preserved in CML.');
  }
  if (lostLabels) {
    warnings.push(ja
      ? '元素リストと G のラベルは失われ、ワイルドカード（*）になります。'
      : 'Element lists and G labels are lost and become wildcards (*).');
  }
  if (format === 'smiles' && molecule.atoms.length > 0) {
    if (molecule.atoms.some((atom) => atom.wildcard && atom.wildcard_label && atom.wildcard_label !== '*')) {
      warnings.push(ja
        ? 'R基や汎用クエリのラベルは失われ、ワイルドカード（*）になります。'
        : 'R-group and generic query labels are lost and become wildcards (*).');
    }
    warnings.push(ja ? 'SMILESには構造式の座標が保存されません。' : 'SMILES does not preserve drawing coordinates.');
  }
  if (warnings.length === 0) return true;
  return window.confirm([
    ja ? '書き出し時に次の情報が失われます。' : 'The export will lose the following information.',
    ...warnings.map((warning) => `• ${warning}`),
    '',
    ja ? '続けますか？' : 'Continue?',
  ].join('\n'));
}
