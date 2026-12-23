// The web build of the PDF converter is ESM; its behaviour is tested through
// the Node build in figurePdf.test.ts.
export default async function init(): Promise<void> {
  throw new Error('PDF converter is not available in unit tests');
}
export function svg_to_pdf_embedded(): Uint8Array {
  return new Uint8Array();
}
