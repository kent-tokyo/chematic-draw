import { useMoleculeStore } from '../../store/moleculeStore';
import { useUIStore } from '../../store/uiStore';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { browserDocumentHost } from '../../../lib/documentHost';

/** Copies a peptide or nucleic acid as HELM; the engine refuses anything else. */
export function HelmSection({ language }: { language: string }) {
  const molecule = useMoleculeStore((state) => state.molecule);
  const setStatus = useUIStore((state) => state.setStatus);
  // A chain HELM can say has nitrogen or phosphorus.
  if (!molecule.atoms.some((atom) => atom.element === 'N' || atom.element === 'P')) return null;
  const ja = language === 'ja';

  const copy = async () => {
    try {
      await browserDocumentHost.writeClipboard(await runAnalysisInWorker('helm', molecule) as string);
      setStatus(ja ? 'HELMをコピーしました' : 'HELM copied');
    } catch (error) {
      setStatus(`${ja ? 'コピーに失敗しました' : 'Copy failed'}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return <button type="button" onClick={() => void copy()}>{ja ? 'HELMとしてコピー' : 'Copy as HELM'}</button>;
}
