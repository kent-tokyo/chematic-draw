/** NMR shift estimates of a drawing, and the line a chemist compares a spectrum with. */

/** Typical J range in Hz of one coupling. */
export interface NmrCoupling { kind: string; hydrogens: number; j_min: number; j_max: number; }
export interface NmrSignal { atoms: number[]; nuclei: number; shift: number; uncertainty: number; multiplicity?: string; couplings?: NmrCoupling[]; }
export interface NmrSpectrumEstimate { signals: NmrSignal[]; unsupported: { atom: number; reason: string }[]; }
export interface NmrEstimate { carbon: NmrSpectrumEstimate; proton: NmrSpectrumEstimate; }

/** "t, J 6-8 Hz": the pattern and the ranges of the couplings behind it. */
export function splittingText(signal: NmrSignal): string {
  if (!signal.multiplicity) return '';
  // Meta couplings are mostly not resolved and do not shape the pattern.
  const shaping = signal.multiplicity === 'm' || signal.multiplicity === 's' ? [] : (signal.couplings ?? []).filter((c) => c.kind !== 'meta');
  const ranges = [...new Set(shaping.map((c) => `${c.j_min}-${c.j_max}`))];
  return ranges.length ? `${signal.multiplicity}, J ${ranges.join(', ')} Hz` : signal.multiplicity;
}

export function shiftLine(nucleus: '1H' | '13C', signals: NmrSignal[]): string {
  const digits = nucleus === '1H' ? 2 : 1;
  const values = signals.map((signal) => {
    const count = nucleus === '1H' ? `${signal.multiplicity ? `${signal.multiplicity}, ` : ''}${signal.nuclei}H` : signal.nuclei > 1 ? `${signal.nuclei}C` : '';
    return `${signal.shift.toFixed(digits)}${count ? ` (${count})` : ''}`;
  });
  return `${nucleus} NMR (estimated) δ ${values.join(', ')}`;
}

export function skippedReason(reason: string, japanese: boolean): string {
  const text: Record<string, [string, string]> = {
    heteroatom_hydrogen: ['H on N, O or S depends on solvent', 'N・O・S 上の H は溶媒で変わります'],
    unsupported_element: ['element outside the training data', '学習データにない元素が近くにあります'],
    radical: ['radical or carbene', 'ラジカルまたはカルベン'],
    unseen_environment: ['surroundings not seen in training', '学習データにない環境です'],
  };
  return text[reason]?.[japanese ? 1 : 0] ?? reason;
}
