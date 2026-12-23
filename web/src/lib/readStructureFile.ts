import { cdxToCdxml } from '../renderer/wasm/wasmBridge';
import { assertFileSize } from './fileSize';

const CDX_MAGIC = 'VjCD0100';

/** The text of a structure file. Binary ChemDraw CDX files are turned into CDXML. */
export async function readStructureFile(file: File): Promise<string> {
  assertFileSize(file);
  const head = new Uint8Array(await file.slice(0, CDX_MAGIC.length).arrayBuffer());
  if (String.fromCharCode(...head) !== CDX_MAGIC) return file.text();
  return cdxToCdxml(new Uint8Array(await file.arrayBuffer()));
}
