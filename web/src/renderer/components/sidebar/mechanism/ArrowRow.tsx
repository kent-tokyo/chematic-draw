import React from 'react';
import { useUIStore } from '../../../store/uiStore';
import { MechanismArrow } from '../../../store/types';

const getArrowTypeLabel = (type: 'forward' | 'retro' | 'resonance'): string => {
  const labels = { forward: '→', retro: '⇌', resonance: '↔' };
  return labels[type];
};

interface ArrowRowProps {
  arrow: MechanismArrow;
  isSelected: boolean;
  atomLabel: (atomId: number) => string;
  onToggle: () => void;
  onChangeType: (type: 'forward' | 'retro' | 'resonance') => void;
  onRemove: () => void;
  onChangeLabel: (label: string) => void;
}

/** One arrow in the list, with its label editor when selected. */
export function ArrowRow({ arrow, isSelected, atomLabel: getAtomLabel, onToggle, onChangeType, onRemove, onChangeLabel }: ArrowRowProps) {
  const isDark = useUIStore((s) => s.theme === 'dark');
  const isJapanese = useUIStore((s) => s.language === 'ja');
  const bgColor = isDark ? '#1e1e1e' : '#ffffff';
  const borderColor = isDark ? '#444' : '#ddd';
  const textColor = isDark ? '#d8deea' : '#333';
  const labelColor = isDark ? '#999' : '#666';
  const accentColor = '#4d8dff';
  const deleteColor = '#d94545';

  return (
    <div
      style={{
        padding: '8px',
        border: `1px solid ${isSelected ? accentColor : borderColor}`,
        borderRadius: '4px',
        backgroundColor: isDark ? '#2f3a47' : '#f9f9f9',
        cursor: 'pointer',
      }}
    >
      {/* Main arrow row - clickable to select */}
      <div
        onClick={() => onToggle()}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: '11px',
          color: textColor,
          transition: 'background-color 0.2s',
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLDivElement).style.backgroundColor = isDark ? '#3a4f62' : '#f0f0f0';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLDivElement).style.backgroundColor = 'transparent';
        }}
      >
        <span>
          {getAtomLabel(arrow.sourceAtomId)} {getArrowTypeLabel(arrow.type)} {getAtomLabel(arrow.sinkAtomId)}
        </span>
        <div style={{ display: 'flex', gap: '4px' }}>
          <select
            value={arrow.type}
            onChange={(e) => {
              onChangeType(e.target.value as MechanismArrow['type']);
              e.stopPropagation();
            }}
            style={{
              padding: '2px 4px',
              fontSize: '9px',
              border: `1px solid ${borderColor}`,
              borderRadius: '2px',
              backgroundColor: bgColor,
              color: textColor,
              cursor: 'pointer',
            }}
          >
            <option value="forward">→</option>
            <option value="retro">⇌</option>
            <option value="resonance">↔</option>
          </select>
          <button
            onClick={(e) => {
              onRemove();
              e.stopPropagation();
            }}
            style={{
              padding: '2px 6px',
              backgroundColor: deleteColor,
              color: 'white',
              border: 'none',
              borderRadius: '2px',
              cursor: 'pointer',
              fontSize: '9px',
              fontWeight: 'bold',
            }}
          >
            ✕
          </button>
        </div>
      </div>

      {/* Expanded details when selected */}
      {isSelected && (
        <div
          style={{
            marginTop: '8px',
            paddingTop: '8px',
            borderTop: `1px solid ${borderColor}`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ fontSize: '10px', color: labelColor, marginBottom: '6px', fontWeight: 'bold' }}>
            {isJapanese ? 'ラベル（任意）：' : 'Label (optional):'}
          </div>
          <input
            type="text"
            value={arrow.label || ''}
            onChange={(e) => onChangeLabel(e.target.value)}
            placeholder="e.g., H3C+, OH−, H2O"
            style={{
              width: '100%',
              padding: '4px 6px',
              fontSize: '11px',
              border: `1px solid ${borderColor}`,
              borderRadius: '2px',
              backgroundColor: bgColor,
              color: textColor,
              boxSizing: 'border-box',
              marginBottom: '6px',
            }}
          />
          <div style={{ fontSize: '9px', color: labelColor, fontStyle: 'italic' }}>
            {isJapanese ? '図中の矢印に表示されます' : 'Appears on arrow in diagram'}
          </div>
        </div>
      )}
    </div>
  );
}
