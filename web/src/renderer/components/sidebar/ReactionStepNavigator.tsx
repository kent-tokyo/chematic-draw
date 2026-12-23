import { useReactionSchemeStore } from '../../store/reactionSchemeStore';

/** Previous/next navigation and a summary of the current reaction step. */
export function ReactionStepNavigator({ theme, accentColor, labelColor, borderColor }: {
  theme: 'light' | 'dark';
  accentColor: string;
  labelColor: string;
  borderColor: string;
}) {
  const scheme = useReactionSchemeStore((s) => s.scheme);
  const getCurrentStep = useReactionSchemeStore((s) => s.getCurrentStep);
  const nextStep = useReactionSchemeStore((s) => s.nextStep);
  const previousStep = useReactionSchemeStore((s) => s.previousStep);
  const canGoNext = useReactionSchemeStore((s) => s.canGoNext);
  const canGoPrevious = useReactionSchemeStore((s) => s.canGoPrevious);
  if (!scheme) return null;

  return (
    <div data-workflow-stage="mechanism" style={{
      padding: '12px',
      backgroundColor: theme === 'dark' ? '#1e2a3a' : '#f5f9ff',
      border: `1px solid ${theme === 'dark' ? '#2a4a7a' : '#90caf9'}`,
      borderRadius: '6px',
      marginBottom: '12px',
    }}>
      {/* Step Counter and Navigation */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: '12px',
      }}>
        <div style={{
          fontSize: '12px',
          fontWeight: 'bold',
          color: theme === 'dark' ? '#90caf9' : '#1976d2',
        }}>
          Step {scheme.currentStepIndex + 1} of {scheme.steps.length}
        </div>
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            onClick={() => previousStep()}
            disabled={!canGoPrevious()}
            style={{
              padding: '4px 8px',
              backgroundColor: canGoPrevious() ? accentColor : '#999',
              color: 'white',
              border: 'none',
              borderRadius: '3px',
              cursor: canGoPrevious() ? 'pointer' : 'not-allowed',
              fontSize: '10px',
            }}
          >
            ← Prev
          </button>

          <button
            onClick={() => nextStep()}
            disabled={!canGoNext()}
            style={{
              padding: '4px 8px',
              backgroundColor: canGoNext() ? accentColor : '#999',
              color: 'white',
              border: 'none',
              borderRadius: '3px',
              cursor: canGoNext() ? 'pointer' : 'not-allowed',
              fontSize: '10px',
            }}
          >
            Next →
          </button>
        </div>
      </div>

      {/* Current Step Details */}
      {getCurrentStep() && (
        <div style={{
          fontSize: '10px',
          color: labelColor,
          marginBottom: '8px',
          borderTop: `1px solid ${borderColor}`,
          paddingTop: '8px',
        }}>
          <div style={{ marginBottom: '4px', fontWeight: 'bold' }}>
            Reactants: {getCurrentStep()!.reactants.length}
          </div>
          <div style={{ marginBottom: '8px' }}>
            {getCurrentStep()!.reactants.map((r, i) => (
              <div key={i} style={{ fontSize: '9px', color: labelColor }}>
                • {r.atoms.length > 0 ? r.atoms.map((a) => a.element).join('') : '(unknown)'}
              </div>
            ))}
          </div>

          <div style={{ marginBottom: '4px', fontWeight: 'bold' }}>
            Products: {getCurrentStep()!.products.length}
          </div>
          <div style={{ marginBottom: '8px' }}>
            {getCurrentStep()!.products.map((p, i) => (
              <div key={i} style={{ fontSize: '9px', color: labelColor }}>
                • {p.atoms.length > 0 ? p.atoms.map((a) => a.element).join('') : '(unknown)'}
              </div>
            ))}
          </div>

          <div style={{ marginBottom: '4px', fontWeight: 'bold' }}>
            Mechanism Arrows: {getCurrentStep()!.arrows.length}
          </div>
        </div>
      )}
    </div>
  );
}
