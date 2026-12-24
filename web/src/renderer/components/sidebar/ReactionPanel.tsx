import { useState, useEffect, useRef } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useReactionSchemeStore } from '../../store/reactionSchemeStore';
import { MechanismStep, MoleculeDto, ReactionCondition } from '../../store/types';
import { SchemeFontScale, SchemePageSize, SchemeSvgPreset } from '../../lib/schemeExport';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { parseComponentIds, parseReactionCoefficients } from '../../lib/reactionComponentEditor';
import { suggestReactionCoefficients } from '../../lib/reactionSchemeUtils';
import { ReactionExportSection } from './ReactionExportSection';
import { ReactionExecutor } from './ReactionExecutor';
import { ReactionAnalysisPanels } from './ReactionAnalysisPanels';
import { ReactionStepEditor } from './ReactionStepEditor';
import { ReactionWorkflowNavigator, ReactionWorkflowStage, ReactionWorkflowStageState } from './ReactionWorkflowNavigator';
import { useReactionExecution } from '../../hooks/useReactionExecution';
import { useReactionFileActions } from '../../hooks/useReactionFileActions';
import { ReactionStepNavigator } from './ReactionStepNavigator';
import { StoichiometrySection } from './StoichiometrySection';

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
  const removeStepFromScheme = useReactionSchemeStore((s) => s.removeStep);
  const reorderSteps = useReactionSchemeStore((s) => s.reorderSteps);
  const updateStep = useReactionSchemeStore((s) => s.updateStep);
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

  const bgColor = theme === 'dark' ? '#2f3a47' : '#ffffff';
  const borderColor = theme === 'dark' ? '#3a4a57' : '#e0e0e0';
  const textColor = theme === 'dark' ? '#d8deea' : '#1d2430';
  const labelColor = theme === 'dark' ? '#a0a8b8' : '#555555';
  const inputBg = theme === 'dark' ? '#1e2530' : '#f9f9f9';
  const accentColor = '#4d8dff';

  const currentStep = scheme.steps[scheme.currentStepIndex];
  const workflowStages: ReactionWorkflowStageState[] = [
    {
      id: 'components',
      label: isJapanese ? '構成要素' : 'Components',
      complete: scheme.steps.length > 0 && scheme.steps.every((step) => step.reactants.length > 0 && step.products.length > 0),
    },
    {
      id: 'mapping',
      label: isJapanese ? 'マッピング' : 'Mapping',
      complete: Boolean(atomMappings && atomMappings.totalMappedAtoms > 0),
    },
    {
      id: 'validation',
      label: isJapanese ? '検証' : 'Validation',
      complete: reactionDiagnostics?.status === 'verified',
    },
    {
      id: 'mechanism',
      label: isJapanese ? '機構・条件' : 'Mechanism / conditions',
      complete: scheme.steps.length > 0 && scheme.steps.some((step) => step.arrows.length > 0 || Object.values(step.conditions ?? {}).some(Boolean)),
    },
    {
      id: 'review',
      label: isJapanese ? 'レビュー' : 'Review',
      complete: Boolean(scheme.title.trim() || scheme.description.trim()),
    },
    {
      id: 'export',
      label: isJapanese ? '出力' : 'Export',
      complete: false,
    },
  ];

  const activeWorkflowStage = selectedWorkflowStage ?? workflowStages.find((stage) => !stage.complete)?.id ?? 'export';
  const focusWorkflowStage = (stage: ReactionWorkflowStage) => {
    setSelectedWorkflowStage(stage);
    if (stage === 'components' && currentStep) setExpandedStepId(currentStep.id);
    const target = document.querySelector<HTMLElement>(`[data-workflow-stage="${stage}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleAddStep = () => {
    const newStep: MechanismStep = {
      id: `step-${Date.now()}`,
      reactants: [],
      products: [],
      arrows: [],
      mechanismType: 'sn2',
      conditions: {},
      arrowType: 'single',
    };
    addStepToScheme(newStep);
  };

  const handleRemoveStep = (stepId: string) => {
    removeStepFromScheme(stepId);
  };

  const handleMoveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= scheme.steps.length) return;
    const indices = scheme.steps.map((_, stepIndex) => stepIndex);
    [indices[index], indices[target]] = [indices[target], indices[index]];
    reorderSteps(indices);
  };

  const handleUpdateConditions = (stepId: string, conditions: Partial<ReactionCondition>) => {
    const step = scheme?.steps.find((s) => s.id === stepId);
    if (step) {
      updateStep(stepId, { conditions: { ...step.conditions, ...conditions } });
    }
  };

  const handleArrowTypeChange = (stepId: string, arrowType: 'single' | 'double' | 'equilibrium' | 'retro') => {
    updateStep(stepId, { arrowType });
  };

  const commitCoefficients = (stepId: string, role: 'reactant' | 'product', value: string) => {
    const step = scheme.steps.find((candidate) => candidate.id === stepId);
    if (!step) return;
    const expectedCount = role === 'reactant' ? step.reactants.length : step.products.length;
    const coefficients = parseReactionCoefficients(value, expectedCount);
    if (coefficients === null) {
      setStatus(isJapanese
        ? `${role === 'reactant' ? '反応物' : '生成物'}の係数は${expectedCount}件の0より大きい有限数で指定してください`
        : `${role} coefficients must contain exactly ${expectedCount} finite positive value(s).`);
      return;
    }
    updateStep(stepId, role === 'reactant' ? { reactantCoefficients: coefficients } : { productCoefficients: coefficients });
    setCoefficientDrafts((drafts) => {
      const next = { ...drafts };
      delete next[`${stepId}:${role}`];
      return next;
    });
  };

  const suggestCoefficients = (step: MechanismStep) => {
    const suggestion = suggestReactionCoefficients(step);
    if (!suggestion) {
      setStatus(isJapanese
        ? 'この反応部品では、限定探索範囲内の係数を提案できません。分子式と部品数を確認してください。'
        : 'No coefficient suggestion was found in the bounded search space. Check the component formulas and count.');
      return;
    }
    updateStep(step.id, { reactantCoefficients: suggestion.reactants, productCoefficients: suggestion.products });
    setStatus(isJapanese ? `係数を提案しました（反応物 ${suggestion.reactants.join(', ')} ／生成物 ${suggestion.products.join(', ')}）。` : `Suggested coefficients (reactants ${suggestion.reactants.join(', ')}, products ${suggestion.products.join(', ')}).`);
  };

  const handleAddAgent = async (stepId: string) => {
    const smiles = agentDrafts[stepId]?.trim();
    if (!smiles) return;
    try {
      const agent = await runAnalysisInWorker('parse', undefined, undefined, undefined, smiles) as MoleculeDto;
      const step = scheme.steps.find((candidate) => candidate.id === stepId);
      if (!step) return;
      updateStep(stepId, {
        agents: [...(step.agents ?? []), agent],
        agentComponentIds: [...(step.agentComponentIds ?? []), `agent-${Date.now()}`],
      });
      setAgentDrafts((drafts) => ({ ...drafts, [stepId]: '' }));
    } catch (error) {
      setStatus(`${isJapanese ? '反応剤SMILESが不正です' : 'Invalid agent SMILES'}: ${(error as Error).message}`);
    }
  };

  const commitComponentIds = (stepId: string, role: 'reactant' | 'product' | 'agent', value: string) => {
    const step = scheme.steps.find((candidate) => candidate.id === stepId);
    if (!step) return;
    const expectedCount = role === 'reactant'
      ? step.reactants.length
      : role === 'product'
        ? step.products.length
        : (step.agents ?? []).length;
    const ids = parseComponentIds(value, expectedCount);
    if (ids === null) {
      setStatus(isJapanese
        ? `${role === 'reactant' ? '反応物' : role === 'product' ? '生成物' : '反応剤'}の識別子は${expectedCount}件の一意な値で指定してください`
        : `${role} component IDs must contain exactly ${expectedCount} unique value(s)}`);
      return;
    }
    updateStep(stepId, role === 'reactant'
      ? { reactantComponentIds: ids }
      : role === 'product'
        ? { productComponentIds: ids }
        : { agentComponentIds: ids });
    setComponentIdDrafts((drafts) => {
      const next = { ...drafts };
      delete next[`${stepId}:${role}`];
      return next;
    });
  };

  const {
    smirlksInput, setSmirlksInput, multiReactantSmiles, setMultiReactantSmiles,
    selectedTemplate, setSelectedTemplate, reactionError,
    handleRunReaction, handleRunMultiReactantReaction,
  } = useReactionExecution({ isJapanese, addStepToScheme, setStatus });
  const { handleExportJSON, handleExportSVG, handleExportPDF, handleExportCSV, handleExportRXN, handleImportJSON } = useReactionFileActions({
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
