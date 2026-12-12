import { exportLosses } from '../renderer/lib/exportLoss';
import type { MoleculeDto } from '../renderer/store/types';
import * as wasm from '../renderer/wasm/wasmBridge';

type BrowserExportFormat = 'mol' | 'smiles' | 'svg' | 'png' | 'pdf';

export function confirmBrowserExport(molecule: MoleculeDto, format: BrowserExportFormat, language: string): boolean {
  const ja = language === 'ja';
  let losses = exportLosses(molecule, format === 'mol' ? 'mol-v2000' : 'smiles')
    .filter((loss) => format === 'mol' || format === 'smiles' || loss.code === 'drawing');
  if (format === 'mol' && losses.some((loss) => loss.code === 'wildcard' || loss.code === 'isotope')) {
    try {
      const roundTrip = wasm.parseMolecule(wasm.toMolV2000(molecule));
      if (roundTrip.atoms.length === molecule.atoms.length) {
        const preserves = (property: 'isotope' | 'wildcard') => molecule.atoms.every((atom, index) =>
          (atom[property] ?? (property === 'wildcard' ? false : null)) === (roundTrip.atoms[index][property] ?? (property === 'wildcard' ? false : null)));
        losses = losses.filter((loss) => (loss.code !== 'wildcard' || !preserves('wildcard')) && (loss.code !== 'isotope' || !preserves('isotope')));
      }
    } catch {
      // Keep the conservative warnings if the round trip cannot be checked.
    }
  }
  const japanese: Record<string, string> = {
    drawing: 'テキスト、矢印、括弧などの描画要素は保存されません。',
    wildcard: 'ワイルドカード原子は炭素として保存されます。',
    isotope: '同位体の指定は保存されません。',
  };
  const warnings = losses.map((loss) => ja ? (japanese[loss.code] ?? loss.message) : loss.message);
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
