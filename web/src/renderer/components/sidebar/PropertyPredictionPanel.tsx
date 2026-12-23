import React, { useState, useEffect, useMemo } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { PropertiesDto } from '../../store/types';
import { formatPredictedProperties, PropertyPrediction } from '../../lib/advancedFeatures';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { MassReportSection } from './MassReportSection';

type PredictionState = { sourceKey: string } & (
  | { status: 'idle' | 'loading' }
  | { status: 'success'; molecularProps: PropertiesDto; predictions: PropertyPrediction[] }
  | { status: 'error'; message: string }
);

export function PropertyPredictionPanel() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const molecule = useMoleculeStore((s) => s.molecule);

  const [state, setState] = useState<PredictionState>({ status: 'idle', sourceKey: '' });
  const moleculeKey = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const visibleState: PredictionState = state.sourceKey === moleculeKey ? state : { status: 'loading', sourceKey: moleculeKey };

  const bgColor = theme === 'dark' ? '#2f3a47' : '#ffffff';
  const borderColor = theme === 'dark' ? '#3a4a57' : '#e0e0e0';
  const textColor = theme === 'dark' ? '#d8deea' : '#1d2430';
  const labelColor = theme === 'dark' ? '#a0a8b8' : '#555555';
  const inputBg = theme === 'dark' ? '#1e2530' : '#f9f9f9';
  const accentColor = '#4d8dff';
  const errorColor = '#d94545';
  const isJapanese = language === 'ja';

  useEffect(() => {
    const currentMolecule = useMoleculeStore.getState().molecule;
    const controller = new AbortController();
    void Promise.all([
      runAnalysisInWorker('properties', currentMolecule, controller.signal),
      runAnalysisInWorker('extended-properties', currentMolecule, controller.signal),
    ])
      .then(([properties, extendedProperties]) => {
        const molecularProps = properties as PropertiesDto;
        setState({ status: 'success', molecularProps, predictions: formatPredictedProperties(extendedProperties as Parameters<typeof formatPredictedProperties>[0]), sourceKey: moleculeKey });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ status: 'error', message: err instanceof Error ? err.message : String(err), sourceKey: moleculeKey });
      });
    return () => controller.abort();
  }, [moleculeKey]);

  const molecularProps = visibleState.status === 'success' ? visibleState.molecularProps : null;
  const predictions = visibleState.status === 'success' ? visibleState.predictions : [];

  return (
    <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {visibleState.status === 'error' && (
        <div
          style={{
            padding: '12px',
            backgroundColor: errorColor,
            color: 'white',
            borderRadius: '4px',
            fontSize: '11px',
          }}
        >
          プロパティを計算できませんでした
          <div style={{ fontSize: '9px', marginTop: '4px', opacity: 0.85 }}>{visibleState.message}</div>
        </div>
      )}

      {/* Molecular Properties */}
      {molecularProps && (
        <div style={{ border: `1px solid ${borderColor}`, borderRadius: '4px', overflow: 'hidden' }}>
          <div style={{ padding: '8px', backgroundColor: inputBg, borderBottom: `1px solid ${borderColor}` }}>
            <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor }}>{isJapanese ? '分子物性' : 'Molecular Properties'}</div>
          </div>

          <div style={{ padding: '8px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            {[
              { label: 'MW', value: molecularProps.molecular_weight?.toFixed(2) },
              { label: 'LogP', value: molecularProps.logp?.toFixed(2) },
              { label: 'HBA', value: molecularProps.hba },
              { label: 'HBD', value: molecularProps.hbd },
              { label: isJapanese ? '回転可能結合' : 'RotBonds', value: molecularProps.rotatable_bonds },
              { label: isJapanese ? '原子' : 'Atoms', value: molecule.atoms.length },
              { label: isJapanese ? '結合' : 'Bonds', value: molecule.bonds.length },
              { label: isJapanese ? '環' : 'Rings', value: molecularProps.ring_count },
            ].map((prop, idx) => (
              <div
                key={idx}
                style={{
                  padding: '6px',
                  backgroundColor: bgColor,
                  borderRadius: '3px',
                  border: `1px solid ${borderColor}`,
                }}
              >
                <div style={{ fontSize: '9px', color: labelColor }}>{prop.label}</div>
                <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginTop: '2px' }}>
                  {prop.value ?? (isJapanese ? '該当なし' : 'N/A')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {molecularProps && <MassReportSection />}

      {/* Predicted Properties */}
      {predictions.length > 0 && (
        <div style={{ border: `1px solid ${borderColor}`, borderRadius: '4px', overflow: 'hidden' }}>
          <div style={{ padding: '8px', backgroundColor: inputBg, borderBottom: `1px solid ${borderColor}` }}>
            <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor }}>
              {isJapanese ? '計算された物性' : 'Calculated Properties'}
            </div>
          </div>

          <div style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {predictions.map((pred, idx) => (
              <div key={idx} style={{ padding: '8px', backgroundColor: inputBg, borderRadius: '3px' }}>
                <div style={{ fontSize: '10px', fontWeight: 'bold', color: textColor }}>{pred.property}</div>
                <div style={{ fontSize: '11px', color: accentColor, marginTop: '4px', fontFamily: 'monospace' }}>
                  {pred.predictedValue}
                </div>
                <div style={{ fontSize: '9px', color: labelColor, marginTop: '4px' }}>
                  {pred.source}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Info */}
      <div style={{ fontSize: '9px', color: labelColor, lineHeight: '1.4' }}>
        {isJapanese
          ? 'chematicエンジンが分子構造から直接計算した値です（統計的予測ではなく決定論的な記述子）。'
          : 'Calculated directly from molecular structure using the chematic engine (deterministic descriptors, not statistical predictions).'}
      </div>
    </div>
  );
}
