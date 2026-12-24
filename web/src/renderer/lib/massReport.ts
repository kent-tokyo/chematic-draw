/** Turns the mass analysis of a drawing into the lines a paper reports. */

export interface MassAnalysis {
  formula: string;
  charge: number;
  molecular_weight: number;
  exact_mass: number;
  elements: { symbol: string; count: number; percent: number }[];
  isotopes: { mass: number; intensity: number }[];
}

const ELECTRON = 0.000549;
const PROTON = 1.007276;
const SODIUM_ION = 22.989221;

/** Hill order: C, H, then the rest alphabetically (all alphabetical without carbon). */
export function formatFormula(counts: Map<string, number>): string {
  const symbols = [...counts.keys()].filter((symbol) => counts.get(symbol)! > 0).sort();
  if (counts.get('C')) {
    symbols.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  }
  return symbols.map((symbol) => `${symbol}${counts.get(symbol)! > 1 ? counts.get(symbol) : ''}`).join('');
}

function rank(symbol: string): number {
  return symbol === 'C' ? 0 : symbol === 'H' ? 1 : 2;
}

export interface Ion {
  label: string;
  formula: string;
  mz: number;
}

/** Common ions of a neutral compound; a charged drawing is reported as drawn. */
export function ions(analysis: MassAnalysis): Ion[] {
  const counts = new Map(analysis.elements.map((element) => [element.symbol, element.count]));
  const { charge, exact_mass: mass, formula } = analysis;
  if (charge !== 0) {
    const sign = `${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '-'}`;
    return [{ label: `[M]${sign}`, formula, mz: (mass - charge * ELECTRON) / Math.abs(charge) }];
  }
  const withAtom = (symbol: string, change: number) => formatFormula(new Map(counts).set(symbol, (counts.get(symbol) ?? 0) + change));
  return [
    { label: '[M+H]+', formula: withAtom('H', 1), mz: mass + PROTON },
    { label: '[M+Na]+', formula: withAtom('Na', 1), mz: mass + SODIUM_ION },
    ...(counts.get('H') ? [{ label: '[M-H]-', formula: withAtom('H', -1), mz: mass - PROTON }] : []),
  ];
}

export function hrmsLine(ion: Ion): string {
  return `HRMS (ESI) m/z: ${ion.label} calcd for ${ion.formula} ${ion.mz.toFixed(4)}`;
}

/** Combustion analysis line. Oxygen is left out, as journals usually do. */
export function elementalLine(analysis: MassAnalysis): string {
  const shares = analysis.elements
    .filter((element) => element.symbol !== 'O')
    .sort((a, b) => rank(a.symbol) - rank(b.symbol) || a.symbol.localeCompare(b.symbol))
    .map((element) => `${element.symbol}, ${element.percent.toFixed(2)}`);
  return `Anal. Calcd for ${analysis.formula}: ${shares.join('; ')}.`;
}
