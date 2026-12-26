/**
 * Copying a structure puts its picture and its SMILES on the clipboard, so that
 * word processors receive a figure and text fields receive SMILES. The drawing
 * itself is remembered here: pasting that same SMILES back restores the exact
 * coordinates, labels and arrows instead of laying the structure out again.
 */
import { embedInPng, figurePayload } from './figureData';
import { withAtomNotes } from './figureNotes';
import type { MoleculeDto } from '../store/types';
import { useUIStore } from '../store/uiStore';
import * as wasmBridge from '../wasm/wasmBridge';
import { runAnalysisInWorker } from './analysisWorkerClient';
import { moleculeForClipboard } from './clipboard';
import { validateMoleculeDocument } from './documentCommands';
import { svgToPngBytes } from './svgToPng';

const STORAGE_KEY = 'chematic-draw/last-copy-v1';
const IMAGE_DPI = 300;
/** Other sites on the same origin can read local storage, so a copy is not kept for long. */
const KEEP_MS = 24 * 60 * 60 * 1000;

interface Copy { text: string; molecule: MoleculeDto; at: number; }

let lastCopy: Copy | null = null;

/** The stored copy, unless it is old, damaged or not a valid document; those are removed. */
function storedCopy(): Copy | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      const copy = JSON.parse(raw) as Copy;
      if (Date.now() - copy.at < KEEP_MS && validateMoleculeDocument(copy.molecule).length === 0) return copy;
    } catch { /* not JSON */ }
    window.localStorage.removeItem(STORAGE_KEY);
  } catch { /* storage disabled */ }
  return null;
}

// Clear an old copy when the editor is opened, not only at the next paste.
storedCopy();

function remember(text: string, molecule: MoleculeDto): void {
  if (!text) return;
  lastCopy = { text, molecule, at: Date.now() };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lastCopy));
  } catch {
    // Too large or storage disabled: this tab still remembers it.
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* nothing stored */ }
  }
}

/** The drawing that was copied as `text`, if this editor put it on the clipboard. */
export function recallCopy(text: string): MoleculeDto | null {
  // Another tab may have copied since this one did.
  const stored = storedCopy() ?? (lastCopy && Date.now() - lastCopy.at < KEEP_MS ? lastCopy : null);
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
  // Page objects alone have no SMILES; their words stand in for it.
  const smiles = (copied.atoms.length > 0
    ? runAnalysisInWorker('canonical-smiles', copied) as Promise<string>
    : Promise.resolve(copied.drawing?.texts.map((item) => item.text).join('\n') || 'chematic-draw objects')
  ).then((text) => {
    remember(text, copied);
    return text;
  });
  if (copied.atoms.length > 0 && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      const { figureStyle, pngTransparent, embedDrawing } = useUIStore.getState();
      const image = (async () => {
        const svg = wasmBridge.toSvg(withAtomNotes(copied), figureStyle);
        const png = await svgToPngBytes(svg, IMAGE_DPI, pngTransparent);
        return { svg, png: embedDrawing ? embedInPng(png, figurePayload(copied)) : png };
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
