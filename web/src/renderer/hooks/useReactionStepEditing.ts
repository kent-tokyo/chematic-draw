import type React from 'react';
import { useReactionSchemeStore } from '../store/reactionSchemeStore';
import { MechanismStep, MoleculeDto, ReactionCondition } from '../store/types';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';
import { parseComponentIds, parseReactionCoefficients } from '../lib/reactionComponentEditor';
import { suggestReactionCoefficients } from '../lib/reactionSchemeUtils';

type Drafts = Record<string, string>;
type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>;

interface ReactionStepEditingOptions {
  scheme: { steps: MechanismStep[] };
  isJapanese: boolean;
  setStatus: (status: string) => void;
  agentDrafts: Drafts;
  setAgentDrafts: SetDrafts;
  setCoefficientDrafts: SetDrafts;
  setComponentIdDrafts: SetDrafts;
}

/** Adding, ordering and editing the steps of the reaction scheme. */
export function useReactionStepEditing({ scheme, isJapanese, setStatus, agentDrafts, setAgentDrafts, setCoefficientDrafts, setComponentIdDrafts }: ReactionStepEditingOptions) {
  const addStepToScheme = useReactionSchemeStore((s) => s.addStep);
  const removeStepFromScheme = useReactionSchemeStore((s) => s.removeStep);
  const reorderSteps = useReactionSchemeStore((s) => s.reorderSteps);
  const updateStep = useReactionSchemeStore((s) => s.updateStep);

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

  const mapAtoms = async (step: MechanismStep) => {
    try {
      const mapped = await runAnalysisInWorker(
        'map-reaction', undefined, undefined, undefined,
        JSON.stringify({ reactants: step.reactants, products: step.products }),
      ) as { reactants: MoleculeDto[]; products: MoleculeDto[] };
      // Only the numbers are taken: the engine's copy drops editor fields.
      const numbered = (molecules: MoleculeDto[], from: MoleculeDto[]) => molecules.map((molecule, m) => ({
        ...molecule, atoms: molecule.atoms.map((atom, i) => ({ ...atom, atom_map: from[m].atoms[i].atom_map })),
      }));
      const reactants = numbered(step.reactants, mapped.reactants);
      const products = numbered(step.products, mapped.products);
      updateStep(step.id, { reactants, products });
      const bare = [...reactants, ...products].reduce((sum, molecule) => sum + molecule.atoms.filter((atom) => !atom.atom_map).length, 0);
      setStatus(isJapanese
        ? `原子を対応付けました（相手のない原子: ${bare}）。結合の変化を確認してください。`
        : `Atoms mapped (${bare} without a partner). Check the bond changes.`);
    } catch (error) {
      setStatus(`${isJapanese ? '原子の対応付けに失敗しました' : 'Atom mapping failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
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
        : `${role} component IDs must contain exactly ${expectedCount} unique value(s).`);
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

  return {
    handleAddStep, handleRemoveStep, handleMoveStep, handleUpdateConditions, handleArrowTypeChange,
    commitCoefficients, suggestCoefficients, mapAtoms, handleAddAgent, commitComponentIds,
  };
}
