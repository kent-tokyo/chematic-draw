import React from 'react';
import { AppLanguage } from '../../store/uiStore';

// Hoisted out of InspectorPanel's render body: defining a component inline
// in a render function gives it a new identity every render, so React
// unmounts and remounts its whole subtree each time — for SmartsSection
// specifically, that meant the search <input> got recreated (and lost
// keyboard focus) after every single keystroke, since typing triggers the
// parent state update that re-renders InspectorPanel.
export function FunctionalGroupsSection({
  bgColor,
  labelColor,
  textColor,
  language,
  functionalGroups,
}: {
  bgColor: string;
  labelColor: string;
  textColor: string;
  language: AppLanguage;
  functionalGroups: string[];
}) {
  return (
    <div style={{ padding: '12px', backgroundColor: bgColor, borderRadius: '4px', border: `1px solid ${labelColor}` }}>
      <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginBottom: '8px' }}>
        {language === 'ja' ? '官能基' : 'Functional groups'}
      </div>
      {functionalGroups.length === 0 ? (
        <div style={{ fontSize: '10px', color: labelColor }}>{language === 'ja' ? '検出なし' : 'None detected'}</div>
      ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {functionalGroups.map((group, i) => (
            <div
              key={i}
              style={{
                fontSize: '9px',
                backgroundColor: '#4d8dff',
                color: 'white',
                padding: '4px 8px',
                borderRadius: '12px',
                whiteSpace: 'nowrap',
              }}
            >
              {group.replace(/[()]/g, '')}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ValidationSection({
  bgColor,
  labelColor,
  textColor,
  language,
  validationErrors,
  validationWarnings,
}: {
  bgColor: string;
  labelColor: string;
  textColor: string;
  language: AppLanguage;
  validationErrors: string[];
  validationWarnings: string[];
}) {
  return (
    <div style={{ padding: '12px', backgroundColor: bgColor, borderRadius: '4px', border: `1px solid ${labelColor}` }}>
      <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginBottom: '8px' }}>
        {language === 'ja' ? '検証' : 'Validation'}
      </div>
      {validationErrors.length === 0 ? (
        <div style={{ fontSize: '10px', color: '#58c97a' }}>✓ {language === 'ja' ? 'エラーなし' : 'No errors'}</div>
      ) : (
        <div style={{ fontSize: '10px', color: '#f26d6d' }}>
          {validationErrors.map((err, i) => (
            <div key={i}>{err}</div>
          ))}
        </div>
      )}
      {validationWarnings.length > 0 && (
        <div style={{ fontSize: '10px', color: '#e0a030', marginTop: '6px' }}>
          {validationWarnings.map((warning, i) => (
            <div key={i}>⚠ {warning}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function SmartsSection({
  bgColor,
  labelColor,
  textColor,
  theme,
  language,
  smartsPattern,
  setSmartsPattern,
  smartsMatches,
  smartsStatus,
  handleSmartsSearch,
  selectSmartsMatches,
}: {
  bgColor: string;
  labelColor: string;
  textColor: string;
  theme: string;
  language: AppLanguage;
  smartsPattern: string;
  setSmartsPattern: (value: string) => void;
  smartsMatches: number[];
  smartsStatus: string;
  handleSmartsSearch: () => void;
  selectSmartsMatches: () => void;
}) {
  return (
    <div style={{ padding: '12px', backgroundColor: bgColor, borderRadius: '4px', border: `1px solid ${labelColor}` }}>
      <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginBottom: '8px' }}>
        {language === 'ja' ? 'SMARTS検索' : 'SMARTS search'}
      </div>
      <input
        type="text"
        placeholder={language === 'ja' ? '例：[#6]1:[#6]:[#6]:[#6]:[#6]:1' : 'e.g., [#6]1:[#6]:[#6]:[#6]:[#6]:[#6]:1'}
        value={smartsPattern}
        onChange={(e) => setSmartsPattern(e.target.value)}
        onKeyPress={(e) => e.key === 'Enter' && handleSmartsSearch()}
        style={{
          width: '100%',
          padding: '6px',
          border: `1px solid ${labelColor}`,
          borderRadius: '3px',
          backgroundColor: theme === 'dark' ? '#1e2530' : '#f9f9f9',
          color: textColor,
          fontSize: '10px',
          boxSizing: 'border-box',
        }}
      />
      <button
        onClick={handleSmartsSearch}
        style={{
          marginTop: '6px',
          width: '100%',
          padding: '6px',
          backgroundColor: '#4d8dff',
          color: 'white',
          border: 'none',
          borderRadius: '3px',
          fontSize: '10px',
          cursor: 'pointer',
        }}
      >
        {language === 'ja' ? '検索' : 'Search'}
      </button>
      {smartsMatches.length > 0 && (
        <>
          <div style={{ marginTop: '6px', fontSize: '10px', color: textColor }}>
            {language === 'ja' ? `${smartsMatches.length}個の原子が一致` : `Found ${smartsMatches.length} atoms matching`}
          </div>
          <button
            type="button"
            data-testid="select-smarts-matches"
            onClick={selectSmartsMatches}
            style={{
              marginTop: '6px',
              width: '100%',
              padding: '6px',
              backgroundColor: 'transparent',
              color: textColor,
              border: `1px solid ${labelColor}`,
              borderRadius: '3px',
              fontSize: '10px',
              cursor: 'pointer',
            }}
          >
            {language === 'ja' ? '一致した原子を選択' : 'Select matching atoms'}
          </button>
        </>
      )}
      {smartsStatus && <div role="status" style={{ marginTop: '6px', fontSize: '10px', color: textColor }}>{smartsStatus}</div>}
    </div>
  );
}
