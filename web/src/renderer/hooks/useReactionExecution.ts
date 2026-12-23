import { useState } from 'react';
import { executeReaction, SMIRKS_TEMPLATES } from '../lib/reactions';
import { runAnalysisInWorker } from '../lib/analysisWorkerClient';
import * as wasmBridge from '../wasm/wasmBridge';
import { useMoleculeStore } from '../store/moleculeStore';
import type { MechanismStep, MoleculeDto } from '../store/types';

/** Run a SMIRKS template on the drawn molecule, or on several SMILES reactants, and append the step. */
export function useReactionExecution({ isJapanese, addStepToScheme, setStatus }: {
  isJapanese: boolean;
  addStepToScheme: (step: MechanismStep) => void;
  setStatus: (status: string) => void;
}) {
  const [smirlksInput, setSmirlksInput] = useState<string>('');
  const [multiReactantSmiles, setMultiReactantSmiles] = useState<string>('');
  const [selectedTemplate, setSelectedTemplate] = useState<string>('carboxylic_acid_to_amide');
  const [reactionError, setReactionError] = useState<string>('');
  const molecule = useMoleculeStore((s) => s.molecule);

  const handleRunReaction = () => {
    if (!molecule || molecule.atoms.length === 0) {
      setReactionError(isJapanese ? '分子が選択されていません' : 'No molecule selected');
      return;
    }

    const smirks = smirlksInput || SMIRKS_TEMPLATES[selectedTemplate as keyof typeof SMIRKS_TEMPLATES];
    if (!smirks) {
      setReactionError(isJapanese ? 'SMIRKSパターンが指定されていません' : 'No SMIRKS pattern provided');
      return;
    }

    const result = executeReaction(molecule, smirks);
    if (result.status === 'no_match') {
      setReactionError(isJapanese ? 'SMIRKSパターンはこの分子に一致しませんでした。' : 'SMIRKS pattern did not match this molecule.');
      return;
    }
    if (result.status === 'invalid_reaction') {
      setReactionError(`${isJapanese ? '無効なSMIRKSパターン' : 'Invalid SMIRKS pattern'}: ${result.message}`);
      return;
    }
    if (result.status === 'unsupported_chemistry') {
      setReactionError(`${isJapanese ? '未対応の反応' : 'Unsupported reaction'}: ${result.message}`);
      return;
    }
    if (result.status === 'error') {
      setReactionError(`${isJapanese ? '反応の実行に失敗しました' : 'Reaction execution failed'}: ${result.message}`);
      return;
    }

    setReactionError('');
    addStepToScheme({
      id: result.step.id,
      reactants: result.step.reactants,
      products: result.step.products,
      arrows: [],
      mechanismType: 'sn2',
      conditions: result.step.conditions,
      arrowType: result.step.arrowType,
    });
    setSmirlksInput('');
  };

  const handleRunMultiReactantReaction = async () => {
    const reactantSmiles = multiReactantSmiles.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (reactantSmiles.length < 2 || reactantSmiles.length > 8) {
      setReactionError(isJapanese ? '反応物SMILESを2〜8行で指定してください。' : 'Enter between 2 and 8 reactant SMILES lines.');
      return;
    }
    const smirks = smirlksInput || SMIRKS_TEMPLATES[selectedTemplate as keyof typeof SMIRKS_TEMPLATES];
    if (!smirks) {
      setReactionError(isJapanese ? 'SMIRKSパターンが指定されていません' : 'No SMIRKS pattern provided');
      return;
    }
    try {
      const reactants = await Promise.all(reactantSmiles.map(async (smiles) => await runAnalysisInWorker('parse', undefined, undefined, undefined, smiles) as MoleculeDto));
      const result = wasmBridge.runReactantsMulti(reactants, smirks);
      if (result.status === 'no_match') {
        setReactionError(isJapanese ? '複数反応物にSMIRKSパターンが一致しませんでした。' : 'SMIRKS pattern did not match the reactant set.');
        return;
      }
      if (result.status !== 'applied') {
        setReactionError(`${isJapanese ? '複数反応物の実行に失敗しました' : 'Multi-reactant execution failed'}: ${result.status === 'error' ? result.message : result.message}`);
        return;
      }
      addStepToScheme({
        id: `reaction-multi-${Date.now()}`,
        reactants,
        products: result.products,
        arrows: [],
        mechanismType: 'sn2',
        conditions: {},
        arrowType: 'single',
      });
      setReactionError('');
      setStatus(isJapanese ? `複数反応物から${result.products.length}件の生成物を追加しました。` : `Added ${result.products.length} product(s) from ${reactants.length} reactants.`);
    } catch (error) {
      setReactionError(`${isJapanese ? '反応物SMILESが不正です' : 'Invalid reactant SMILES'}: ${(error as Error).message}`);
    }
  };

  return {
    smirlksInput, setSmirlksInput, multiReactantSmiles, setMultiReactantSmiles,
    selectedTemplate, setSelectedTemplate, reactionError,
    handleRunReaction, handleRunMultiReactantReaction,
  };
}
