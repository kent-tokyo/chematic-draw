import { useState, useEffect, useMemo, useRef } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { ElementPicker } from '../inspector/ElementPicker';
import { AtomDto, BondDto } from '../../store/types';
import * as wasmBridge from '../../wasm/wasmBridge';
import { runSmartsSearchInWorker } from '../../lib/queryWorkerClient';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { BOND_STEREO } from '../../../../../packages/chematic-contract/src/index';
import { FunctionalGroupsSection, ValidationSection, SmartsSection } from '../inspector/InspectorSections';
import { QueryEditorSection } from '../inspector/QueryEditorSection';
import { RepeatUnitSection } from '../inspector/RepeatUnitSection';

export function InspectorPanel({ mode = 'properties' }: { mode?: 'properties' | 'query' | 'stereo' }) {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const selectedAtomIdForInspector = useUIStore((s) => s.selectedAtomIdForInspector);
  const selectedBondIdForInspector = useUIStore((s) => s.selectedBondIdForInspector);
  const setActiveSidebarPanel = useUIStore((s) => s.setActiveSidebarPanel);
  const molecule = useMoleculeStore((s) => s.molecule);
  const setMolecule = useMoleculeStore((s) => s.setMolecule);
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
  const updateAtom = useMoleculeStore((s) => s.updateAtom);
  const updateBond = useMoleculeStore((s) => s.updateBond);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);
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

  const bgColor = theme === 'dark' ? '#1e2530' : '#f9f9f9';
  const textColor = theme === 'dark' ? '#d8deea' : '#1d2430';
  const inputBg = theme === 'dark' ? '#2f3a47' : '#ffffff';
  const inputBorder = theme === 'dark' ? '#3a4a57' : '#d0d0d0';
  const labelColor = theme === 'dark' ? '#a0a8b8' : '#555555';

  const handleAtomUpdate = (key: keyof AtomDto, value: any) => {
    if (selectedAtom) {
      pushUndo();
      updateAtom(selectedAtom.id, { [key]: value });
    }
  };

  const handleBondUpdate = (key: keyof BondDto, value: any) => {
    if (selectedBond) {
      pushUndo();
      updateBond(selectedBond.id, { [key]: value });
    }
  };

  if (mode === 'query') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ color: textColor, fontSize: '12px', fontWeight: 600 }}>{language === 'ja' ? '高度なクエリ機能' : 'Advanced query tools'}</div>
        <SmartsSection bgColor={bgColor} labelColor={labelColor} textColor={textColor} theme={theme} language={language} smartsPattern={smartsPattern} setSmartsPattern={setSmartsPattern} smartsMatches={smartsMatches} smartsStatus={smartsStatus} handleSmartsSearch={handleSmartsSearch} selectSmartsMatches={selectSmartsMatches} />
        <QueryEditorSection molecule={molecule} theme={theme} language={language} textColor={textColor} bgColor={bgColor} labelColor={labelColor} pushUndo={pushUndo} setMolecule={setMolecule} />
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

  if (!selectedAtom && !selectedBond) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {queryLink}
        <div style={{ color: labelColor, fontSize: '12px', textAlign: 'center', padding: '20px 0' }}>
          {language === 'ja' ? '原子または結合を選択して検査' : 'Select an atom or bond to inspect'}
        </div>
        <RepeatUnitSection language={language} textColor={textColor} labelColor={labelColor} />
        <FunctionalGroupsSection bgColor={bgColor} labelColor={labelColor} textColor={textColor} language={language} functionalGroups={visibleFunctionalGroups} />
        <ValidationSection bgColor={bgColor} labelColor={labelColor} textColor={textColor} language={language} validationErrors={visibleValidation.errors} validationWarnings={visibleValidation.warnings} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {queryLink}
      <RepeatUnitSection language={language} textColor={textColor} labelColor={labelColor} />
      {selectedAtom && (
        <>
          <div>
            <label style={{ fontSize: '11px', color: labelColor }}>{language === 'ja' ? '元素' : 'Element'}</label>
            <ElementPicker
              currentElement={selectedAtom.element}
              onSelect={(el) => handleAtomUpdate('element', el)}
              theme={theme}
            />
          </div>

          <div>
            <label style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
              {language === 'ja' ? '電荷' : 'Charge'}
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px' }}>
              {[-2, -1, 0, 1, 2].map((ch) => (
                <button
                  key={ch}
                  onClick={() => handleAtomUpdate('charge', ch)}
                  style={{
                    padding: '6px',
                    border: `1px solid ${inputBorder}`,
                    borderRadius: '3px',
                    backgroundColor: (selectedAtom.charge ?? 0) === ch ? '#4d8dff' : inputBg,
                    color: (selectedAtom.charge ?? 0) === ch ? 'white' : textColor,
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                  }}
                >
                  {ch > 0 ? `+${ch}` : ch}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
              {language === 'ja' ? '同位体（質量数）' : 'Isotope (mass number)'}
            </label>
            <input
              type="number"
              min="1"
              placeholder={language === 'ja' ? '天然存在比' : 'natural abundance'}
              value={selectedAtom.isotope ?? ''}
              onChange={(e) =>
                handleAtomUpdate('isotope', e.target.value ? parseInt(e.target.value, 10) : undefined)
              }
              style={{
                width: '100%',
                padding: '6px',
                border: `1px solid ${inputBorder}`,
                borderRadius: '3px',
                backgroundColor: inputBg,
                color: textColor,
                fontSize: '11px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label htmlFor="atom-map-number" style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
              {language === 'ja' ? '原子マップ番号' : 'Atom map number'}
            </label>
            <input
              id="atom-map-number"
              data-testid="atom-map-number"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              aria-describedby="atom-map-help"
              value={selectedAtom.atom_map || ''}
              onChange={(e) => {
                const value = e.target.value;
                if (value === '') {
                  handleAtomUpdate('atom_map', 0);
                  return;
                }
                const parsed = Number(value);
                if (Number.isSafeInteger(parsed) && parsed >= 0) handleAtomUpdate('atom_map', parsed);
              }}
              style={{
                width: '100%',
                padding: '6px',
                border: `1px solid ${inputBorder}`,
                borderRadius: '3px',
                backgroundColor: inputBg,
                color: textColor,
                fontSize: '11px',
                boxSizing: 'border-box',
              }}
            />
            <div id="atom-map-help" style={{ fontSize: '9px', color: labelColor, marginTop: '4px' }}>
              {language === 'ja' ? '反応の対応原子を同じ番号で指定します。0は未指定です。' : 'Use the same number to identify an atom across a reaction; 0 means unspecified.'}
            </div>
          </div>

          <div style={{ fontSize: '10px', color: labelColor, padding: '8px', backgroundColor: theme === 'dark' ? '#2f3a47' : '#f3f5f8', borderRadius: '3px' }}>
            <strong>{language === 'ja' ? '原子ID:' : 'Atom ID:'}</strong> {selectedAtom.id}
            <br />
            <strong>{language === 'ja' ? '位置:' : 'Position:'}</strong> ({selectedAtom.x.toFixed(1)}, {selectedAtom.y.toFixed(1)})
          </div>
        </>
      )}

      {selectedBond && (
        <>
          <div>
            <label htmlFor="inspector-bond-order" style={{ fontSize: '11px', color: labelColor }}>{language === 'ja' ? '結合次数' : 'Bond order'}</label>
            <select
              id="inspector-bond-order"
              aria-label={language === 'ja' ? '結合次数' : 'Bond order'}
              value={selectedBond.order}
              onChange={(e) => handleBondUpdate('order', parseInt(e.target.value))}
              style={{
                width: '100%',
                padding: '6px',
                border: `1px solid ${inputBorder}`,
                borderRadius: '3px',
                backgroundColor: inputBg,
                color: textColor,
                fontSize: '11px',
                boxSizing: 'border-box',
              }}
            >
              <option value={1}>{language === 'ja' ? '単結合' : 'Single'}</option>
              <option value={2}>{language === 'ja' ? '二重結合' : 'Double'}</option>
              <option value={3}>{language === 'ja' ? '三重結合' : 'Triple'}</option>
              <option value={4}>{language === 'ja' ? '芳香族' : 'Aromatic'}</option>
              <option value={0}>{language === 'ja' ? '水素結合' : 'Hydrogen bond'}</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
              {language === 'ja' ? '立体化学' : 'Stereo'}
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
              {[
                { label: language === 'ja' ? 'なし' : 'None', value: BOND_STEREO.None },
                { label: language === 'ja' ? '⌟ 太線くさび' : '⌟ Wedge', value: BOND_STEREO.WedgeUp },
                { label: language === 'ja' ? '⌞ 破線くさび' : '⌞ Dash', value: BOND_STEREO.WedgeDown },
              ].map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => handleBondUpdate('stereo', opt.value)}
                  style={{
                    padding: '6px',
                    border: `1px solid ${inputBorder}`,
                    borderRadius: '3px',
                    backgroundColor: (selectedBond.stereo ?? 0) === opt.value ? '#4d8dff' : inputBg,
                    color: (selectedBond.stereo ?? 0) === opt.value ? 'white' : textColor,
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ fontSize: '10px', color: labelColor, padding: '8px', backgroundColor: theme === 'dark' ? '#2f3a47' : '#f3f5f8', borderRadius: '3px' }}>
            <strong>{language === 'ja' ? '結合ID:' : 'Bond ID:'}</strong> {selectedBond.id}
            <br />
            <strong>{language === 'ja' ? '始点:' : 'From:'}</strong> {selectedBond.from} <strong>{language === 'ja' ? '終点:' : 'To:'}</strong> {selectedBond.to}
          </div>
        </>
      )}

    </div>
  );
}
