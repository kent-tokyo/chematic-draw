import { useState, useEffect, useMemo, useRef } from 'react';
import { useUIStore } from '../../store/uiStore';
import { updateAtom, updateBond } from '../../../../../packages/chematic-contract/src/index';
import { useMoleculeStore } from '../../store/moleculeStore';
import { AtomProperties } from '../inspector/AtomProperties';
import { BondProperties } from '../inspector/BondProperties';
import { inspectorColors } from '../inspector/inspectorColors';
import { AtomDto, BondDto } from '../../store/types';
import * as wasmBridge from '../../wasm/wasmBridge';
import { runSmartsSearchInWorker } from '../../lib/queryWorkerClient';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { BOND_STEREO } from '../../../../../packages/chematic-contract/src/index';
import { FunctionalGroupsSection, ValidationSection, SmartsSection } from '../inspector/InspectorSections';
import { QueryEditorSection } from '../inspector/QueryEditorSection';
import { RepeatUnitSection } from '../inspector/RepeatUnitSection';
import { SgroupSection } from '../inspector/SgroupSection';
import { HelmSection } from '../inspector/HelmSection';
import { numberCompounds } from '../../lib/compoundNumbers';
import { PageItemSection } from '../inspector/PageItemSection';

export function InspectorPanel({ mode = 'properties' }: { mode?: 'properties' | 'query' | 'stereo' }) {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const selectedAtomIdForInspector = useUIStore((s) => s.selectedAtomIdForInspector);
  const selectedBondIdForInspector = useUIStore((s) => s.selectedBondIdForInspector);
  const setActiveSidebarPanel = useUIStore((s) => s.setActiveSidebarPanel);
  const molecule = useMoleculeStore((s) => s.molecule);
  // Derived live, every render, from molecule.atoms + the tracked id — never
  // a stale snapshot. Deliberately NOT gated on the atom's `selected` flag:
  // right-click sets this id without ever touching `selected` (and bonds
  // have no left-click select at all), so a `selected`-based fallback would
  // make right-click lose to whatever was left-clicked earlier instead of
  // showing the atom just right-clicked. The tracked id is simply "the atom
  // the most recent selection action (left-click, right-click, or keyboard
  // roving-focus) pointed at" — each of those sets it directly, in the
  // order the actions happen, which already matches "most recently
  // selected" for the ordinary case without needing a separate fallback.
  const selectedAtom: AtomDto | null = molecule.atoms.find((a) => a.id === selectedAtomIdForInspector) ?? null;
  const selectedBond: BondDto | null = molecule.bonds.find((b) => b.id === selectedBondIdForInspector) ?? null;
  const edit = useMoleculeStore((s) => s.edit);
  const [smartsPattern, setSmartsPattern] = useState('');
  const [smartsMatches, setSmartsMatches] = useState<number[]>([]);
  const [smartsStatus, setSmartsStatus] = useState('');
  const smartsSearchControllerRef = useRef<AbortController | null>(null);
  const moleculeKey = useMemo(() => moleculeStructureKey(molecule), [molecule]);
  const [validationState, setValidationState] = useState<{ sourceKey: string; errors: string[]; warnings: string[] }>({ sourceKey: '', errors: [], warnings: [] });
  const [functionalGroupState, setFunctionalGroupState] = useState<{ sourceKey: string; groups: string[] }>({ sourceKey: '', groups: [] });
  const visibleValidation = validationState.sourceKey === moleculeKey ? validationState : { sourceKey: moleculeKey, errors: [], warnings: [] };
  const visibleFunctionalGroups = functionalGroupState.sourceKey === moleculeKey ? functionalGroupState.groups : [];

  // A result is meaningful only for the structure it searched. Selection is
  // deliberately excluded from moleculeStructureKey, so selecting matches
  // does not erase the result; an actual atom/bond edit does.
  useEffect(() => {
    smartsSearchControllerRef.current?.abort();
    // This effect invalidates derived async-result state at an external
    // document identity boundary; keeping stale matches visible is worse
    // than the intentional synchronous reset.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSmartsMatches([]);
    setSmartsStatus('');
  }, [moleculeKey]);

  // Validate molecule. `result?.errors ?? []` used to silently mask a real
  // bug: validate_molecule returned a serde_json::json!() Value, which
  // serde_wasm_bindgen serializes as a JS Map, so `.errors` was always
  // undefined regardless of the actual validation outcome — the fallback
  // fired on every call, not just during startup. Fixed on the Rust side
  // (ValidationResultDto, a concrete #[derive(Serialize)] struct, serializes
  // as a plain object). The `?? []`/try-catch stays as a defensive guard,
  // not a workaround for anything currently broken.
  useEffect(() => {
    const currentMolecule = useMoleculeStore.getState().molecule;
    try {
      const result = wasmBridge.validateMolecule(currentMolecule);
      // WASM analysis is the effect boundary; the source key prevents stale publication.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setValidationState({ sourceKey: moleculeKey, errors: result?.errors ?? [], warnings: result?.warnings ?? [] });
    } catch {
      setValidationState({ sourceKey: moleculeKey, errors: ['Validation error'], warnings: [] });
    }
  }, [moleculeKey]);

  // SMARTS search
  useEffect(() => () => smartsSearchControllerRef.current?.abort(), []);

  const handleSmartsSearch = async () => {
    smartsSearchControllerRef.current?.abort();
    if (!smartsPattern.trim()) {
      setSmartsMatches([]);
      setSmartsStatus(language === 'ja' ? 'SMARTSパターンを入力してください' : 'Enter a SMARTS pattern');
      return;
    }
    const controller = new AbortController();
    smartsSearchControllerRef.current = controller;
    setSmartsStatus(language === 'ja' ? '検索中…' : 'Searching…');
    try {
      const result = await runSmartsSearchInWorker(smartsPattern, molecule, controller.signal);
      if (controller.signal.aborted) return;
      setSmartsMatches(result.matches);
      setSmartsStatus(result.matches.length === 0
        ? (language === 'ja' ? '一致する原子はありません' : 'No matching atoms')
        : (language === 'ja' ? `${result.matches.length}個の原子が一致` : `Found ${result.matches.length} atoms matching`));
    } catch (error) {
      if (controller.signal.aborted) return;
      setSmartsMatches([]);
      setSmartsStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const selectSmartsMatches = () => {
    const moleculeStore = useMoleculeStore.getState();
    moleculeStore.deselectAll();
    const availableIds = new Set(moleculeStore.molecule.atoms.map((atom) => atom.id));
    const matchingIds = smartsMatches.filter((id) => availableIds.has(id));
    matchingIds.forEach((id) => moleculeStore.selectAtom(id, true));
    if (matchingIds.length > 0) {
      useUIStore.getState().setSelectedAtomIdForInspector(matchingIds[0]);
      useUIStore.getState().setActiveSidebarPanel('inspector');
    }
  };

  // Identify functional groups
  useEffect(() => {
    const currentMolecule = useMoleculeStore.getState().molecule;
    if (currentMolecule.atoms.length > 0) {
      try {
        const groups = wasmBridge.identifyFunctionalGroups(currentMolecule);
        // WASM analysis is the effect boundary; the source key prevents stale publication.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setFunctionalGroupState({ sourceKey: moleculeKey, groups });
      } catch {
        setFunctionalGroupState({ sourceKey: moleculeKey, groups: [] });
      }
    } else {
      setFunctionalGroupState({ sourceKey: moleculeKey, groups: [] });
    }
  }, [moleculeKey]);

  const { bgColor, textColor, labelColor } = inspectorColors(theme);

  const handleAtomUpdate = <K extends keyof AtomDto>(key: K, value: AtomDto[K]) => {
    if (selectedAtom) {
      edit((current) => updateAtom(current, selectedAtom.id, { [key]: value }));
    }
  };

  const handleBondUpdate = <K extends keyof BondDto>(key: K, value: BondDto[K]) => {
    if (selectedBond) {
      edit((current) => updateBond(current, selectedBond.id, { [key]: value }));
    }
  };

  if (mode === 'query') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ color: textColor, fontSize: '12px', fontWeight: 600 }}>{language === 'ja' ? '高度なクエリ機能' : 'Advanced query tools'}</div>
        <SmartsSection bgColor={bgColor} labelColor={labelColor} textColor={textColor} theme={theme} language={language} smartsPattern={smartsPattern} setSmartsPattern={setSmartsPattern} smartsMatches={smartsMatches} smartsStatus={smartsStatus} handleSmartsSearch={handleSmartsSearch} selectSmartsMatches={selectSmartsMatches} />
        <QueryEditorSection molecule={molecule} theme={theme} language={language} textColor={textColor} bgColor={bgColor} labelColor={labelColor} edit={edit} />
      </div>
    );
  }

  if (mode === 'stereo') {
    if (!selectedBond) {
      return <div style={{ color: labelColor, fontSize: '12px', textAlign: 'center', padding: '20px 0' }}>{language === 'ja' ? '結合を選択して立体表現を設定' : 'Select a bond to set its stereo representation'}</div>;
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <strong style={{ color: textColor, fontSize: '12px' }}>{language === 'ja' ? `結合 ${selectedBond.id} の立体化学` : `Bond ${selectedBond.id} stereochemistry`}</strong>
        {[
          { label: language === 'ja' ? 'なし' : 'None', value: BOND_STEREO.None },
          { label: language === 'ja' ? '実線くさび' : 'Solid wedge', value: BOND_STEREO.WedgeUp },
          { label: language === 'ja' ? '破線くさび' : 'Hashed wedge', value: BOND_STEREO.WedgeDown },
        ].map((option) => <button key={option.value} type="button" onClick={() => handleBondUpdate('stereo', option.value)} aria-pressed={(selectedBond.stereo ?? 0) === option.value}>{option.label}</button>)}
      </div>
    );
  }

  const queryLink = (
    <button type="button" onClick={() => setActiveSidebarPanel('query')} style={{ width: '100%' }}>
      {language === 'ja' ? '高度なクエリ機能' : 'Advanced query tools'}
    </button>
  );

  const numberButton = (
    <button type="button" onClick={() => edit(numberCompounds)} disabled={molecule.atoms.length === 0} style={{ width: '100%' }}>
      {language === 'ja' ? '化合物番号を振る' : 'Number compounds'}
    </button>
  );

  if (!selectedAtom && !selectedBond) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {queryLink}
        <div style={{ color: labelColor, fontSize: '12px', textAlign: 'center', padding: '20px 0' }}>
          {language === 'ja' ? '原子または結合を選択して検査' : 'Select an atom or bond to inspect'}
        </div>
        <PageItemSection />
        {numberButton}
        <RepeatUnitSection language={language} textColor={textColor} labelColor={labelColor} />
        <SgroupSection language={language} textColor={textColor} labelColor={labelColor} />
        <HelmSection language={language} />
        <FunctionalGroupsSection bgColor={bgColor} labelColor={labelColor} textColor={textColor} language={language} functionalGroups={visibleFunctionalGroups} />
        <ValidationSection bgColor={bgColor} labelColor={labelColor} textColor={textColor} language={language} validationErrors={visibleValidation.errors} validationWarnings={visibleValidation.warnings} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {queryLink}
      <PageItemSection />
      {numberButton}
      <RepeatUnitSection language={language} textColor={textColor} labelColor={labelColor} />
      <SgroupSection language={language} textColor={textColor} labelColor={labelColor} />
      <HelmSection language={language} />
      {selectedAtom && <AtomProperties atom={selectedAtom} onUpdate={handleAtomUpdate} />}
      {selectedBond && <BondProperties bond={selectedBond} onUpdate={handleBondUpdate} />}

    </div>
  );
}
