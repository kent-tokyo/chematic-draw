import React, { useEffect, useRef, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import type { MoleculeDto } from '../../store/types';
import type { McsResultDto } from '../../wasm/wasmBridge';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { panelColors } from '../../lib/theme';

/** Offline maximum common substructure against a typed SMILES. */
export function McsComparison() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const molecule = useMoleculeStore((s) => s.molecule);
  const [comparisonSmiles, setComparisonSmiles] = useState('');
  const [mcsResult, setMcsResult] = useState<McsResultDto | null>(null);
  const [similarityResult, setSimilarityResult] = useState<number | null>(null);
  const [mcsError, setMcsError] = useState('');
  const mcsControllerRef = useRef<AbortController | null>(null);
  const { borderColor, textColor, labelColor, inputBg, accentColor } = panelColors(theme);

  useEffect(() => () => mcsControllerRef.current?.abort(), []);

  const handleMcsSearch = async () => {
    const controller = new AbortController();
    mcsControllerRef.current?.abort();
    mcsControllerRef.current = controller;
    setMcsResult(null);
    setSimilarityResult(null);
    setMcsError('');
    if (!comparisonSmiles.trim()) return;

    try {
      const comparisonMolecule = await runAnalysisInWorker('parse', undefined, controller.signal, undefined, comparisonSmiles.trim()) as MoleculeDto;
      const [result, similarity] = await Promise.all([
        runAnalysisInWorker('mcs', molecule, controller.signal, comparisonMolecule) as Promise<McsResultDto>,
        runAnalysisInWorker('similarity', molecule, controller.signal, comparisonMolecule) as Promise<number>,
      ]);
      if (!controller.signal.aborted && molecule === useMoleculeStore.getState().molecule) {
        setMcsResult(result);
        setSimilarityResult(similarity);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setMcsError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      data-testid="mcs-search"
      style={{ borderTop: `1px solid ${borderColor}`, paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}
    >
      <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor }}>{language === 'ja' ? '最大共通部分構造' : 'Maximum common substructure'}</div>
      <div style={{ fontSize: '9px', color: labelColor, lineHeight: '1.4' }}>
        Compare the current molecule with another SMILES locally. No network request is made.
      </div>
      <input
        aria-label="MCS comparison SMILES"
        type="text"
        value={comparisonSmiles}
        onChange={(e) => setComparisonSmiles(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && handleMcsSearch()}
        placeholder="e.g. Cc1ccccc1"
        style={{
          width: '100%',
          boxSizing: 'border-box',
          padding: '7px',
          border: `1px solid ${borderColor}`,
          borderRadius: '3px',
          backgroundColor: inputBg,
          color: textColor,
          fontSize: '10px',
        }}
      />
      <button
        data-testid="mcs-search-button"
        onClick={handleMcsSearch}
        disabled={molecule.atoms.length === 0 || !comparisonSmiles.trim()}
        style={{
          padding: '7px',
          backgroundColor: accentColor,
          color: 'white',
          border: 'none',
          borderRadius: '4px',
          cursor: molecule.atoms.length === 0 || !comparisonSmiles.trim() ? 'default' : 'pointer',
          fontSize: '10px',
          fontWeight: 'bold',
          opacity: molecule.atoms.length === 0 || !comparisonSmiles.trim() ? 0.5 : 1,
        }}
      >
        Find MCS
      </button>
      {mcsError && (
        <div role="alert" style={{ fontSize: '10px', color: '#f26d6d' }}>
          MCS search failed: {mcsError}
        </div>
      )}
      {mcsResult && (
        <div
          data-testid="mcs-result"
          style={{ padding: '8px', backgroundColor: inputBg, border: `1px solid ${borderColor}`, borderRadius: '4px', color: textColor, fontSize: '10px', lineHeight: '1.6' }}
        >
          <div style={{ fontWeight: 'bold', marginBottom: '3px' }}>{language === 'ja' ? 'MCS結果' : 'MCS result'}</div>
          <div>Similarity: {(mcsResult.similarity * 100).toFixed(1)}%</div>
          {similarityResult !== null && <div>Tanimoto (ECFP4): {(similarityResult * 100).toFixed(1)}%</div>}
          <div>Common atoms: {mcsResult.common_atoms.length}</div>
          <div>Common bonds: {mcsResult.common_bonds.length}</div>
          <div style={{ color: labelColor }}>Search budget: {mcsResult.search_budget_ms} ms</div>
        </div>
      )}
    </div>
  );
}
