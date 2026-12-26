import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runAnalysisInWorker } from '../renderer/lib/analysisWorkerClient';
import type { SdfConversion } from '../renderer/wasm/wasmBridge';
import { browserDocumentHost } from '../lib/documentHost';

const CONVERSION_TIMEOUT_MS = 10 * 60_000;

interface Props {
  japanese: boolean;
  onStatus: (message: string) => void;
  style: React.CSSProperties;
}

function conversionReport({ errors, warnings }: SdfConversion): string {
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

  const choose = (to: 'sdf' | 'smiles') => {
    format.current = to;
    input.current?.click();
  };

  const convert = async (file: File) => {
    const to = format.current;
    setRunning(true);
    onStatus(japanese ? `${file.name} を変換中…` : `Converting ${file.name}...`);
    try {
      const result = await runAnalysisInWorker(
        'convert-sdf', undefined, undefined, undefined, await file.text(),
        { format: to, timeoutMs: CONVERSION_TIMEOUT_MS },
      ) as SdfConversion;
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
      onStatus(`${japanese ? '変換に失敗しました' : 'Conversion failed'}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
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
