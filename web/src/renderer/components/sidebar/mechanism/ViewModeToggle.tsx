import React from 'react';
import { useUIStore } from '../../../store/uiStore';
import { useReactionSchemeStore } from '../../../store/reactionSchemeStore';

/** Switches between editing one step and seeing the whole scheme. */
export function ViewModeToggle() {
  const isDark = useUIStore((s) => s.theme === 'dark');
  const isJapanese = useUIStore((s) => s.language === 'ja');
  const viewMode = useReactionSchemeStore((s) => s.scheme?.viewMode);
  const setViewMode = useReactionSchemeStore((s) => s.setViewMode);
  const borderColor = isDark ? '#444' : '#ddd';
  const textColor = isDark ? '#d8deea' : '#333';
  const accentColor = '#4d8dff';

  return (
    <div
      style={{
        display: 'flex',
        gap: '6px',
        marginBottom: '12px',
        borderBottom: `1px solid ${borderColor}`,
        paddingBottom: '12px',
      }}
    >
      <button
        onClick={() => setViewMode('step')}
        style={{
          flex: 1,
          padding: '6px 8px',
          backgroundColor: viewMode === 'step' ? accentColor : borderColor,
          color: viewMode === 'step' ? 'white' : textColor,
          border: 'none',
          borderRadius: '4px',
          cursor: 'pointer',
          fontSize: '10px',
          fontWeight: 'bold',
          transition: 'background-color 0.2s',
        }}
        onMouseEnter={(e) => {
          if (viewMode !== 'step') {
            (e.target as HTMLButtonElement).style.backgroundColor = isDark ? '#3a5a7a' : '#d0e8ff';
          }
        }}
        onMouseLeave={(e) => {
          if (viewMode !== 'step') {
            (e.target as HTMLButtonElement).style.backgroundColor = borderColor;
          }
        }}
      >
        {isJapanese ? '📋 ステップごと' : '📋 Step-by-Step'}
      </button>
      <button
        onClick={() => setViewMode('scheme')}
        style={{
          flex: 1,
          padding: '6px 8px',
          backgroundColor: viewMode === 'scheme' ? accentColor : borderColor,
          color: viewMode === 'scheme' ? 'white' : textColor,
          border: 'none',
          borderRadius: '4px',
          cursor: 'pointer',
          fontSize: '10px',
          fontWeight: 'bold',
          transition: 'background-color 0.2s',
        }}
        onMouseEnter={(e) => {
          if (viewMode !== 'scheme') {
            (e.target as HTMLButtonElement).style.backgroundColor = isDark ? '#3a5a7a' : '#d0e8ff';
          }
        }}
        onMouseLeave={(e) => {
          if (viewMode !== 'scheme') {
            (e.target as HTMLButtonElement).style.backgroundColor = borderColor;
          }
        }}
      >
        {isJapanese ? '📊 反応全体' : '📊 Full Scheme'}
      </button>
    </div>
  );
}
