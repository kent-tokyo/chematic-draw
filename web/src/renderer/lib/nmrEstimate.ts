/** NMR shift estimates of a drawing, and the line a chemist compares a spectrum with. */

export interface NmrSignal { atoms: number[]; nuclei: number; shift: number; uncertainty: number; }
export interface NmrSpectrumEstimate { signals: NmrSignal[]; unsupported: { atom: number; reason: string }[]; }
export interface NmrEstimate { carbon: NmrSpectrumEstimate; proton: NmrSpectrumEstimate; }

export function shiftLine(nucleus: '1H' | '13C', signals: NmrSignal[]): string {
  const digits = nucleus === '1H' ? 2 : 1;
  const values = signals.map((signal) => {
    const count = nucleus === '1H' ? `${signal.nuclei}H` : signal.nuclei > 1 ? `${signal.nuclei}C` : '';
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
