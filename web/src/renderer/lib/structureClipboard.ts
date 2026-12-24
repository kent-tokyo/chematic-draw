/**
 * Copying a structure puts its picture and its SMILES on the clipboard, so that
 * word processors receive a figure and text fields receive SMILES. The drawing
 * itself is remembered here: pasting that same SMILES back restores the exact
 * coordinates, labels and arrows instead of laying the structure out again.
 */
import { withAtomNotes } from './figureNotes';
import type { MoleculeDto } from '../store/types';
import { useUIStore } from '../store/uiStore';
import * as wasmBridge from '../wasm/wasmBridge';
import { runAnalysisInWorker } from './analysisWorkerClient';
import { moleculeForClipboard } from './clipboard';
import { svgToPngBytes } from './svgToPng';

const STORAGE_KEY = 'chematic-draw/last-copy-v1';
const IMAGE_DPI = 300;

let lastCopy: { text: string; molecule: MoleculeDto } | null = null;

function remember(text: string, molecule: MoleculeDto): void {
  if (!text) return;
  lastCopy = { text, molecule };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lastCopy));
  } catch {
    // Too large or storage disabled: this tab still remembers it.
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* nothing stored */ }
  }
}

/** The drawing that was copied as `text`, if this editor put it on the clipboard. */
export function recallCopy(text: string): MoleculeDto | null {
  let stored = lastCopy;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    // Another tab may have copied since this one did.
    if (raw) stored = JSON.parse(raw) as typeof lastCopy;
  } catch { /* fall back to this tab's copy */ }
  return stored && stored.text === text ? stored.molecule : null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/** `<img>` sized like the figure, so a 300 dpi PNG is not pasted three times too large. */
function imageHtml(svg: string, png: Uint8Array): string {
  const root = svg.slice(0, svg.indexOf('>') + 1);
  const size = ['width', 'height']
    .map((name) => {
      const value = new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`).exec(root)?.[1];
      return value ? ` ${name}="${Math.round(Number(value))}"` : '';
    })
    .join('');
  return `<img src="data:image/png;base64,${toBase64(png)}"${size} alt="chemical structure">`;
}

/**
 * Copy the selection, or the whole drawing when nothing is selected.
 * Resolves to whether a picture went to the clipboard along with the SMILES.
 */
export async function copyStructure(molecule: MoleculeDto): Promise<{ image: boolean }> {
  const copied = moleculeForClipboard(molecule);
  const smiles = (runAnalysisInWorker('canonical-smiles', copied) as Promise<string>).then((text) => {
    remember(text, copied);
    return text;
  });
  if (copied.atoms.length > 0 && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      const { figureStyle, pngTransparent } = useUIStore.getState();
      const image = (async () => {
        const svg = wasmBridge.toSvg(withAtomNotes(copied), figureStyle);
        return { svg, png: await svgToPngBytes(svg, IMAGE_DPI, pngTransparent) };
      })();
      // The item is built before anything is awaited, as Safari requires.
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': smiles.then((text) => new Blob([text], { type: 'text/plain' })),
        'text/html': image.then(({ svg, png }) => new Blob([imageHtml(svg, png)], { type: 'text/html' })),
        'image/png': image.then(({ png }) => new Blob([png], { type: 'image/png' })),
      })]);
      return { image: true };
    } catch {
      // Picture refused or not drawable: the SMILES below still works.
    }
  }
  await navigator.clipboard.writeText(await smiles);
  return { image: false };
}
