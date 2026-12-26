import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import type { SdfFileResult } from '../renderer/workers/analysisWorker';
import { browserDocumentHost } from '../lib/documentHost';

/** Without a progress report for this long, a conversion is given up. */
const CONVERSION_TIMEOUT_MS = 2 * 60_000;

interface Props {
  japanese: boolean;
  onStatus: (message: string) => void;
  style: React.CSSProperties;
}

function conversionReport({ errors, warnings }: Pick<SdfFileResult, 'errors' | 'warnings'>): string {
  const rows = [
    ...errors.map((problem) => ({ ...problem, kind: 'error' })),
    ...warnings.map((problem) => ({ ...problem, kind: 'warning' })),
  ].sort((a, b) => a.record - b.record);
  return `record\tkind\tmessage\n${rows.map((row) => `${row.record}\t${row.kind}\t${row.message.replace(/\s+/g, ' ')}`).join('\n')}\n`;
}

/** Convert every record of an SDF file and download the result, without opening any of them. */
export function BulkSdfButtons({ japanese, onStatus, style }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const format = useRef<'sdf' | 'smiles'>('smiles');
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const choose = (to: 'sdf' | 'smiles') => {
    format.current = to;
    input.current?.click();
  };

  const convert = async (file: File) => {
    const to = format.current;
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    onStatus(japanese ? `${file.name} を変換中…` : `Converting ${file.name}...`);
    try {
      const result = await runAnalysisInWorker(
        'convert-sdf', undefined, controller.signal, undefined, undefined,
        {
          format: to,
          file,
          timeoutMs: CONVERSION_TIMEOUT_MS,
          onProgress: (percent) => onStatus(japanese ? `${file.name} を変換中… ${percent}%` : `Converting ${file.name}... ${percent}%`),
        },
      ) as SdfFileResult;
      if (result.converted > 0) {
        const name = file.name.replace(/\.[^.]*$/, '') || 'structures';
        browserDocumentHost.download(`${name}-converted.${to === 'sdf' ? 'sdf' : 'smi'}`, result.text, 'text/plain;charset=utf-8');
      }
      // The status line has room for one problem; the file lists them all.
      if (result.errors.length + result.warnings.length > 0) {
        const name = file.name.replace(/\.[^.]*$/, '') || 'structures';
        browserDocumentHost.download(`${name}-conversion-report.tsv`, conversionReport(result), 'text/tab-separated-values;charset=utf-8');
      }
      const problem = result.errors[0] ?? result.warnings[0];
      const detail = problem
        ? (japanese ? `（${problem.record}件目: ${problem.message}）` : ` (record ${problem.record}: ${problem.message})`)
        : '';
      onStatus((japanese
        ? `${result.converted}件を変換、${result.errors.length}件は変換できませんでした`
        : `${result.converted} converted, ${result.errors.length} failed`) + detail);
    } catch (error) {
      if (controller.signal.aborted) {
        onStatus(japanese ? '変換を中止しました' : 'Conversion cancelled');
        return;
      }
      onStatus(`${japanese ? '変換に失敗しました' : 'Conversion failed'}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      {running && (
        <button type="button" data-testid="browser-bulk-sdf-cancel" onClick={() => abort.current?.abort()} style={style}>
          {japanese ? '変換を中止' : 'Cancel conversion'}
        </button>
      )}
      {/* Outside the toolbar, whose own file input is the one for opening a document. */}
      {createPortal(
        <input
          ref={input}
          type="file"
          accept=".sdf,.sd"
          data-testid="browser-bulk-sdf-input"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void convert(file);
          }}
        />,
        document.body,
      )}
      <button type="button" data-testid="browser-bulk-sdf-smiles" disabled={running} onClick={() => choose('smiles')} style={style}>
        {japanese ? 'SDF一括→SMILES' : 'Batch SDF → SMILES'}
      </button>
      <button type="button" data-testid="browser-bulk-sdf-sdf" disabled={running} onClick={() => choose('sdf')} style={style}>
        {japanese ? 'SDF一括→SDF' : 'Batch SDF → SDF'}
      </button>
    </>
  );
}
