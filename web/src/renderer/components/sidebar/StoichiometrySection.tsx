import React, { useEffect, useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { useReactionSchemeStore } from '../../store/reactionSchemeStore';
import type { PropertiesDto } from '../../store/types';
import { moleculeStructureKey } from '../../lib/moleculeKey';
import { runAnalysisInWorker } from '../../lib/analysisWorkerClient';
import { amounts, Component, componentsFromCanvas, figures, MAX_COMPONENTS, referenceAmount, Role, RowInput } from '../../lib/stoichiometry';

const EMPTY_ROW: RowInput = { equivalents: '', density: '', actualMass: '', purity: '', concentration: '' };
const ROLE_NAMES: Record<Role, [string, string]> = { reactant: ['Reactant', '反応物'], agent: ['Reagent', '反応剤'], product: ['Product', '生成物'] };

/** Reagent table of the reaction on the canvas, or else of the current reaction step. */
export function StoichiometrySection() {
  const theme = useUIStore((s) => s.theme);
  const japanese = useUIStore((s) => s.language) === 'ja';
  const molecule = useMoleculeStore((s) => s.molecule);
  const step = useReactionSchemeStore((s) => (s.scheme ? s.scheme.steps[s.scheme.currentStepIndex] : undefined));
  const components = useMemo<Component[]>(() => componentsFromCanvas(molecule) ?? [
    ...(step?.reactants ?? []).map((part): Component => ({ role: 'reactant', molecule: part })),
    ...(step?.agents ?? []).map((part): Component => ({ role: 'agent', molecule: part })),
    ...(step?.products ?? []).map((part): Component => ({ role: 'product', molecule: part })),
  ], [molecule, step]);
  const tooMany = components.length > MAX_COMPONENTS;
  const key = tooMany ? '' : components.map((item) => `${item.role}:${moleculeStructureKey(item.molecule)}`).join('|');
  const [properties, setProperties] = useState<{ key: string; list: PropertiesDto[] }>({ key: '', list: [] });
  const [inputs, setInputs] = useState<Record<number, RowInput>>({});
  const [referenceIndex, setReferenceIndex] = useState(0);
  const [value, setValue] = useState('');
  const [unit, setUnit] = useState<'mg' | 'mmol'>('mg');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    // One at a time: each request in flight holds a worker with its own engine.
    void (async () => {
      const list: PropertiesDto[] = [];
      for (const item of components) {
        list.push(await runAnalysisInWorker('properties', item.molecule, controller.signal) as PropertiesDto);
      }
      setProperties({ key, list });
    })().catch(() => setProperties({ key: '', list: [] }));
    return () => controller.abort();
    // `key` changes with the structures, not when atoms are only moved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const border = `1px solid ${theme === 'dark' ? '#3a4a57' : '#e0e0e0'}`;
  const color = theme === 'dark' ? '#d8deea' : '#1d2430';
  const muted = theme === 'dark' ? '#a0a8b8' : '#555555';
  const title = japanese ? '試薬量の表' : 'Stoichiometry';
  const ready = key !== '' && properties.key === key;

  const reference = components[referenceIndex]?.role === 'reactant' ? referenceIndex : components.findIndex((item) => item.role === 'reactant');
  const referenceMmol = ready && reference >= 0 ? referenceAmount(value, unit, properties.list[reference].molecular_weight, inputs[reference]?.purity) : null;
  const rows = ready ? components.map((item, index) => {
    const props = properties.list[index];
    const input = inputs[index] ?? EMPTY_ROW;
    // The reference reagent is what was weighed: its equivalents are 1.
    const used = index === reference ? { ...input, equivalents: '1' } : input;
    return { index, role: item.role, props, input, result: amounts(referenceMmol, props.molecular_weight, used, item.role === 'product') };
  }) : [];

  const update = (index: number, change: Partial<RowInput>) =>
    setInputs((current) => ({ ...current, [index]: { ...(current[index] ?? EMPTY_ROW), ...change } }));

  const copy = () => {
    const header = japanese
      ? ['区分', '分子式', '分子量', '当量', 'mmol', 'mg', 'µL', '実収量 mg', '収率 %', '純度 %', '濃度 mol/L']
      : ['Role', 'Formula', 'MW', 'Equiv', 'mmol', 'mg', 'µL', 'Actual mg', 'Yield %', 'Purity %', 'mol/L'];
    const lines = rows.map((row) => [
      ROLE_NAMES[row.role][japanese ? 1 : 0], row.props.formula, row.props.molecular_weight.toFixed(2),
      row.index === reference ? '1' : row.input.equivalents || '1',
      figures(row.result.mmol), figures(row.result.mass), figures(row.result.volume),
      row.input.actualMass, figures(row.result.yield), row.input.purity ?? '', row.input.concentration ?? '',
    ].join('\t'));
    void navigator.clipboard.writeText([header.join('\t'), ...lines].join('\n'))
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };

  const field = (label: string, current: string, onChange: (next: string) => void, placeholder = '') => (
    <label style={{ display: 'flex', flexDirection: 'column', fontSize: 9, color: muted, flex: 1, minWidth: 0 }}>
      {label}
      <input inputMode="decimal" value={current} placeholder={placeholder} onChange={(event) => { onChange(event.target.value); setCopied(false); }} style={{ width: '100%', boxSizing: 'border-box', fontSize: 10 }} />
    </label>
  );

  return (
    <section aria-label={title} style={{ border, borderRadius: 4, padding: 8, color, fontSize: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>{title}</strong>
      {components.length === 0 && (
        <span style={{ color: muted, fontSize: 10 }}>
          {japanese
            ? 'キャンバスに反応矢印を描き、左に原料、右に生成物を置くと表になります。'
            : 'Draw a reaction arrow with starting materials on its left and products on its right.'}
        </span>
      )}
      {tooMany && (
        <span role="status" style={{ color: muted, fontSize: 10 }}>
          {japanese
            ? `図の断片が${components.length}個あります。表は${MAX_COMPONENTS}個まで表示します。`
            : `The drawing has ${components.length} separate pieces. The table covers up to ${MAX_COMPONENTS}.`}
        </span>
      )}
      {rows.map((row) => (
        <div key={row.index} style={{ borderTop: border, paddingTop: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 9, color: muted }}>{ROLE_NAMES[row.role][japanese ? 1 : 0]}</span>
            <span style={{ fontWeight: 'bold' }}>{row.props.formula}</span>
            <span style={{ color: muted }}>{row.props.molecular_weight.toFixed(2)}</span>
            {row.role === 'reactant' && (
              <label style={{ marginLeft: 'auto', fontSize: 9 }}>
                <input type="radio" name="stoichiometry-reference" checked={row.index === reference} onChange={() => setReferenceIndex(row.index)} />
                {japanese ? '基準' : 'Reference'}
              </label>
            )}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {row.index === reference ? (
              <>
                {field(japanese ? '量' : 'Amount', value, setValue)}
                <select aria-label={japanese ? '単位' : 'Unit'} value={unit} onChange={(event) => setUnit(event.target.value as 'mg' | 'mmol')} style={{ fontSize: 10, alignSelf: 'flex-end' }}>
                  <option value="mg">mg</option>
                  <option value="mmol">mmol</option>
                </select>
              </>
            ) : field(japanese ? '当量' : 'Equivalents', row.input.equivalents, (next) => update(row.index, { equivalents: next }), '1')}
            {row.role === 'product'
              ? field(japanese ? '実収量 mg' : 'Actual mg', row.input.actualMass, (next) => update(row.index, { actualMass: next }))
              : field(japanese ? '密度 g/mL' : 'Density g/mL', row.input.density, (next) => update(row.index, { density: next }))}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {field(japanese ? '純度 %' : 'Purity %', row.input.purity ?? '', (next) => update(row.index, { purity: next }), '100')}
            {row.role !== 'product' && field(japanese ? '濃度 mol/L' : 'Conc. mol/L', row.input.concentration ?? '', (next) => update(row.index, { concentration: next }))}
          </div>
          {row.result.mmol !== null && (
            <div style={{ fontFamily: 'monospace', fontSize: 10 }}>
              {figures(row.result.mmol)} mmol · {row.role === 'product' ? (japanese ? '理論 ' : 'theory ') : ''}{figures(row.result.mass)} mg
              {row.role !== 'product' && row.result.volume !== null && ` · ${figures(row.result.volume)} µL`}
              {row.role === 'product' && row.result.yield !== null && ` · ${japanese ? '収率' : 'yield'} ${row.result.yield.toFixed(1)}%`}
            </div>
          )}
        </div>
      ))}
      {rows.length > 0 && (
        <button type="button" onClick={copy} style={{ fontSize: 10, alignSelf: 'flex-start' }}>
          {copied ? '✓' : japanese ? '表をコピー' : 'Copy table'}
        </button>
      )}
    </section>
  );
}
