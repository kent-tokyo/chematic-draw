import React, { useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { NmrEstimate, NmrSignal, shiftLine, skippedReason, splittingText } from '../../lib/nmrEstimate';

type State = { key: string } & ({ estimate: NmrEstimate } | { error: string });

/** 1H and 13C shift estimates of the whole drawing, with their uncertainty. */
export function NmrEstimateSection() {
  const theme = useUIStore((s) => s.theme);
  const japanese = useUIStore((s) => s.language) === 'ja';
  const molecule = useMoleculeStore((s) => s.molecule);
  const key = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const [state, setState] = useState<State | null>(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (molecule.atoms.length === 0) return;
    const controller = new AbortController();
    runAnalysisInWorker('nmr-estimate', molecule, controller.signal)
      .then((value) => setState({ key, estimate: value as NmrEstimate }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
    // `key` changes only when the structure does; moving atoms keeps the estimate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const border = `1px solid ${theme === 'dark' ? '#3a4a57' : '#e0e0e0'}`;
  const color = theme === 'dark' ? '#d8deea' : '#1d2430';
  const muted = theme === 'dark' ? '#a0a8b8' : '#555555';

  const select = (signal: NmrSignal) => {
    const { deselectAll, selectAtom, molecule: current } = useMoleculeStore.getState();
    deselectAll();
    signal.atoms.forEach((index) => selectAtom(current.atoms[index].id, true));
  };

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => setCopied(text)).catch(() => setCopied(''));
  };

  const estimate = state?.key === key && 'estimate' in state ? state.estimate : null;

  return (
    <section aria-label={japanese ? 'NMR予測' : 'NMR estimate'} style={{ border, borderRadius: 4, padding: 8, color, fontSize: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>{japanese ? '構造からの予測（推定値）' : 'Estimated from the drawing'}</strong>
      {molecule.atoms.length === 0 && <span style={{ color: muted }}>{japanese ? '構造を描くと表示します。' : 'Draw a structure to see estimates.'}</span>}
      {state?.key === key && 'error' in state && <span role="alert" style={{ color: '#d94545' }}>{state.error}</span>}
      {estimate && molecule.atoms.length > 0 && ([['13C', estimate.carbon], ['1H', estimate.proton]] as const).map(([nucleus, spectrum]) => (
        <div key={nucleus} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {spectrum.signals.length > 0 && (
            <>
              <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <span style={{ flex: 1, fontFamily: 'monospace', fontSize: 10, userSelect: 'text' }}>{shiftLine(nucleus, spectrum.signals)}</span>
                <button type="button" onClick={() => copy(shiftLine(nucleus, spectrum.signals))} aria-label={`${japanese ? 'コピー' : 'Copy'}: ${nucleus}`} style={{ fontSize: 10 }}>
                  {copied === shiftLine(nucleus, spectrum.signals) ? '✓' : japanese ? 'コピー' : 'Copy'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {spectrum.signals.map((signal) => (
                  <button type="button" key={signal.atoms.join('-')} onClick={() => select(signal)} title={japanese ? '該当する原子を選択' : 'Select these atoms'} style={{ fontSize: 10, fontFamily: 'monospace' }}>
                    {signal.shift.toFixed(nucleus === '1H' ? 2 : 1)} ±{signal.uncertainty.toFixed(nucleus === '1H' ? 2 : 1)}{signal.multiplicity ? ` ${splittingText(signal)}` : ''}
                  </button>
                ))}
              </div>
            </>
          )}
          {[...new Set(spectrum.unsupported.map((item) => item.reason))].map((reason) => (
            <span key={reason} style={{ color: muted, fontSize: 10 }}>
              {nucleus}: {spectrum.unsupported.filter((item) => item.reason === reason).length} {japanese ? '原子は予測なし' : 'atoms not estimated'} ({skippedReason(reason, japanese)})
            </span>
          ))}
        </div>
      ))}
      <span style={{ color: muted, fontSize: 9, lineHeight: 1.4 }}>
        {japanese
          ? '±は測定値の8割が入った幅です。分裂は一次の n+1 則、J は典型的な範囲で、m は判定できない信号です。溶媒は考慮しません。モデルは NMRexp（CC BY 4.0）で学習。'
          : '± is the range that held four in five measured shifts. Splitting follows the first-order n+1 rule with typical J ranges; m marks signals it cannot call. Solvent is not considered. Model fitted to NMRexp (CC BY 4.0).'}
      </span>
    </section>
  );
}
