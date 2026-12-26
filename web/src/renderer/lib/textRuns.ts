/** Formatting of a part of a page text. */
import type { DrawingText, DrawingTextRun } from '../../../../packages/chematic-contract/src/index';

export const FACE = { bold: 1, italic: 2, underline: 4, sub: 32, sup: 64 } as const;
const SCRIPT = 96;

const runsOf = (item: DrawingText): DrawingTextRun[] => item.runs ?? [{ text: item.text }];

/** The runs split so that `[start, end)` is made of whole ones; an empty range is the whole text. */
function split(item: DrawingText, start: number, end: number): Array<{ run: DrawingTextRun; inside: boolean }> {
  const [from, to] = start < end ? [start, end] : [0, item.text.length];
  let at = 0;
  return runsOf(item).flatMap((run) => {
    const begin = at;
    at += run.text.length;
    const cuts = [0, from - begin, to - begin, run.text.length].map((cut) => Math.max(0, Math.min(run.text.length, cut)));
    return [0, 1, 2]
      .filter((i) => cuts[i + 1] > cuts[i])
      .map((i) => ({ run: { ...run, text: run.text.slice(cuts[i], cuts[i + 1]) }, inside: i === 1 }));
  });
}

const clean = (run: DrawingTextRun): DrawingTextRun => ({
  text: run.text,
  ...(run.face && { face: run.face }),
  ...(run.size && { size: run.size }),
  ...(run.color && { color: run.color }),
});

/** Equal neighbours joined; no runs at all when nothing is formatted. */
function joined(runs: DrawingTextRun[]): DrawingTextRun[] | undefined {
  const out: DrawingTextRun[] = [];
  for (const run of runs.map(clean)) {
    const last = out[out.length - 1];
    if (last && last.face === run.face && last.size === run.size && last.color === run.color) last.text += run.text;
    else out.push(run);
  }
  return out.some((run) => run.face || run.size || run.color) ? out : undefined;
}

/** Sets a style on the range, or takes it off when all of the range has it. */
export function toggleStyle(item: DrawingText, start: number, end: number, style: keyof typeof FACE): DrawingTextRun[] | undefined {
  const bit = FACE[style];
  const script = (bit & SCRIPT) !== 0;
  const has = (face: number) => (script ? (face & SCRIPT) === bit : (face & bit) !== 0);
  const parts = split(item, start, end);
  const on = !parts.filter((part) => part.inside).every((part) => has(part.run.face ?? 0));
  return joined(parts.map(({ run, inside }) => {
    if (!inside) return run;
    // Sub, superscript and formula exclude each other.
    const face = (run.face ?? 0) & ~(script ? SCRIPT : bit);
    return { ...run, face: on ? face | bit : face };
  }));
}

export function setRunValue<K extends 'size' | 'color'>(item: DrawingText, start: number, end: number, key: K, value: DrawingTextRun[K]): DrawingTextRun[] | undefined {
  return joined(split(item, start, end).map(({ run, inside }) => (inside ? { ...run, [key]: value } : run)));
}
