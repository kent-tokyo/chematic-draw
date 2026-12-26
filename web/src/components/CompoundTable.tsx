import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import type { AnalysisOperation } from '../renderer/workers/analysisWorker';
import {
  FACT_COLUMNS, readCompounds, sortRows, toCsv, toSdfList, toSmilesList,
  type CompoundFacts, type CompoundFile, type CompoundRow, type SortKey,
} from '../renderer/lib/compoundTable';
import { mergeTemplateIntoMolecule } from '../renderer/lib/templateMerge';
import { useMoleculeStore } from '../renderer/store/moleculeStore';
import { useCanvasStore } from '../renderer/store/canvasStore';
import type { MoleculeDto } from '../renderer/store/types';
import { browserDocumentHost } from '../lib/documentHost';

const ROW = 92;
const HEADER = 30;
/** Rows drawn above and below those in view. */
const SPARE = 4;
const CHUNK = 500;
const TIMEOUT_MS = 2 * 60_000;

function compoundTask<T>(operation: AnalysisOperation, rows: CompoundRow[], signal?: AbortSignal, format?: string): Promise<T> {
  const inputs = JSON.stringify(rows.map(({ kind, structure }) => ({ kind, structure })));
  return runAnalysisInWorker(operation, undefined, signal, undefined, inputs, { format, timeoutMs: TIMEOUT_MS }) as Promise<T>;
}

interface Props { japanese: boolean; onClose: () => void; onStatus: (message: string) => void; hidden: boolean }

/** Compounds of an SDF, CSV or SMILES file: pictures, properties, sorting, substructure filter, export. */
export function CompoundTable({ japanese: ja, onClose, onStatus, hidden }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [file, setFile] = useState<CompoundFile | null>(null);
  const [facts, setFacts] = useState<ReadonlyMap<number, CompoundFacts>>(new Map());
  const [pictures, setPictures] = useState<ReadonlyMap<number, string>>(new Map());
  const [pattern, setPattern] = useState('');
  const [matches, setMatches] = useState<ReadonlySet<number> | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: { kind: 'id' }, descending: false });
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(600);
  const [problem, setProblem] = useState('');
  const [searching, setSearching] = useState(false);
  const opened = useRef(0);
  const search = useRef<AbortController | null>(null);

  const open = async (chosen: File) => {
    const turn = opened.current += 1;
    search.current?.abort();
    try {
      const next = readCompounds(chosen.name, await chosen.text());
      if (turn !== opened.current) return;
      setName(chosen.name);
      setFile(next);
      setFacts(new Map());
      setPictures(new Map());
      setMatches(null);
      setSort({ key: { kind: 'id' }, descending: false });
      setScroll(0);
      setProblem('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  // Properties of every row, a few hundred at a time, so the table is usable at once.
  useEffect(() => {
    if (!file) return undefined;
    const controller = new AbortController();
    void (async () => {
      const known = new Map<number, CompoundFacts>();
      for (let start = 0; start < file.rows.length; start += CHUNK) {
        const rows = file.rows.slice(start, start + CHUNK);
        const found = await compoundTask<CompoundFacts[]>('compound-facts', rows, controller.signal);
        rows.forEach((row, i) => known.set(row.id, found[i]));
        setFacts(new Map(known));
      }
    })().catch((error: unknown) => {
      if (!controller.signal.aborted) setProblem(error instanceof Error ? error.message : String(error));
    });
    return () => controller.abort();
  }, [file]);

  const rows = useMemo(() => {
    if (!file) return [];
    const kept = matches ? file.rows.filter((row) => matches.has(row.id)) : file.rows;
    return sortRows(kept, facts, sort.key, sort.descending);
  }, [file, facts, matches, sort]);

  const first = Math.max(0, Math.floor(scroll / ROW) - SPARE);
  const visible = useMemo(() => rows.slice(first, first + Math.ceil(height / ROW) + SPARE * 2), [rows, first, height]);

  // Pictures of the rows in view only.
  useEffect(() => {
    const missing = visible.filter((row) => !pictures.has(row.id));
    if (!missing.length) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void compoundTask<string[]>('compound-svg', missing, controller.signal).then((svgs) => {
        setPictures((current) => {
          const next = new Map(current);
          missing.forEach((row, i) => next.set(row.id, svgs[i] ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgs[i])}` : ''));
          return next;
        });
      }).catch(() => {});
    }, 50);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [visible, pictures]);

  const filter = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file) return;
    search.current?.abort();
    const controller = new AbortController();
    search.current = controller;
    const smarts = pattern.trim();
    setProblem('');
    if (!smarts) { setMatches(null); setSearching(false); return; }
    setSearching(true);
    try {
      const found = new Set<number>();
      for (let start = 0; start < file.rows.length; start += CHUNK) {
        const some = file.rows.slice(start, start + CHUNK);
        const hits = await compoundTask<boolean[]>('compound-match', some, controller.signal, smarts);
        some.forEach((row, i) => { if (hits[i]) found.add(row.id); });
      }
      setMatches(found);
      setScroll(0);
    } catch (error) {
      if (!controller.signal.aborted) setProblem(`${ja ? '絞り込めません' : 'Cannot filter'}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (search.current === controller) setSearching(false);
    }
  };

  const save = async (format: 'sdf' | 'csv' | 'smi') => {
    if (!file) return;
    const stem = `${name.replace(/\.[^.]*$/, '') || 'compounds'}-table`;
    try {
      let text: string;
      if (format === 'csv') text = toCsv(file, rows, facts);
      else if (format === 'smi') text = toSmilesList(rows, facts);
      else {
        const molfiles = new Map<number, string>();
        const drawn = rows.filter((row) => row.kind === 'smiles');
        for (let start = 0; start < drawn.length; start += CHUNK) {
          const some = drawn.slice(start, start + CHUNK);
          const written = await compoundTask<string[]>('compound-molfile', some);
          some.forEach((row, i) => molfiles.set(row.id, written[i]));
        }
        text = toSdfList(rows, molfiles);
      }
      browserDocumentHost.download(`${stem}.${format}`, new Blob([text], { type: 'text/plain;charset=utf-8' }), 'text/plain;charset=utf-8');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const place = async (row: CompoundRow) => {
    try {
      const molecule = await runAnalysisInWorker('parse', undefined, undefined, undefined, row.structure) as MoleculeDto;
      const { canvasSize, screenToWorld } = useCanvasStore.getState();
      const center = screenToWorld(canvasSize.width / 2, canvasSize.height / 2);
      const middle = (axis: 'x' | 'y') => molecule.atoms.reduce((sum, atom) => sum + atom[axis], 0) / (molecule.atoms.length || 1);
      useMoleculeStore.getState().edit((current) => mergeTemplateIntoMolecule(current, molecule, center.x - middle('x'), center.y - middle('y')));
      onStatus(ja ? `${row.name || `${row.id}件目`}を図に置きました` : `Placed ${row.name || `compound ${row.id}`} on the page`);
      onClose();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  const body = useRef<HTMLDivElement>(null);
  const measure = useCallback(() => setHeight(body.current?.clientHeight || 600), []);
  useEffect(() => {
    if (hidden) return undefined;
    measure();
    // Scrolling is forgotten while hidden.
    if (body.current) body.current.scrollTop = scroll;
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
    // Only when shown: `scroll` changes on every scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hidden, measure, file, matches, sort]);

  const columns = `48px 140px minmax(120px, 1fr) repeat(${FACT_COLUMNS.length}, 90px) repeat(${file?.columns.length ?? 0}, minmax(110px, 1fr)) 90px`;
  const heading = (label: string, key: SortKey) => {
    const active = JSON.stringify(sort.key) === JSON.stringify(key);
    return (
      <div role="columnheader" key={JSON.stringify(key)} aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
        <button type="button" onClick={() => { setSort({ key, descending: active && !sort.descending }); setScroll(0); if (body.current) body.current.scrollTop = 0; }} style={{ background: 'none', border: 0, color: 'inherit', font: 'inherit', fontWeight: 600, cursor: 'pointer', padding: 0 }}>
          {label}{active ? (sort.descending ? ' ↓' : ' ↑') : ''}
        </button>
      </div>
    );
  };
  const cell: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
  const unread = file ? [...facts.values()].filter((known) => known.error).length : 0;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={ja ? '化合物一覧' : 'Compound table'} onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape') onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: hidden ? 'none' : 'flex', flexDirection: 'column', background: 'Canvas', color: 'CanvasText', padding: 12, gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <strong>{ja ? '化合物一覧' : 'Compound table'}</strong>
        <input ref={input} type="file" accept=".sdf,.sd,.mol,.csv,.tsv,.tab,.smi,.smiles,.txt" hidden data-testid="compound-table-input"
          onChange={(event) => { const chosen = event.target.files?.[0]; event.target.value = ''; if (chosen) void open(chosen); }} />
        <button type="button" autoFocus onClick={() => input.current?.click()}>{ja ? 'ファイルを開く（SDF・CSV・SMILES）' : 'Open file (SDF, CSV, SMILES)'}</button>
        <form onSubmit={(event) => void filter(event)} style={{ display: 'flex', gap: 4 }}>
          <input aria-label={ja ? '部分構造（SMARTS / SMILES）' : 'Substructure (SMARTS / SMILES)'} placeholder={ja ? '部分構造（SMARTS / SMILES）' : 'Substructure (SMARTS / SMILES)'} value={pattern} onChange={(event) => setPattern(event.target.value)} spellCheck={false} />
          <button type="submit" disabled={!file || searching}>{ja ? '絞り込む' : 'Filter'}</button>
        </form>
        <button type="button" disabled={!file} onClick={() => void save('sdf')}>{ja ? 'SDFで書き出し' : 'Export SDF'}</button>
        <button type="button" disabled={!file} onClick={() => void save('csv')}>{ja ? 'CSVで書き出し' : 'Export CSV'}</button>
        <button type="button" disabled={!file} onClick={() => void save('smi')}>{ja ? 'SMILESで書き出し' : 'Export SMILES'}</button>
        <button type="button" onClick={onClose} style={{ marginLeft: 'auto' }}>{ja ? '閉じる' : 'Close'}</button>
      </div>
      <div role="status" data-testid="compound-table-status">
        {file && (ja
          ? `${name}: ${file.rows.length}件中${rows.length}件を表示${facts.size < file.rows.length ? `、物性を計算中 ${facts.size}/${file.rows.length}` : ''}${unread ? `、読めない構造 ${unread}件` : ''}`
          : `${name}: ${rows.length} of ${file.rows.length} shown${facts.size < file.rows.length ? `, computing properties ${facts.size}/${file.rows.length}` : ''}${unread ? `, ${unread} unreadable` : ''}`)}
        {searching && (ja ? '　絞り込み中…' : ' Filtering…')}
        {problem && <span role="alert" style={{ color: '#c62828' }}> {problem}</span>}
      </div>
      {file && (
        <div ref={body} role="table" aria-rowcount={rows.length} data-testid="compound-table-body" onScroll={(event) => setScroll(event.currentTarget.scrollTop)} style={{ flex: 1, overflow: 'auto', border: '1px solid GrayText' }}>
          <div role="row" style={{ display: 'grid', gridTemplateColumns: columns, gap: 8, height: HEADER, alignItems: 'center', position: 'sticky', top: 0, background: 'Canvas', borderBottom: '1px solid GrayText', width: 'max-content', minWidth: '100%', zIndex: 1 }}>
            {heading('#', { kind: 'id' })}
            <div role="columnheader">{ja ? '構造' : 'Structure'}</div>
            {heading(ja ? '名前' : 'Name', { kind: 'name' })}
            {FACT_COLUMNS.map((column) => heading(column.label, { kind: 'fact', key: column.key }))}
            {file.columns.map((column) => heading(column, { kind: 'field', name: column }))}
            <div role="columnheader" />
          </div>
          <div style={{ height: rows.length * ROW, position: 'relative' }}>
            {visible.map((row, i) => (
              <div role="row" key={row.id} data-testid="compound-row" style={{ display: 'grid', gridTemplateColumns: columns, gap: 8, height: ROW, alignItems: 'center', position: 'absolute', top: (first + i) * ROW, width: 'max-content', minWidth: '100%', borderBottom: '1px solid rgba(128,128,128,0.3)' }}>
                <div role="cell">{row.id}</div>
                <div role="cell">
                  {pictures.get(row.id) ? <img src={pictures.get(row.id)} alt={facts.get(row.id)?.smiles ?? row.name} style={{ width: 140, height: ROW - 6, objectFit: 'contain', background: '#fff' }} />
                    : <span>{pictures.has(row.id) ? (ja ? '読めません' : 'Unreadable') : '…'}</span>}
                </div>
                <div role="cell" style={cell} title={row.name}>{row.name}</div>
                {FACT_COLUMNS.map((column) => <div role="cell" key={column.key} style={cell}>{facts.get(row.id)?.[column.key] ?? ''}</div>)}
                {file.columns.map((column) => <div role="cell" key={column} style={cell} title={row.fields.get(column)}>{row.fields.get(column)}</div>)}
                <div role="cell"><button type="button" onClick={() => void place(row)}>{ja ? '図に置く' : 'Place'}</button></div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
