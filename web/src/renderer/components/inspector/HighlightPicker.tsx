import React from 'react';
import { HIGHLIGHT_COLORS } from '../../lib/appearance';
import { useUIStore } from '../../store/uiStore';
import { inspectorColors } from './inspectorColors';

/** Colour of the selected atom or bond; none keeps the usual colour. */
export function HighlightPicker({ color, onPick }: { color: string | undefined; onPick: (color: string | undefined) => void }) {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const { labelColor, inputBorder } = inspectorColors(theme);
  const label = language === 'ja' ? '強調色' : language === 'zh' ? '高亮颜色' : 'Highlight';
  const none = language === 'ja' ? 'なし' : language === 'zh' ? '无' : 'None';
  return (
    <div>
      <div style={{ fontSize: '11px', color: labelColor, marginBottom: '6px' }}>{label}</div>
      <div role="group" aria-label={label} style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
        {[undefined, ...HIGHLIGHT_COLORS].map((value) => (
          <button
            key={value ?? 'none'}
            type="button"
            title={value ?? none}
            aria-label={value ? `${label} ${value}` : `${label}: ${none}`}
            aria-pressed={(color ?? undefined) === value}
            onClick={() => onPick(value)}
            style={{ width: '22px', height: '22px', padding: 0, borderRadius: '3px', cursor: 'pointer', background: value ?? 'transparent', border: (color ?? undefined) === value ? '2px solid #4d8dff' : `1px solid ${inputBorder}`, color: labelColor }}
          >{value ? '' : '×'}</button>
        ))}
      </div>
    </div>
  );
}
