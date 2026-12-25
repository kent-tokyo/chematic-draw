import React, { useEffect, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { useMechanismStore } from '../../store/mechanismStore';
import { useReactionSchemeStore } from '../../store/reactionSchemeStore';
import { ArrowTypeDialog } from '../modals/ArrowTypeDialog';
import { useElectronSuggestions } from '../../hooks/useElectronSuggestions';
import { MechanismArrow } from '../../store/types';
import { ViewModeToggle } from './mechanism/ViewModeToggle';
import { SuggestedFlows } from './mechanism/SuggestedFlows';
import { ArrowRow } from './mechanism/ArrowRow';

const EMPTY_MECHANISM_ARROWS: MechanismArrow[] = [];

export function MechanismPanel() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const setStatus = useUIStore((s) => s.setStatus);
  const molecule = useMoleculeStore((s) => s.molecule);

  const mechanismArrows = useMechanismStore((s) => s.arrows);
  const arrowSelectionMode = useMechanismStore((s) => s.arrowSelectionMode);
  const pendingSourceAtomId = useMechanismStore((s) => s.pendingSourceAtomId);
  const pendingSinkAtomId = useMechanismStore((s) => s.pendingSinkAtomId);
  const suggestions = useMechanismStore((s) => s.suggestions);
  const suggestionsVisible = useMechanismStore((s) => s.suggestionsVisible);

  const scheme = useReactionSchemeStore((s) => s.scheme);
  const currentStepArrows = useReactionSchemeStore((s) => s.scheme?.steps[s.scheme.currentStepIndex]?.arrows ?? EMPTY_MECHANISM_ARROWS);
  const updateCurrentStepArrows = useReactionSchemeStore((s) => s.updateCurrentStepArrows);
  const viewMode = useReactionSchemeStore((s) => s.scheme?.viewMode);

  useElectronSuggestions();

  // The interactive arrow store is a projection of the selected reaction
  // step. Keep it synchronized when navigation, import, or external step
  // edits change the authored arrows; otherwise old arrows remain visible and
  // edits can disappear from reaction-document JSON export.
  useEffect(() => {
    useMechanismStore.getState().setArrows(scheme ? currentStepArrows : []);
  }, [currentStepArrows, scheme]);

  const [selectedArrowId, setSelectedArrowIdLocal] = useState<string | null>(null);
  const showArrowTypeDialog = pendingSourceAtomId !== null && pendingSinkAtomId !== null;

  const isDark = theme === 'dark';
  const borderColor = isDark ? '#444' : '#ddd';
  const textColor = isDark ? '#d8deea' : '#333';
  const labelColor = isDark ? '#999' : '#666';
  const accentColor = '#4d8dff';
  const isJapanese = language === 'ja';

  const handleStartArrow = () => {
    if (arrowSelectionMode !== 'idle') {
      useMechanismStore.getState().cancelArrowSelection();
      setStatus(isJapanese ? '矢印の選択をキャンセルしました' : 'Arrow selection cancelled');
    } else {
      useMechanismStore.getState().startArrowSelection();
      setStatus(isJapanese ? '電子の出発点となる原子をクリックしてください' : 'Click source atom (electron source)');
    }
  };

  const handleRemoveArrow = (arrowId: string) => {
    useMechanismStore.getState().removeArrow(arrowId);
    if (scheme) updateCurrentStepArrows(currentStepArrows.filter((arrow) => arrow.id !== arrowId));
    setStatus(isJapanese ? '矢印を削除しました' : 'Arrow removed');
  };

  const handleChangeArrowType = (arrowId: string, type: 'forward' | 'retro' | 'resonance') => {
    useMechanismStore.getState().updateArrow(arrowId, { type });
    if (scheme) updateCurrentStepArrows(currentStepArrows.map((arrow) => arrow.id === arrowId ? { ...arrow, type } : arrow));
    setStatus(isJapanese ? `矢印の種類を${type}に変更しました` : `Arrow type changed to ${type}`);
  };

  const handleLabelChange = (arrowId: string, newLabel: string) => {
    useMechanismStore.getState().updateArrow(arrowId, { label: newLabel });
    if (scheme) updateCurrentStepArrows(currentStepArrows.map((arrow) => arrow.id === arrowId ? { ...arrow, label: newLabel } : arrow));
  };

  const getAtomLabel = (atomId: number) => {
    const atom = molecule.atoms.find((a) => a.id === atomId);
    return atom ? atom.element : '?';
  };

  const handleArrowTypeSelected = (type: 'forward' | 'retro' | 'resonance') => {
    if (pendingSinkAtomId !== null && pendingSourceAtomId !== null) {
      const newArrow: MechanismArrow = {
        id: `arrow-${Date.now()}`,
        sourceAtomId: pendingSourceAtomId,
        sinkAtomId: pendingSinkAtomId,
        type,
        stepId: scheme && scheme.steps.length > 0 ? scheme.steps[scheme.currentStepIndex].id : '',
      };

      // Always add to the interactive mechanism store — the canvas, hit-testing,
      // electron suggestions, and this panel's own list/edit/remove UI all read
      // from here. A reaction scheme existing must never make an arrow invisible.
      useMechanismStore.getState().addArrow(newArrow);
      useMechanismStore.getState().cancelArrowSelection();

      // Best-effort mirror into the current scheme step too, so step arrow
      // counts (classification/export) reflect it. Not kept in sync on step
      // navigation — see ROADMAP "Discovered Work" note.
      if (scheme && scheme.steps.length > 0) {
        const currentArrows = scheme.steps[scheme.currentStepIndex].arrows;
        updateCurrentStepArrows([...currentArrows, newArrow]);
      }

      setStatus(isJapanese ? `矢印を追加しました（${type}）` : `Arrow added (${type})`);
    }
  };

  return (
    <div
      style={{
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        height: '100%',
        overflow: 'auto',
      }}
    >
      {/* View Mode Toggle - only show when scheme exists */}
      {scheme && <ViewModeToggle />}

      <div style={{ fontSize: '12px', color: labelColor }}>
        {scheme && scheme.steps.length > 0 ? (
          <div style={{ fontSize: '12px', color: labelColor, marginBottom: '8px' }}>
            {isJapanese ? '機構矢印を描画中：' : 'Drawing mechanism arrows for Step '} {scheme.currentStepIndex + 1} {isJapanese ? ' / ' : ' of '} {scheme.steps.length}
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: labelColor }}>
          {isJapanese ? '反応機構を示す電子の流れの矢印を描画します。' : 'Draw electron flow arrows showing reaction mechanisms.'}
          </div>
        )}
      </div>

      {scheme && viewMode === 'scheme' && (
        <div
          style={{
            fontSize: '11px',
            color: labelColor,
            marginBottom: '12px',
            padding: '8px',
            backgroundColor: isDark ? '#1a3a4a' : '#e3f2fd',
            borderRadius: '4px',
            borderLeft: `3px solid ${accentColor}`,
          }}
        >
          {isJapanese ? '📊 反応全体を表示中。編集するステップをクリックしてください。' : '📊 Viewing full reaction scheme. Click a step to edit details.'}
        </div>
      )}

      {/* Selection Status */}
      {arrowSelectionMode === 'awaitingSink' && (
        <div
          style={{
            padding: '8px',
            backgroundColor: isDark ? '#ffaa0033' : '#fff8e1',
            border: '1px solid #ffaa00',
            borderRadius: '4px',
            fontSize: '11px',
            color: '#ffaa00',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{isJapanese ? '電子の到達先となる原子を待っています…' : 'Waiting for sink atom...'}</span>
          <button
            onClick={() => {
              useMechanismStore.getState().cancelArrowSelection();
              setStatus(isJapanese ? '矢印の選択をキャンセルしました' : 'Arrow selection cancelled');
            }}
            style={{
              padding: '2px 6px',
              backgroundColor: '#ffaa00',
              color: '#000',
              border: 'none',
              borderRadius: '2px',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 'bold',
            }}
          >
            {isJapanese ? 'キャンセル' : 'CANCEL'}
          </button>
        </div>
      )}

      {/* Suggested Electron Flows Section */}
      {suggestionsVisible && suggestions.length > 0 && <SuggestedFlows suggestions={suggestions} />}

      {/* Arrow List Header */}
      <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginTop: '8px' }}>
        {isJapanese ? '矢印' : 'Arrows'} ({mechanismArrows.length})
      </div>

      {/* Arrow List */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          maxHeight: '200px',
          overflowY: 'auto',
        }}
      >
        {/* Arrows for current step */}
        {mechanismArrows.length > 0 && (
          <div style={{ fontSize: '10px', color: labelColor, marginBottom: '4px', fontWeight: 'bold' }}>
            {scheme ? `Step ${scheme.currentStepIndex + 1} Arrows:` : 'Mechanism Arrows:'}
          </div>
        )}
        {mechanismArrows.length === 0 ? (
          <div
            style={{
              fontSize: '11px',
              color: labelColor,
              textAlign: 'center',
              padding: '12px',
              backgroundColor: isDark ? '#2f3a47' : '#f9f9f9',
              borderRadius: '4px',
              border: `1px dashed ${borderColor}`,
            }}
          >
            {isJapanese ? '矢印はまだありません' : 'No arrows yet'}
          </div>
        ) : (
          mechanismArrows.map((arrow) => (
            <ArrowRow
              key={arrow.id}
              arrow={arrow}
              isSelected={selectedArrowId === arrow.id}
              atomLabel={getAtomLabel}
              onToggle={() => setSelectedArrowIdLocal(selectedArrowId === arrow.id ? null : arrow.id)}
              onChangeType={(type) => handleChangeArrowType(arrow.id, type)}
              onRemove={() => handleRemoveArrow(arrow.id)}
              onChangeLabel={(label) => handleLabelChange(arrow.id, label)}
            />
          ))
        )}
      </div>

      {/* Add Arrow Button */}
      <button
        onClick={handleStartArrow}
        style={{
          padding: '8px',
          backgroundColor: arrowSelectionMode === 'awaitingSink' ? '#ff8800' : accentColor,
          color: 'white',
          border: 'none',
          borderRadius: '4px',
          cursor: 'pointer',
          fontSize: '11px',
          fontWeight: 'bold',
          transition: 'background-color 0.2s',
        }}
        onMouseEnter={(e) => {
          if (arrowSelectionMode !== 'awaitingSink') {
            (e.target as HTMLButtonElement).style.backgroundColor = '#3d7de5';
          }
        }}
        onMouseLeave={(e) => {
          if (arrowSelectionMode !== 'awaitingSink') {
            (e.target as HTMLButtonElement).style.backgroundColor = accentColor;
          }
        }}
      >
        {arrowSelectionMode === 'awaitingSink' ? (isJapanese ? '↓ クリック待ち' : '↓ AWAITING CLICK') : (isJapanese ? '+ 矢印を追加' : '+ Add Arrow')}
      </button>

      {/* Info Section */}
      <div
        style={{
          marginTop: 'auto',
          paddingTop: '12px',
          borderTop: `1px solid ${borderColor}`,
          fontSize: '10px',
          color: labelColor,
        }}
      >
        <div style={{ marginBottom: '6px', fontWeight: 'bold' }}>{isJapanese ? '矢印の種類：' : 'Arrow types:'}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div>→ <strong>{isJapanese ? '順方向：' : 'Forward:'}</strong> {isJapanese ? '標準的な電子の流れ' : 'Standard electron flow'}</div>
          <div>⇌ <strong>{isJapanese ? '逆反応：' : 'Retro:'}</strong> {isJapanese ? '逆方向・平衡' : 'Reverse/equilibrium'}</div>
          <div>↔ <strong>{isJapanese ? '共鳴：' : 'Resonance:'}</strong> {isJapanese ? '非局在化' : 'Delocalization'}</div>
        </div>
      </div>

      {/* Arrow Type Dialog */}
      {showArrowTypeDialog && (
        <ArrowTypeDialog
          onSelect={handleArrowTypeSelected}
          onCancel={() => {
            useMechanismStore.getState().setPendingSinkAtomId(null);
            useMechanismStore.getState().cancelArrowSelection();
            setStatus(isJapanese ? '矢印の選択をキャンセルしました' : 'Arrow selection cancelled');
          }}
        />
      )}
    </div>
  );
}
