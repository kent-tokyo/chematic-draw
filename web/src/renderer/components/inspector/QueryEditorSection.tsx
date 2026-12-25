import React, { useState, useEffect, useRef } from 'react';
import { assertFileSize } from '../../../lib/fileSize';
import { AppLanguage } from '../../store/uiStore';
import * as wasmBridge from '../../wasm/wasmBridge';
import { QueryDocument, queryDocumentToMolecule, validateQueryDocument, serializeQueryDocument, parseQueryDocument, QueryAtomConstraint, QueryBondOrder } from '../../lib/queryDocument';
import { QueryConstraints } from './QueryConstraints';
import { useQueryDraft } from '../../hooks/useQueryDraft';
import { runQueryInWorker } from '../../lib/queryWorkerClient';
import { expandPolymer, selectMarkushSubstituent, semanticMarkushModel, validateMarkushExpansion } from '../../lib/specialChemistry';
import { editNucleicAcid } from '../../lib/specialChemistry';
import type { NucleicAcidBase, NucleicAcidSugar } from '../../lib/queryDocument';
import { downloadFile } from '../../lib/download';

export function QueryEditorSection({
  molecule,
  theme,
  language,
  textColor,
  bgColor,
  labelColor,
  pushUndo,
  setMolecule,
}: {
  molecule: import('../../store/types').MoleculeDto;
  theme: string;
  language: AppLanguage;
  textColor: string;
  bgColor: string;
  labelColor: string;
  pushUndo: () => void;
  setMolecule: (molecule: import('../../store/types').MoleculeDto) => void;
}) {
  const [status, setStatus] = useState('');
  const { draft, commitDraft, undoQuery, redoQuery, canUndo, canRedo } = useQueryDraft(molecule, () => setStatus(''));
  const queryFileInputRef = useRef<HTMLInputElement>(null);
  const [polymerRepeatCounts, setPolymerRepeatCounts] = useState<Record<string, string>>({});
  const [markushSelections, setMarkushSelections] = useState<Record<string, string>>({});
  const [semanticExpansionResults, setSemanticExpansionResults] = useState<Record<string, { smiles: string; sourceCount: number }>>({});
  const validationRunRef = useRef(0);
  const validationControllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => validationControllerRef.current?.abort(), []);
  const updateDraft = (value: string) => {
    try {
      const parsed = JSON.parse(value) as QueryDocument;
      commitDraft(parsed);
      setStatus('');
    } catch {
      setStatus(language === 'ja' ? 'JSONが不正です' : 'Invalid JSON');
    }
  };
  const updateQueryAtom = (id: number, patch: Partial<QueryAtomConstraint>) => {
    commitDraft({
      ...draft,
      atoms: draft.atoms.map((atom) => atom.id === id ? { ...atom, constraint: { ...atom.constraint, ...patch } } : atom),
    });
    setStatus('');
  };
  const updateQueryBond = (id: number, order: QueryBondOrder) => {
    commitDraft({ ...draft, bonds: draft.bonds.map((bond) => bond.id === id ? { ...bond, constraint: { ...bond.constraint, order } } : bond) });
    setStatus('');
  };
  const exportQuery = () => {
    try {
      const content = serializeQueryDocument(draft);
      downloadFile('query.schematic-query.json', content, 'application/json');
      setStatus(language === 'ja' ? 'query JSONを保存しました' : 'Saved query JSON');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const importQuery = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      assertFileSize(file);
      const imported = parseQueryDocument(await file.text());
      if (!imported) throw new Error(language === 'ja' ? 'query JSONの形式または内容が不正です' : 'Query JSON is invalid or unsupported');
      commitDraft(imported);
      setStatus(language === 'ja' ? 'query JSONを読み込みました' : 'Loaded query JSON');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      event.target.value = '';
    }
  };
  const json = JSON.stringify(draft, null, 2);
  const validate = () => {
    const validationRun = ++validationRunRef.current;
    validationControllerRef.current?.abort();
    const validationController = new AbortController();
    validationControllerRef.current = validationController;
    const errors = validateQueryDocument(draft);
    if (errors.length) setStatus(errors.map((error) => `${error.path}: ${error.message}`).join('; '));
    else if (draft.atoms.length === 0) setStatus(language === 'ja' ? '有効なクエリ; SMARTS: (空); 一致: 0' : 'Valid query; SMARTS: (empty); matches: 0');
    else {
      setStatus(language === 'ja' ? '有効なクエリ; WASMワーカーで確認中…' : 'Valid query; checking WASM worker…');
      void runQueryInWorker(draft, molecule, validationController.signal)
        .then((result) => {
          if (validationRun !== validationRunRef.current) return;
          setStatus(language === 'ja' ? `有効なクエリ; SMARTS: ${result.pattern}; 一致: ${result.matches.length}` : `Valid query; SMARTS: ${result.pattern}; matches: ${result.matches.length}`);
        })
        .catch((error) => {
          if (validationRun !== validationRunRef.current) return;
          setStatus(error instanceof Error ? error.message : String(error));
        });
    }
  };
  const apply = () => {
    try {
      const next = queryDocumentToMolecule(draft);
      pushUndo();
      setMolecule(next);
      setStatus(language === 'ja' ? 'クエリを損なわずに適用しました' : 'Applied without query loss');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const expand = (id: string) => {
    const repeatCount = Number(polymerRepeatCounts[id] ?? '2');
    try {
      commitDraft(expandPolymer(draft, id, repeatCount));
      setStatus(language === 'ja' ? `ポリマー反復単位を${repeatCount}回に展開しました。クエリJSONとして保持されます。` : `Expanded the polymer repeat unit ${repeatCount} times. It remains preserved as query JSON.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const selectSubstituent = (definitionId: string, substituentSmarts: string) => {
    try {
      selectMarkushSubstituent(draft, definitionId, substituentSmarts);
      setMarkushSelections((selections) => ({ ...selections, [definitionId]: substituentSmarts }));
      setStatus(language === 'ja' ? `Markush ${definitionId} に ${substituentSmarts} を選択しました。クエリJSONの意味は保持されます。` : `Selected ${substituentSmarts} for Markush ${definitionId}. Query JSON semantics remain preserved.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const expandMarkushSelection = (definitionId: string) => {
    const substituent = markushSelections[definitionId];
    const definition = (draft.markush ?? []).find((candidate) => candidate.id === definitionId);
    if (!definition || !substituent) {
      setStatus(language === 'ja' ? '先にMarkushの置換候補を選択してください。' : 'Choose a Markush substituent first.');
      return;
    }
    try {
      const alternative = definition.allowedSubstituentSmarts.indexOf(substituent);
      if (alternative < 0) throw new Error(`Substituent is not allowed by Markush definition: ${substituent}`);
      validateMarkushExpansion(draft, definitionId, substituent, molecule);
      const model = semanticMarkushModel(draft, molecule);
      wasmBridge.validateSemanticModel(model);
      const selectedModel = wasmBridge.applySemanticCommand(model, { group_id: definitionId, alternative });
      const expanded = wasmBridge.expandSemanticModel(selectedModel, molecule);
      setSemanticExpansionResults((results) => ({ ...results, [definitionId]: { smiles: expanded.smiles, sourceCount: expanded.source_to_expanded[definitionId]?.length ?? 0 } }));
      setStatus(language === 'ja' ? `Markush ${definitionId} を展開しました。結果は確認用で、元のクエリJSONは保持されます。` : `Expanded Markush ${definitionId}. The result is for review; the source query JSON remains preserved.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const applyMarkushExpansion = (definitionId: string) => {
    const result = semanticExpansionResults[definitionId];
    if (!result) return;
    try {
      const expandedMolecule = wasmBridge.parseMolecule(result.smiles);
      pushUndo();
      setMolecule(expandedMolecule);
      setStatus(language === 'ja' ? `Markush ${definitionId} の展開結果を分子へ適用しました。クエリJSONは保持されています。` : `Applied the Markush ${definitionId} expansion to the molecule. Query JSON remains preserved.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const updateResidue = (definitionId: string, residueId: string, patch: { base?: NucleicAcidBase; sugar?: NucleicAcidSugar; phosphateAttached?: boolean }) => {
    try {
      const definition = (draft.nucleicAcids ?? []).find((candidate) => candidate.id === definitionId);
      const residue = definition?.residues.find((candidate) => candidate.id === residueId);
      if (!definition || !residue) throw new Error(`Unknown nucleic-acid residue: ${residueId}`);
      commitDraft(editNucleicAcid(draft, definitionId, { residues: definition.residues.map((candidate) => candidate.id === residueId ? { ...candidate, ...patch } : candidate) }));
      setStatus(language === 'ja' ? `核酸残基 ${residueId} を更新しました。` : `Updated nucleic-acid residue ${residueId}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const specialCount = (draft.markush?.length ?? 0) + (draft.polymers?.length ?? 0) + (draft.nucleicAcids?.length ?? 0) + (draft.opaque?.length ?? 0);
  return <div style={{ padding: '12px', backgroundColor: bgColor, borderRadius: '4px', border: `1px solid ${labelColor}` }}>
    <div style={{ fontSize: '11px', fontWeight: 'bold', color: textColor, marginBottom: '8px' }}>{language === 'ja' ? 'クエリエディタ' : 'Query editor'}</div>
    {specialCount > 0 && <div role="status" style={{ marginBottom: '6px', padding: '6px', color: textColor, backgroundColor: theme === 'dark' ? '#3f3424' : '#fff4d6', border: '1px solid #d89b32', borderRadius: '3px', fontSize: '10px' }}>
      {language === 'ja' ? `特殊化学データ ${specialCount}件: 通常分子へ変換せず、クエリJSONとして保存されます。` : `${specialCount} special-chemistry item(s): preserved as query JSON and not flattened into an ordinary molecule.`}
    </div>}
    <details open style={{ marginBottom: '6px' }}>
      <summary style={{ cursor: 'pointer', color: textColor, fontSize: '10px' }}>
        {language === 'ja' ? '構造化制約（原子・結合）' : 'Structured constraints (atoms and bonds)'}
      </summary>
      <QueryConstraints draft={draft} language={language} textColor={textColor} labelColor={labelColor} onAtomChange={updateQueryAtom} onBondChange={updateQueryBond} />
    </details>
    {(draft.markush ?? []).map((definition) => <div key={definition.id} style={{ marginBottom: '6px', fontSize: '10px', color: textColor }}>
      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
        <span>{language === 'ja' ? `Markush ${definition.label}（結合点${definition.attachmentAtomIds.length}）` : `Markush ${definition.label} (${definition.attachmentAtomIds.length} attachment${definition.attachmentAtomIds.length === 1 ? '' : 's'})`}</span>
        <select aria-label={language === 'ja' ? `${definition.id}の置換候補` : `${definition.id} substituent`} value={markushSelections[definition.id] ?? ''} onChange={(event) => selectSubstituent(definition.id, event.target.value)} style={{ flex: 1, minWidth: 0 }}>
          <option value="">{language === 'ja' ? '置換候補を選択…' : 'Choose substituent…'}</option>
          {definition.allowedSubstituentSmarts.map((substituent) => <option key={substituent} value={substituent}>{substituent}</option>)}
        </select>
        <button type="button" onClick={() => expandMarkushSelection(definition.id)} disabled={!markushSelections[definition.id]} aria-label={language === 'ja' ? `${definition.id}を展開` : `Expand ${definition.id}`}>{language === 'ja' ? '展開' : 'Expand'}</button>
      </div>
      {semanticExpansionResults[definition.id] && <div data-testid={`markush-expansion-${definition.id}`} role="status" style={{ marginTop: '3px', padding: '4px', color: labelColor, backgroundColor: theme === 'dark' ? '#202b38' : '#f7f9fc', overflowWrap: 'anywhere' }}>
        {language === 'ja' ? '展開SMILES' : 'Expanded SMILES'}: {semanticExpansionResults[definition.id].smiles} ({semanticExpansionResults[definition.id].sourceCount} {language === 'ja' ? '件のsource mapping' : 'source mappings'})
        <button type="button" onClick={() => applyMarkushExpansion(definition.id)} style={{ display: 'block', marginTop: '4px' }} aria-label={language === 'ja' ? `${definition.id}の展開結果を適用` : `Apply ${definition.id} expansion`}>{language === 'ja' ? '分子へ適用' : 'Apply to molecule'}</button>
      </div>}
    </div>)}
    {(draft.polymers ?? []).map((polymer) => <div key={polymer.id} style={{ display: 'flex', gap: '4px', alignItems: 'center', marginBottom: '6px', fontSize: '10px', color: textColor }}>
      <span>{language === 'ja' ? `反復単位 ${polymer.id}` : `Repeat unit ${polymer.id}`}</span>
      <input type="number" min="1" max="100" aria-label={language === 'ja' ? `${polymer.id}の反復回数` : `${polymer.id} repeat count`} value={polymerRepeatCounts[polymer.id] ?? '2'} onChange={(event) => setPolymerRepeatCounts((counts) => ({ ...counts, [polymer.id]: event.target.value }))} style={{ width: '48px' }} />
      <button type="button" onClick={() => expand(polymer.id)}>{language === 'ja' ? '展開' : 'Expand'}</button>
    </div>)}
    {(draft.nucleicAcids ?? []).flatMap((definition) => definition.residues.map((residue) => <div key={`${definition.id}:${residue.id}`} style={{ display: 'flex', gap: '4px', alignItems: 'center', marginBottom: '6px', fontSize: '10px', color: textColor }}>
      <span>{language === 'ja' ? `核酸 ${residue.id}` : `Nucleic acid ${residue.id}`}</span>
      <select aria-label={`${residue.id} base`} value={residue.base} onChange={(event) => updateResidue(definition.id, residue.id, { base: event.target.value as NucleicAcidBase })}>
        {(['A', 'C', 'G', 'T', 'U', 'other'] as NucleicAcidBase[]).map((base) => <option key={base} value={base}>{base}</option>)}
      </select>
      <select aria-label={`${residue.id} sugar`} value={residue.sugar} onChange={(event) => updateResidue(definition.id, residue.id, { sugar: event.target.value as NucleicAcidSugar })}>
        {(['ribose', 'deoxyribose', 'unknown'] as NucleicAcidSugar[]).map((sugar) => <option key={sugar} value={sugar}>{sugar}</option>)}
      </select>
      <label><input type="checkbox" aria-label={`${residue.id} phosphate attached`} checked={residue.phosphateAttached === true} onChange={(event) => updateResidue(definition.id, residue.id, { phosphateAttached: event.target.checked })} /> P</label>
    </div>))}
    <textarea aria-label={language === 'ja' ? 'クエリドキュメントエディタ' : 'Query document editor'} value={json} onChange={(event) => updateDraft(event.target.value)} rows={8} style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'monospace', fontSize: '9px', backgroundColor: theme === 'dark' ? '#1e2530' : '#fff', color: textColor, border: `1px solid ${labelColor}` }} />
    <input ref={queryFileInputRef} data-testid="query-file-input" type="file" accept=".json,application/json" onChange={importQuery} style={{ display: 'none' }} />
    <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
      <button type="button" onClick={undoQuery} disabled={!canUndo} aria-label={language === 'ja' ? 'クエリを元に戻す' : 'Undo query edit'}>{language === 'ja' ? '元に戻す' : 'Undo'}</button>
      <button type="button" onClick={redoQuery} disabled={!canRedo} aria-label={language === 'ja' ? 'クエリをやり直す' : 'Redo query edit'}>{language === 'ja' ? 'やり直す' : 'Redo'}</button>
      <button type="button" onClick={() => queryFileInputRef.current?.click()} aria-label={language === 'ja' ? 'query JSONを読み込む' : 'Import query JSON'}>{language === 'ja' ? '読込' : 'Import'}</button>
      <button type="button" onClick={exportQuery} aria-label={language === 'ja' ? 'query JSONを保存する' : 'Export query JSON'}>{language === 'ja' ? '保存' : 'Export'}</button>
      <button onClick={validate} style={{ flex: 1 }}>{language === 'ja' ? '検証 / SMARTS' : 'Validate / SMARTS'}</button>
      <button onClick={apply} style={{ flex: 1 }} title={language === 'ja' ? 'クエリを通常の分子構造として適用します' : 'Apply the query as a concrete molecule'}>{language === 'ja' ? '分子として適用' : 'Apply as molecule'}</button>
    </div>
    {status && <div role="status" style={{ marginTop: '6px', color: textColor, fontSize: '10px', overflowWrap: 'anywhere' }}>{status}</div>}
  </div>;
}
