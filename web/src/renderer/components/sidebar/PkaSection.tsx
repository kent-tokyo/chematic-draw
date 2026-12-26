import React, { useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { panelColors } from '../../lib/theme';

export interface PkaSite { atom_id: number; pka: number; acid: boolean; group: string }

/** Rule-based pKa of each ionizable group; a click selects its atom. */
export function PkaSection() {
  const theme = useUIStore((s) => s.theme);
  const ja = useUIStore((s) => s.language) === 'ja';
  const molecule = useMoleculeStore((s) => s.molecule);
  const key = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const [found, setFound] = useState<{ key: string; sites: PkaSite[] }>({ key: '', sites: [] });
  const { borderColor, textColor, labelColor, inputBg } = panelColors(theme);

  useEffect(() => {
    const controller = new AbortController();
    void runAnalysisInWorker('pka', useMoleculeStore.getState().molecule, controller.signal)
      .then((sites) => setFound({ key, sites: sites as PkaSite[] }))
      .catch(() => {});
    return () => controller.abort();
  }, [key]);

  const sites = found.key === key ? found.sites : [];
  if (!sites.length) return null;
  return (
    <div data-testid="pka-section" style={{ border: `1px solid ${borderColor}`, borderRadius: '4px', overflow: 'hidden', color: textColor }}>
      <div style={{ padding: '8px', backgroundColor: inputBg, borderBottom: `1px solid ${borderColor}`, fontSize: '11px', fontWeight: 'bold' }}>
        {ja ? 'pKa（推定）' : 'pKa (estimate)'}
      </div>
      <div style={{ padding: '8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {sites.map((site) => (
          <button type="button" key={`${site.atom_id}-${site.group}`} onClick={() => { const store = useMoleculeStore.getState(); store.deselectAll(); store.selectAtom(site.atom_id, true); }}
            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, background: 'none', border: 0, color: 'inherit', font: 'inherit', fontSize: '11px', cursor: 'pointer', padding: 0 }}>
            <span>{site.group.replace(/_/g, ' ')} ({site.acid ? (ja ? '酸' : 'acid') : (ja ? '塩基' : 'base')})</span>
            <strong>{site.pka.toFixed(1)}</strong>
          </button>
        ))}
        <div style={{ fontSize: '9px', color: labelColor, lineHeight: 1.4 }}>
          {ja ? '官能基ごとの表の値です。置換基の影響はほとんど反映されないため、±1〜2 の目安です。'
            : 'A table value per functional group. Substituent effects are mostly not seen: read it as ±1–2.'}
        </div>
      </div>
    </div>
  );
}
