import React from 'react';
import { BOND_STEREO } from '../../../../../packages/chematic-contract/src/index';
import { useUIStore } from '../../store/uiStore';
import { BondDto } from '../../store/types';
import { inspectorColors } from './inspectorColors';
import { HighlightPicker } from './HighlightPicker';
import { BOND_STYLES } from '../../lib/appearance';

const STYLE_NAMES = {
  en: { plain: 'Plain', bold: 'Bold', dashed: 'Dashed', wavy: 'Wavy', dative: 'Dative (arrow)', label: 'Line style' },
  ja: { plain: '標準', bold: '太線', dashed: '破線', wavy: '波線', dative: '配位結合（矢印）', label: '線の種類' },
  zh: { plain: '默认', bold: '粗线', dashed: '虚线', wavy: '波浪线', dative: '配位键（箭头）', label: '线型' },
};

interface BondPropertiesProps {
  bond: BondDto;
  onUpdate: <K extends keyof BondDto>(key: K, value: BondDto[K]) => void;
}

export function BondProperties({ bond, onUpdate }: BondPropertiesProps) {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const { textColor, labelColor, inputBg, inputBorder } = inspectorColors(theme);

  return (
    <>
      <div>
        <label htmlFor="inspector-bond-order" style={{ fontSize: '11px', color: labelColor }}>{language === 'ja' ? '結合次数' : 'Bond order'}</label>
        <select
          id="inspector-bond-order"
          aria-label={language === 'ja' ? '結合次数' : 'Bond order'}
          value={bond.order}
          onChange={(e) => onUpdate('order', parseInt(e.target.value))}
          style={{
            width: '100%',
            padding: '6px',
            border: `1px solid ${inputBorder}`,
            borderRadius: '3px',
            backgroundColor: inputBg,
            color: textColor,
            fontSize: '11px',
            boxSizing: 'border-box',
          }}
        >
          <option value={1}>{language === 'ja' ? '単結合' : 'Single'}</option>
          <option value={2}>{language === 'ja' ? '二重結合' : 'Double'}</option>
          <option value={3}>{language === 'ja' ? '三重結合' : 'Triple'}</option>
          <option value={4}>{language === 'ja' ? '芳香族' : 'Aromatic'}</option>
          <option value={0}>{language === 'ja' ? '水素結合' : 'Hydrogen bond'}</option>
        </select>
      </div>

      <div>
        <label style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
          {language === 'ja' ? '立体化学' : 'Stereo'}
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
          {[
            { label: language === 'ja' ? 'なし' : 'None', value: BOND_STEREO.None },
            { label: language === 'ja' ? '⌟ 太線くさび' : '⌟ Wedge', value: BOND_STEREO.WedgeUp },
            { label: language === 'ja' ? '⌞ 破線くさび' : '⌞ Dash', value: BOND_STEREO.WedgeDown },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => onUpdate('stereo', opt.value)}
              style={{
                padding: '6px',
                border: `1px solid ${inputBorder}`,
                borderRadius: '3px',
                backgroundColor: (bond.stereo ?? 0) === opt.value ? '#4d8dff' : inputBg,
                color: (bond.stereo ?? 0) === opt.value ? 'white' : textColor,
                fontSize: '11px',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {bond.order === 1 && !bond.stereo && (
        <div>
          <label htmlFor="inspector-bond-style" style={{ fontSize: '11px', color: labelColor }}>{(STYLE_NAMES[language as 'en' | 'ja' | 'zh'] ?? STYLE_NAMES.en).label}</label>
          <select
            id="inspector-bond-style"
            value={bond.style ?? ''}
            onChange={(e) => onUpdate('style', (e.target.value || undefined) as BondDto['style'])}
            style={{ width: '100%', padding: '6px', border: `1px solid ${inputBorder}`, borderRadius: '3px', backgroundColor: inputBg, color: textColor, fontSize: '11px', boxSizing: 'border-box' }}
          >
            {(['', ...BOND_STYLES] as const).map((value) => <option key={value} value={value}>{(STYLE_NAMES[language as 'en' | 'ja' | 'zh'] ?? STYLE_NAMES.en)[value || 'plain']}</option>)}
          </select>
        </div>
      )}

      <HighlightPicker color={bond.color} onPick={(color) => onUpdate('color', color)} />

      <div style={{ fontSize: '10px', color: labelColor, padding: '8px', backgroundColor: theme === 'dark' ? '#2f3a47' : '#f3f5f8', borderRadius: '3px' }}>
        <strong>{language === 'ja' ? '結合ID:' : 'Bond ID:'}</strong> {bond.id}
        <br />
        <strong>{language === 'ja' ? '始点:' : 'From:'}</strong> {bond.from} <strong>{language === 'ja' ? '終点:' : 'To:'}</strong> {bond.to}
      </div>
    </>
  );
}
