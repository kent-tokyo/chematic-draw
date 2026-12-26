import { useState, useEffect, useRef } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useReactionSchemeStore } from '../../store/reactionSchemeStore';
import { SchemeFontScale, SchemePageSize, SchemeSvgPreset } from '../../lib/schemeExport';
import { ReactionExportSection } from './ReactionExportSection';
import { ReactionExecutor } from './ReactionExecutor';
import { ReactionAnalysisPanels } from './ReactionAnalysisPanels';
import { ReactionStepEditor } from './ReactionStepEditor';
import { ReactionWorkflowNavigator, ReactionWorkflowStage } from './ReactionWorkflowNavigator';
import { useReactionExecution } from '../../hooks/useReactionExecution';
import { useReactionFileActions } from '../../hooks/useReactionFileActions';
import { reactionWorkflowStages } from '../../lib/reactionWorkflow';
import { useReactionStepEditing } from '../../hooks/useReactionStepEditing';
import { ReactionStepNavigator } from './ReactionStepNavigator';
import { StoichiometrySection } from './StoichiometrySection';
import { panelColors } from '../../lib/theme';

export function ReactionPanel() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const [expandedStepId, setExpandedStepId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [svgPreset, setSvgPreset] = useState<SchemeSvgPreset>('journal');
  const [fontScale, setFontScale] = useState<SchemeFontScale>('standard');
  const [pageSize, setPageSize] = useState<SchemePageSize>('auto');
  const [agentDrafts, setAgentDrafts] = useState<Record<string, string>>({});
  const [coefficientDrafts, setCoefficientDrafts] = useState<Record<string, string>>({});
  const [componentIdDrafts, setComponentIdDrafts] = useState<Record<string, string>>({});
  const [selectedWorkflowStage, setSelectedWorkflowStage] = useState<ReactionWorkflowStage | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const schemeLayout = useReactionSchemeStore((s) => s.schemeLayout);
  const isJapanese = language === 'ja';

  // Single source of truth for the reaction scheme (steps, conditions, arrows,
  // atom mapping, green metrics). Previously this panel also read/wrote a second,
  // disconnected scheme in moleculeStore — see internal_docs/ROADMAP.md v0.3 notes.
  const storedScheme = useReactionSchemeStore((s) => s.scheme);
  const scheme = storedScheme ?? {
    id: 'pending-reaction-scheme',
    title: '',
    description: '',
    steps: [],
    currentStepIndex: 0,
    viewMode: 'step' as const,
  };
  const createScheme = useReactionSchemeStore((s) => s.createScheme);
  const loadScheme = useReactionSchemeStore((s) => s.loadScheme);
  const updateSchemeInfo = useReactionSchemeStore((s) => s.updateSchemeInfo);
  const addStepToScheme = useReactionSchemeStore((s) => s.addStep);
  const atomMappings = useReactionSchemeStore((s) => s.atomMappings);
  const reactionClassification = useReactionSchemeStore((s) => s.reactionClassification);
  const greenMetrics = useReactionSchemeStore((s) => s.greenMetrics);
  const reactionDiagnostics = useReactionSchemeStore((s) => s.reactionDiagnostics);
  const atomLabelsVisible = useReactionSchemeStore((s) => s.atomLabelsVisible);
  const mappingLinesVisible = useReactionSchemeStore((s) => s.mappingLinesVisible);
  const toggleAtomLabels = useReactionSchemeStore((s) => s.toggleAtomLabels);
  const toggleMappingLines = useReactionSchemeStore((s) => s.toggleMappingLines);

  // The scheme is created lazily on first mount so the panel always has one to
  // edit, matching the previous always-present UX (addStep/removeStep already
  // recalculate atom mappings, classification, and green metrics themselves).
  useEffect(() => {
    if (!storedScheme) {
      createScheme('', '');
    }
  }, [storedScheme, createScheme]);

  const { bgColor, borderColor, textColor, labelColor, inputBg, accentColor } = panelColors(theme);

  const currentStep = scheme.steps[scheme.currentStepIndex];
  const workflowStages = reactionWorkflowStages({ scheme, atomMappings, reactionDiagnostics, isJapanese });

  const activeWorkflowStage = selectedWorkflowStage ?? workflowStages.find((stage) => !stage.complete)?.id ?? 'export';
  const focusWorkflowStage = (stage: ReactionWorkflowStage) => {
    setSelectedWorkflowStage(stage);
    if (stage === 'components' && currentStep) setExpandedStepId(currentStep.id);
    const target = document.querySelector<HTMLElement>(`[data-workflow-stage="${stage}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const {
    handleAddStep, handleRemoveStep, handleMoveStep, handleUpdateConditions, handleArrowTypeChange,
    commitCoefficients, suggestCoefficients, mapAtoms, handleAddAgent, commitComponentIds,
  } = useReactionStepEditing({ scheme, isJapanese, setStatus, agentDrafts, setAgentDrafts, setCoefficientDrafts, setComponentIdDrafts });
  const {
    smirlksInput, setSmirlksInput, multiReactantSmiles, setMultiReactantSmiles,
    selectedTemplate, setSelectedTemplate, reactionError,
    handleRunReaction, handleRunMultiReactantReaction,
  } = useReactionExecution({ isJapanese, addStepToScheme, setStatus });
  const { handleExportJSON, handleExportSVG, handleExportPDF, handleExportCSV, handleExportRXN, handleExportOther, handleImportJSON } = useReactionFileActions({
    scheme, schemeLayout, svgPreset, pageSize, fontScale, isJapanese, setStatus, loadScheme, fileInputRef,
  });

  const isDark = theme === 'dark';

  return (
    <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Title */}
      <input
        data-testid="reaction-title"
        type="text"
        placeholder={isJapanese ? '反応タイトル…' : 'Reaction title...'}
        value={scheme.title || ''}
        onChange={(e) => updateSchemeInfo({ title: e.target.value })}
        style={{
          padding: '6px',
          border: `1px solid ${borderColor}`,
          borderRadius: '3px',
          backgroundColor: inputBg,
          color: textColor,
          fontSize: '11px',
          fontWeight: 'bold',
        }}
      />

      {/* Description */}
      <textarea
        placeholder={isJapanese ? '反応の説明…' : 'Reaction description...'}
        value={scheme.description || ''}
        onChange={(e) => updateSchemeInfo({ description: e.target.value })}
        style={{
          padding: '6px',
          border: `1px solid ${borderColor}`,
          borderRadius: '3px',
          backgroundColor: inputBg,
          color: textColor,
          fontSize: '10px',
          minHeight: '60px',
          fontFamily: 'inherit',
        }}
      />

      <StoichiometrySection />

      <ReactionWorkflowNavigator
        stages={workflowStages}
        activeStage={activeWorkflowStage}
        isJapanese={isJapanese}
        isDark={isDark}
        textColor={textColor}
        labelColor={labelColor}
        borderColor={borderColor}
        inputBg={inputBg}
        accentColor={accentColor}
        onSelect={focusWorkflowStage}
      />

      <div data-workflow-stage="export">
        <ReactionExportSection
          isJapanese={isJapanese}
          isDark={isDark}
          textColor={textColor}
          labelColor={labelColor}
          borderColor={borderColor}
          accentColor={accentColor}
          showExportMenu={showExportMenu}
          setShowExportMenu={setShowExportMenu}
          svgPreset={svgPreset}
          setSvgPreset={setSvgPreset}
          fontScale={fontScale}
          setFontScale={setFontScale}
          pageSize={pageSize}
          setPageSize={setPageSize}
          onExportJSON={handleExportJSON}
          onExportSVG={handleExportSVG}
          onExportPDF={() => void handleExportPDF()}
          onExportRXN={handleExportRXN}
          onExportOther={handleExportOther}
          onExportCSV={handleExportCSV}
          onImport={handleImportJSON}
          fileInputRef={fileInputRef}
        />
      </div>

      {scheme.steps.length > 0 && (
        <ReactionStepNavigator
          theme={theme}
          accentColor={accentColor}
          labelColor={labelColor}
          borderColor={borderColor}
        />
      )}

      <ReactionAnalysisPanels
        hasSteps={scheme.steps.length > 0}
        classification={reactionClassification}
        diagnostics={reactionDiagnostics}
        atomMappings={atomMappings}
        greenMetrics={greenMetrics}
        atomLabelsVisible={atomLabelsVisible}
        mappingLinesVisible={mappingLinesVisible}
        onToggleAtomLabels={toggleAtomLabels}
        onToggleMappingLines={toggleMappingLines}
        isJapanese={isJapanese}
        isDark={isDark}
        textColor={textColor}
        labelColor={labelColor}
        borderColor={borderColor}
        accentColor={accentColor}
      />

      <ReactionStepEditor
        steps={scheme.steps}
        expandedStepId={expandedStepId}
        onExpandedStepIdChange={setExpandedStepId}
        isJapanese={isJapanese}
        theme={theme}
        borderColor={borderColor}
        inputBg={inputBg}
        textColor={textColor}
        labelColor={labelColor}
        accentColor={accentColor}
        agentDrafts={agentDrafts}
        coefficientDrafts={coefficientDrafts}
        componentIdDrafts={componentIdDrafts}
        setAgentDrafts={setAgentDrafts}
        setCoefficientDrafts={setCoefficientDrafts}
        setComponentIdDrafts={setComponentIdDrafts}
        onMoveStep={handleMoveStep}
        onArrowTypeChange={handleArrowTypeChange}
        onSuggestCoefficients={suggestCoefficients}
        onMapAtoms={mapAtoms}
        onCommitCoefficients={commitCoefficients}
        onAddAgent={handleAddAgent}
        onCommitComponentIds={commitComponentIds}
        onUpdateConditions={handleUpdateConditions}
        onRemoveStep={handleRemoveStep}
      />
      <ReactionExecutor
        isJapanese={isJapanese}
        theme={theme}
        borderColor={borderColor}
        bgColor={bgColor}
        textColor={textColor}
        labelColor={labelColor}
        accentColor={accentColor}
        selectedTemplate={selectedTemplate}
        onTemplateChange={setSelectedTemplate}
        smirksInput={smirlksInput}
        onSmirksChange={setSmirlksInput}
        multiReactantSmiles={multiReactantSmiles}
        onMultiReactantChange={setMultiReactantSmiles}
        onRunReaction={handleRunReaction}
        onRunMultiReactantReaction={() => void handleRunMultiReactantReaction()}
        reactionError={reactionError}
      />

      {/* Add Step Button */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <button
          data-testid="reaction-add-step"
          onClick={handleAddStep}
          style={{
            padding: '8px',
            backgroundColor: accentColor,
            color: 'white',
            border: 'none',
            borderRadius: '4px',
            cursor: 'pointer',
            fontSize: '11px',
            fontWeight: 'bold',
          }}
        >
          {isJapanese ? '+ 反応ステップを追加' : '+ Add Reaction Step'}
        </button>
        {status && (
          <div role="status" aria-label={isJapanese ? '反応出力ステータス' : 'Reaction export status'} style={{
            fontSize: '10px',
            color: '#4caf50',
            padding: '4px',
            backgroundColor: 'rgba(76, 175, 80, 0.1)',
            borderRadius: '3px',
            textAlign: 'center',
          }}>
            {status}
          </div>
        )}
      </div>
    </div>
  );
}
