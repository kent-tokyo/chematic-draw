/**
 * Figure PDF with the fonts embedded. The converter and the fonts are large,
 * so they are fetched from this site only when a PDF is made. Arimo (the
 * metrics of Arial) is used when it has every character, otherwise M PLUS 1p,
 * which also covers Japanese. Text neither can draw falls back to the exporter
 * that leaves fonts to the PDF viewer.
 */
import arimoUrl from '@expo-google-fonts/arimo/400Regular/Arimo_400Regular.ttf?url';
import mplusUrl from '@expo-google-fonts/m-plus-1p/400Regular/MPLUS1p_400Regular.ttf?url';
// The glue code is small; the .wasm and the fonts are only fetched on use.
import initConverter, * as converter from '../../wasm/pdf/pdf_wasm';
import { svgToPdf } from './svgToPdf';

export interface FigurePdf { base64: string; embedded: boolean; }

const FONTS = [arimoUrl, mplusUrl];

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

async function embeddedPdf(svg: string): Promise<Uint8Array> {
  await initConverter();
  let failure: unknown;
  for (const font of FONTS) {
    const response = await fetch(font);
    if (!response.ok) throw new Error(`Font download failed: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    try {
      return converter.svg_to_pdf_embedded(svg, bytes);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

export async function figurePdf(svg: string): Promise<FigurePdf> {
  try {
    return { base64: toBase64(await embeddedPdf(svg)), embedded: true };
  } catch (error) {
    console.warn('PDF fonts were not embedded:', error);
    return { base64: toBase64(svgToPdf(svg)), embedded: false };
  }
}
