import React from 'react';
import { useUIStore } from '../../store/uiStore';

interface ArrowTypeDialogProps {
  onSelect: (type: 'forward' | 'retro' | 'resonance') => void;
  onCancel: () => void;
}

const ARROW_TYPES = [
  { type: 'forward', color: '#4d8dff', hover: '#3d7de5', english: '→ Forward (Standard mechanism)', japanese: '→ 順方向（標準的な機構）' },
  { type: 'retro', color: '#ff6b6b', hover: '#e55555', english: '⇌ Retro (Reverse/equilibrium)', japanese: '⇌ 逆反応（逆方向・平衡）' },
  { type: 'resonance', color: '#51cf66', hover: '#41b556', english: '↔ Resonance (Delocalization)', japanese: '↔ 共鳴（非局在化）' },
] as const;

export function ArrowTypeDialog({ onSelect, onCancel }: ArrowTypeDialogProps) {
  const theme = useUIStore((s) => s.theme);
  const isDark = theme === 'dark';
  const isJapanese = useUIStore((s) => s.language === 'ja');
  const bgColor = isDark ? '#2f3a47' : '#f5f5f5';
  const borderColor = isDark ? '#444' : '#ddd';
  const textColor = isDark ? '#d8deea' : '#333';
  const btnHoverBg = isDark ? '#3a4557' : '#e0e0e0';

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
      }}
      onClick={onCancel}
    >
      <div
        style={{
          backgroundColor: bgColor,
          border: `1px solid ${borderColor}`,
          borderRadius: '8px',
          padding: '24px',
          minWidth: '300px',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ marginBottom: '16px', fontSize: '14px', fontWeight: 'bold', color: textColor }}>
          {isJapanese ? '矢印の種類を選択' : 'Select Arrow Type'}
        </div>
        <div style={{ marginBottom: '16px', fontSize: '12px', color: textColor, opacity: 0.8 }}>
          {isJapanese ? '電子の流れの種類を選んでください。' : 'What type of electron flow?'}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {ARROW_TYPES.map(({ type, color, hover, english, japanese }) => (
            <button
              key={type}
              onClick={() => onSelect(type)}
              style={{
                padding: '10px',
                backgroundColor: color,
                color: 'white',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: '500',
                transition: 'background-color 0.2s',
              }}
              onMouseEnter={(e) => {
                (e.target as HTMLButtonElement).style.backgroundColor = hover;
              }}
              onMouseLeave={(e) => {
                (e.target as HTMLButtonElement).style.backgroundColor = color;
              }}
            >
              {isJapanese ? japanese : english}
            </button>
          ))}
        </div>

        <button
          onClick={onCancel}
          style={{
            marginTop: '12px',
            padding: '8px',
            backgroundColor: 'transparent',
            color: textColor,
            border: `1px solid ${borderColor}`,
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px',
            width: '100%',
            transition: 'background-color 0.2s',
          }}
          onMouseEnter={(e) => {
            (e.target as HTMLButtonElement).style.backgroundColor = btnHoverBg;
          }}
          onMouseLeave={(e) => {
            (e.target as HTMLButtonElement).style.backgroundColor = 'transparent';
          }}
        >
          {isJapanese ? 'キャンセル' : 'Cancel'}
        </button>
      </div>
    </div>
  );
}
