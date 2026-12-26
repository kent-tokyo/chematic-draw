import React, { useMemo, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { panelColors } from '../../lib/theme';
import { assertFileSize } from '../../../lib/fileSize';
import { parseJcamp, reversedAxis, thinSpectrum, type Spectrum1d } from '../../lib/jcamp';

const WIDTH = 300;
const HEIGHT = 160;

/** A measured spectrum from a JCAMP-DX file, drawn beside the structure. */
export function MeasuredSpectrumSection() {
  const theme = useUIStore((s) => s.theme);
  const ja = useUIStore((s) => s.language) === 'ja';
  const [spectrum, setSpectrum] = useState<Spectrum1d | null>(null);
  const [problem, setProblem] = useState('');
  const { borderColor, textColor, labelColor, accentColor } = panelColors(theme);

  const plot = useMemo(() => {
    if (!spectrum) return null;
    const points = thinSpectrum(spectrum);
    const bounds = (values: number[]) => values.reduce(([low, high], v) => [Math.min(low, v), Math.max(high, v)], [Infinity, -Infinity]);
    const [minX, maxX] = bounds(points.map((point) => point.x));
    const [lowY, maxY] = bounds(points.map((point) => point.y));
    const minY = spectrum.peaks ? Math.min(0, lowY) : lowY;
    const reverse = reversedAxis(spectrum);
    const sx = (x: number) => { const at = ((x - minX) / (maxX - minX || 1)) * WIDTH; return Number((reverse ? WIDTH - at : at).toFixed(2)); };
    const sy = (y: number) => Number((HEIGHT - 4 - ((y - minY) / (maxY - minY || 1)) * (HEIGHT - 8)).toFixed(2));
    const path = spectrum.peaks
      ? points.map((point) => `M${sx(point.x)} ${sy(minY)}V${sy(point.y)}`).join('')
      : points.map((point, i) => `${i ? 'L' : 'M'}${sx(point.x)} ${sy(point.y)}`).join('');
    const label = (value: number) => Number(value.toPrecision(5)).toString();
    return { path, left: label(reverse ? maxX : minX), right: label(reverse ? minX : maxX), count: spectrum.x.length };
  }, [spectrum]);

  const open = async (file: File) => {
    try {
      assertFileSize(file);
      setSpectrum(parseJcamp(await file.text()));
      setProblem('');
    } catch (error) {
      setSpectrum(null);
      setProblem(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div style={{ borderTop: `1px solid ${borderColor}`, paddingTop: 8, marginTop: 8, color: textColor, fontSize: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label>
        {ja ? '測定スペクトル（JCAMP-DX）' : 'Measured spectrum (JCAMP-DX)'}
        <input type="file" accept=".jdx,.dx,.jcm,.jcamp" data-testid="jcamp-input" style={{ display: 'block', marginTop: 4, fontSize: 11 }}
          onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void open(file); }} />
      </label>
      {problem && <div role="alert" style={{ color: '#d94545' }}>{problem}</div>}
      {spectrum && plot && (
        <figure style={{ margin: 0 }} data-testid="jcamp-spectrum">
          <figcaption>{spectrum.title || spectrum.dataType} — {plot.count} {ja ? '点' : 'points'}</figcaption>
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" role="img" aria-label={spectrum.title || 'Spectrum'} style={{ border: `1px solid ${borderColor}` }}>
            <path d={plot.path} fill="none" stroke={accentColor} strokeWidth={1} />
          </svg>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: labelColor, fontSize: 9 }}>
            <span>{plot.left}</span><span>{spectrum.xUnits}{spectrum.yUnits ? ` / ${spectrum.yUnits}` : ''}</span><span>{plot.right}</span>
          </div>
        </figure>
      )}
    </div>
  );
}
