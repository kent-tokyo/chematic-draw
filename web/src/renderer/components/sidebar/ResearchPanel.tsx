import React, { useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { PropertiesDto } from '../../store/types';
import { copyText } from '../../lib/clipboard';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { nameOmitsStereo } from '../../lib/nameStereo';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { panelColors } from '../../lib/theme';

type ResearchState = { sourceKey: string } & (
  | { status: 'idle' | 'loading' }
  | { status: 'success'; properties: PropertiesDto; iupacName: string | null /* still being named */; inchi: string; inchikey: string; identifierError?: string }
  | { status: 'error'; message: string }
);

export function ResearchPanel() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const activeSidebarPanel = useUIStore((s) => s.activeSidebarPanel);
  const setStatus = useUIStore((s) => s.setStatus);
  const molecule = useMoleculeStore((s) => s.molecule);
  // Composition/connectivity fingerprint, not `molecule` itself — atom
  // count alone used to gate this effect, which missed any edit that
  // changes an atom's element/charge/isotope or a bond's order in place
  // (e.g. clicking an atom with an atom tool selected transmutes it
  // without changing atoms.length — see useCanvasInteraction.ts). The
  // canvas stays interactive while this tab is open, so that's reachable
  // without ever leaving the Research tab, and the displayed properties
  // silently kept describing the pre-edit molecule. Deliberately excludes
  // x/y position so dragging an atom (position-only, most frequent
  // molecule mutation while this tab could be open) doesn't re-trigger
  // the WASM property/IUPAC-name calls on every drag frame.
  const molKey = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const [state, setState] = useState<ResearchState>({ status: 'idle', sourceKey: '' });
  const visibleState: ResearchState = state.sourceKey === molKey ? state : { status: 'loading', sourceKey: molKey };

  // Switch to 'loading' before computing so a failure on a newly-selected
  // molecule can never be mistaken for "no molecule loaded" (its own
  // distinct, correct message) or for the previous molecule's result.
  useEffect(() => {
    if (activeSidebarPanel !== 'research') return;
    const currentMolecule = useMoleculeStore.getState().molecule;
    const controller = new AbortController();
    // Naming loads its own WASM on first use, so the rest is shown without it.
    const naming = runAnalysisInWorker('iupac', currentMolecule, controller.signal).catch(() => '(unavailable)');
    void Promise.all([
      runAnalysisInWorker('properties', currentMolecule, controller.signal),
      runAnalysisInWorker('identifiers', currentMolecule, controller.signal).catch((err) => ({ error: err instanceof Error ? err.message : String(err) })),
    ]).then(([properties, identifiers]) => {
      if (controller.signal.aborted) return;
      const identifierResult = identifiers as { inchi?: string; inchikey?: string; error?: string };
      setState({ status: 'success', properties: properties as PropertiesDto, iupacName: null, inchi: identifierResult.inchi ?? '', inchikey: identifierResult.inchikey ?? '', identifierError: identifierResult.error, sourceKey: molKey });
      void naming.then((iupacName) => {
        if (controller.signal.aborted) return;
        setState((shown) => (shown.status === 'success' && shown.sourceKey === molKey ? { ...shown, iupacName: iupacName as string } : shown));
      });
    }).catch((err) => {
      if (!controller.signal.aborted) setState({ status: 'error', message: err instanceof Error ? err.message : String(err), sourceKey: molKey });
    });
    return () => controller.abort();
  }, [molKey, activeSidebarPanel]);

  const loading = visibleState.status === 'loading' || visibleState.status === 'idle';
  const properties = visibleState.status === 'success' ? visibleState.properties : null;
  const iupacName = visibleState.status === 'success' ? visibleState.iupacName : '';
  const naming = iupacName === null;
  const inchi = visibleState.status === 'success' ? visibleState.inchi : '';
  const inchikey = visibleState.status === 'success' ? visibleState.inchikey : '';
  const identifierError = visibleState.status === 'success' ? visibleState.identifierError : undefined;

  const { textColor, labelColor } = panelColors(theme);
  const bgColor = theme === 'dark' ? '#2f3a47' : '#f3f5f8';

  const lipinski = {
    mw: (properties?.molecular_weight ?? 0) <= 500,
    logp: (properties?.logp ?? 0) <= 5,
    hba: (properties?.hba ?? 0) <= 10,
    hbd: (properties?.hbd ?? 0) <= 5,
  };

  const lipinskiPassed = Object.values(lipinski).filter(Boolean).length;

  const handleCopyIdentifier = async (label: string, value: string) => {
    try {
      await copyText(value);
      setStatus(language === 'ja' ? `${label}をクリップボードにコピーしました` : `${label} copied to clipboard`);
    } catch {
      setStatus(language === 'ja' ? `${label}のコピーに失敗しました` : `${label} copy failed`);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {loading && <div style={{ color: labelColor, fontSize: '12px' }}>{language === 'ja' ? '読み込み中…' : 'Loading...'}</div>}

      {!loading && properties && (
        <>
          <div>
            <label style={{ fontSize: '11px', color: labelColor }}>{language === 'ja' ? 'IUPAC名' : 'IUPAC Name'}</label>
            <div
              style={{
                marginTop: '4px',
                fontSize: '10px',
                color: textColor,
                padding: '8px',
                backgroundColor: bgColor,
                borderRadius: '3px',
                wordWrap: 'break-word',
                minHeight: '32px',
              }}
            >
              {naming ? <span style={{ color: labelColor }}>{language === 'ja' ? '名前を作成中…' : 'Naming…'}</span> : iupacName}
            </div>
            {nameOmitsStereo(iupacName ?? '', inchi) && (
              <div data-testid="research-name-no-stereo" style={{ fontSize: '9px', color: labelColor, marginTop: '4px' }}>
                {language === 'ja' ? 'この名前には立体（R/S・E/Z）が含まれていません。' : 'This name does not state the stereochemistry (R/S, E/Z).'}
              </div>
            )}
          </div>

          <div data-testid="research-identifiers" style={{ padding: '10px', backgroundColor: bgColor, borderRadius: '4px', border: `1px solid ${labelColor}` }}>
            <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginBottom: '4px' }}>{language === 'ja' ? '識別子' : 'Identifiers'}</div>
            <div style={{ fontSize: '9px', color: labelColor, marginBottom: '8px' }}>
              {language === 'ja' ? 'IUPAC公式ライブラリで生成した標準InChIです。立体指定のない二重結合は、描いた形のとおりに扱います。' : 'Standard InChI from the IUPAC InChI library. A double bond with no stated geometry is read as drawn.'}
            </div>
            {identifierError ? (
              <div role="alert" style={{ fontSize: '10px', color: '#f26d6d' }}>
                {language === 'ja' ? `識別子の生成に失敗しました: ${identifierError}` : `Identifier generation failed: ${identifierError}`}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '9px', color: labelColor }}>{language === 'ja' ? '標準InChI' : 'Standard InChI'}</div>
                  <div data-testid="research-inchi" style={{ fontSize: '9px', color: textColor, wordBreak: 'break-all', marginTop: '2px' }}>{inchi || 'Unavailable'}</div>
                  <button onClick={() => handleCopyIdentifier('InChI', inchi)} disabled={!inchi} style={{ marginTop: '4px', fontSize: '9px', padding: '3px 6px' }}>{language === 'ja' ? 'InChIをコピー' : 'Copy InChI'}</button>
                </div>
                <div>
                  <div style={{ fontSize: '9px', color: labelColor }}>{language === 'ja' ? '標準InChIKey' : 'Standard InChIKey'}</div>
                  <div data-testid="research-inchikey" style={{ fontSize: '9px', color: textColor, wordBreak: 'break-all', marginTop: '2px' }}>{inchikey || 'Unavailable'}</div>
                  <button onClick={() => handleCopyIdentifier('InChIKey', inchikey)} disabled={!inchikey} style={{ marginTop: '4px', fontSize: '9px', padding: '3px 6px' }}>{language === 'ja' ? 'InChIKeyをコピー' : 'Copy InChIKey'}</button>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '10px', color: labelColor }}>MW</div>
              <div data-testid="research-mw" style={{ fontSize: '14px', fontWeight: 'bold', color: textColor }}>
                {properties.molecular_weight?.toFixed(2) ?? 'N/A'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: labelColor }}>LogP</div>
              <div style={{ fontSize: '14px', fontWeight: 'bold', color: textColor }}>
                {properties.logp?.toFixed(2) ?? 'N/A'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: labelColor }}>TPSA</div>
              <div style={{ fontSize: '14px', fontWeight: 'bold', color: textColor }}>
                {properties.tpsa?.toFixed(2) ?? 'N/A'}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: labelColor }}>HBA/HBD</div>
              <div style={{ fontSize: '14px', fontWeight: 'bold', color: textColor }}>
                {properties.hba ?? 0} / {properties.hbd ?? 0}
              </div>
            </div>
          </div>

          <div>
            <label style={{ fontSize: '11px', color: labelColor }}>{language === 'ja' ? 'Lipinskiの5則' : "Lipinski's Rule of 5"}</label>
            <div style={{ marginTop: '8px', fontSize: '10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ color: lipinski.mw ? '#58c97a' : '#f26d6d' }}>
                ✓ MW ≤ 500 ({properties.molecular_weight?.toFixed(0)})
              </div>
              <div style={{ color: lipinski.logp ? '#58c97a' : '#f26d6d' }}>
                ✓ LogP ≤ 5 ({properties.logp?.toFixed(1)})
              </div>
              <div style={{ color: lipinski.hba ? '#58c97a' : '#f26d6d' }}>
                ✓ HBA ≤ 10 ({properties.hba})
              </div>
              <div style={{ color: lipinski.hbd ? '#58c97a' : '#f26d6d' }}>
                ✓ HBD ≤ 5 ({properties.hbd})
              </div>
              <div style={{ marginTop: '4px', fontWeight: 'bold', color: textColor }}>
                Passed: {lipinskiPassed}/4 rules
              </div>
            </div>
          </div>
        </>
      )}

      {visibleState.status === 'error' && (
        <div style={{ color: '#f26d6d', fontSize: '12px', textAlign: 'center', padding: '20px 0' }}>
          プロパティを計算できませんでした
          <div style={{ fontSize: '10px', marginTop: '4px', opacity: 0.85 }}>{visibleState.message}</div>
        </div>
      )}

      {!loading && visibleState.status !== 'error' && !properties && (
        <div style={{ color: labelColor, fontSize: '12px', textAlign: 'center', padding: '20px 0' }}>
          No molecule loaded
        </div>
      )}
    </div>
  );
}
