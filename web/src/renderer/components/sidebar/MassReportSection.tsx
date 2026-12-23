import React, { useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { elementalLine, hrmsLine, ions, MassAnalysis } from '../../lib/massReport';

/** Exact mass, elemental analysis and isotope pattern of the whole drawing. */
export function MassReportSection() {
  const theme = useUIStore((s) => s.theme);
  const isJapanese = useUIStore((s) => s.language) === 'ja';
  const molecule = useMoleculeStore((s) => s.molecule);
  const moleculeKey = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const [result, setResult] = useState<{ key: string; analysis: MassAnalysis } | null>(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    runAnalysisInWorker('mass', useMoleculeStore.getState().molecule, controller.signal)
      .then((value) => setResult({ key: moleculeKey, analysis: value as MassAnalysis }))
      // The properties request beside this one already reports analysis errors.
      .catch(() => setResult(null));
    return () => controller.abort();
  }, [moleculeKey]);

  if (result?.key !== moleculeKey || result.analysis.elements.length === 0) return null;
  const { analysis } = result;
  const border = `1px solid ${theme === 'dark' ? '#3a4a57' : '#e0e0e0'}`;
  const color = theme === 'dark' ? '#d8deea' : '#1d2430';
  const muted = theme === 'dark' ? '#a0a8b8' : '#555555';

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text)
      .then(() => setCopied(text))
      .catch(() => setCopied(''));
  };

  return (
    <section aria-label={isJapanese ? '質量と組成' : 'Mass and composition'} style={{ border, borderRadius: 4, padding: 8, color, fontSize: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>{isJapanese ? '質量と組成' : 'Mass and composition'}</strong>
      <div>{analysis.formula}　{isJapanese ? '精密質量' : 'Exact mass'} {analysis.exact_mass.toFixed(4)}</div>
      {[elementalLine(analysis), ...ions(analysis).map(hrmsLine)].map((line) => (
        <div key={line} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <span style={{ flex: 1, fontFamily: 'monospace', fontSize: 10, userSelect: 'text' }}>{line}</span>
          <button type="button" onClick={() => copy(line)} aria-label={`${isJapanese ? 'コピー' : 'Copy'}: ${line}`} style={{ fontSize: 10 }}>
            {copied === line ? '✓' : isJapanese ? 'コピー' : 'Copy'}
          </button>
        </div>
      ))}
      {analysis.isotopes.length > 0 && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10 }}>
          <caption style={{ textAlign: 'left', color: muted }}>{isJapanese ? '同位体パターン（電荷なし）' : 'Isotope pattern (neutral)'}</caption>
          <tbody>
            {analysis.isotopes.slice(0, 12).map((peak) => (
              <tr key={peak.mass}>
                <td style={{ fontFamily: 'monospace', width: 72 }}>{peak.mass.toFixed(4)}</td>
                <td style={{ fontFamily: 'monospace', width: 40, textAlign: 'right' }}>{(peak.intensity * 100).toFixed(1)}</td>
                <td style={{ paddingLeft: 6 }}>
                  <div style={{ height: 6, width: `${peak.intensity * 100}%`, background: '#4d8dff' }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
