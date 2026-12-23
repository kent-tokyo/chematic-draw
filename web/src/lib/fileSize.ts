/** Largest file the editor reads; beyond this the tab stops responding. */
export const MAX_STRUCTURE_FILE_BYTES = 50_000_000;

export function assertFileSize(file: Blob, limit = MAX_STRUCTURE_FILE_BYTES): void {
  if (file.size > limit) {
    throw new Error(`The file is too large (limit ${limit / 1_000_000} MB).`);
  }
}
