import React from 'react';
import { useUIStore } from '../../../store/uiStore';
import { useMoleculeStore } from '../../../store/moleculeStore';
import { useMechanismStore } from '../../../store/mechanismStore';
import { ArrowSuggestion } from '../../../store/types';

export function SuggestedFlows({ suggestions }: { suggestions: ArrowSuggestion[] }) {
  const isDark = useUIStore((s) => s.theme === 'dark');
  const isJapanese = useUIStore((s) => s.language === 'ja');
  const molecule = useMoleculeStore((s) => s.molecule);
  const textColor = isDark ? '#d8deea' : '#333';
  const labelColor = isDark ? '#999' : '#666';

  const handleCreateFromSuggestion = (suggestion: ArrowSuggestion) => {
    // Set both source and sink atoms directly
    useMechanismStore.getState().setPendingSourceAtomId(suggestion.sourceAtomId);
    useMechanismStore.getState().setPendingSinkAtomId(suggestion.sinkAtomId);
  };

  const handleDismissSuggestion = (index: number) => {
    useMechanismStore.getState().dismissSuggestion(index);
  };

  return (
    <div
      style={{
        padding: '10px',
        backgroundColor: isDark ? '#1a3a4a' : '#e3f2fd',
        border: `1px solid ${isDark ? '#2a5a7a' : '#90caf9'}`,
        borderRadius: '6px',
        marginBottom: '12px',
      }}
    >
      <div
        style={{
          fontSize: '11px',
          fontWeight: 'bold',
          color: isDark ? '#90caf9' : '#1976d2',
          marginBottom: '8px',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
        }}
      >
        <span>💡</span> Suggested Electron Flows
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {suggestions.map((suggestion, index) => {
          const sourceAtom = molecule.atoms.find((a) => a.id === suggestion.sourceAtomId);
          const sinkAtom = molecule.atoms.find((a) => a.id === suggestion.sinkAtomId);
          const confidencePercent = Math.round(suggestion.confidence * 100);

          return (
            <div
              key={index}
              style={{
                padding: '8px',
                backgroundColor: isDark ? '#2a4a5a' : '#ffffff',
                border: `1px solid ${isDark ? '#3a6a8a' : '#bbdefb'}`,
                borderRadius: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '10px',
                gap: '8px',
              }}
            >
              <div style={{ flex: 1 }}>
                <span style={{ color: textColor, fontWeight: '500' }}>
                  {sourceAtom?.element || '?'} → {sinkAtom?.element || '?'}
                </span>
                <div
                  style={{
                    fontSize: '9px',
                    color: labelColor,
                    marginTop: '2px',
                  }}
                >
                  {isJapanese ? '信頼度' : 'Confidence'}: {confidencePercent}%
                </div>
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button
                  onClick={() => handleCreateFromSuggestion(suggestion)}
                  style={{
                    padding: '3px 8px',
                    backgroundColor: '#4CAF50',
                    color: 'white',
                    border: 'none',
                    borderRadius: '2px',
                    cursor: 'pointer',
                    fontSize: '9px',
                    fontWeight: 'bold',
                    whiteSpace: 'nowrap',
                  }}
                  onMouseEnter={(e) => {
                    (e.target as HTMLButtonElement).style.backgroundColor = '#45a049';
                  }}
                  onMouseLeave={(e) => {
                    (e.target as HTMLButtonElement).style.backgroundColor = '#4CAF50';
                  }}
                >
                  {isJapanese ? '作成' : 'Create'}
                </button>
                <button
                  onClick={() => handleDismissSuggestion(index)}
                  style={{
                    padding: '3px 6px',
                    backgroundColor: isDark ? '#444' : '#ddd',
                    color: textColor,
                    border: 'none',
                    borderRadius: '2px',
                    cursor: 'pointer',
                    fontSize: '9px',
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
