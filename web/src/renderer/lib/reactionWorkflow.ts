import type { ReactionWorkflowStageState } from '../components/sidebar/ReactionWorkflowNavigator';
import type { ReactionSchemeContext } from '../store/types';
import type { useReactionSchemeStore } from '../store/reactionSchemeStore';

type StoreState = ReturnType<typeof useReactionSchemeStore.getState>;

/** The stages of authoring a reaction, and which of them are done. */
export function reactionWorkflowStages({ scheme, atomMappings, reactionDiagnostics, isJapanese }: {
  scheme: ReactionSchemeContext;
  atomMappings: StoreState['atomMappings'];
  reactionDiagnostics: StoreState['reactionDiagnostics'];
  isJapanese: boolean;
}): ReactionWorkflowStageState[] {
  return [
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
}
