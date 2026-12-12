/** Narrow host contract for browser-only document controls. */
export interface DocumentHost {
  readonly kind: 'browser';
  download(fileName: string, content: string, contentType: string): void;
  downloadBase64(fileName: string, content: string, contentType: string): void;
  writeClipboard(text: string): Promise<void>;
  readRecovery(): Promise<string | null>;
  writeRecovery(text: string): Promise<void>;
  clearRecovery(): Promise<void>;
}

export const BROWSER_RECOVERY_KEY = 'chematic-draw/browser-recovery-v1';
const RECOVERY_DB_NAME = 'chematic-draw-browser';
const RECOVERY_STORE_NAME = 'documents';
const RECOVERY_RECORD_KEY = 'recovery';
const RECOVERY_CLEARED = '__chematic_recovery_cleared__';

function openRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(RECOVERY_DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(RECOVERY_STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

async function readIndexedRecovery(): Promise<string | null> {
  const db = await openRecoveryDb();
  try { return await new Promise((resolve, reject) => {
    const request = db.transaction(RECOVERY_STORE_NAME, 'readonly').objectStore(RECOVERY_STORE_NAME).get(RECOVERY_RECORD_KEY);
    request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : null);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
  }); } finally { db.close(); }
}

async function writeIndexedRecovery(text: string | null): Promise<void> {
  const db = await openRecoveryDb();
  try { await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(RECOVERY_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(RECOVERY_STORE_NAME);
    if (text === null) store.delete(RECOVERY_RECORD_KEY); else store.put(text, RECOVERY_RECORD_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write aborted'));
  }); } finally { db.close(); }
}

let recoveryWrites: Promise<void> = Promise.resolve();

function queueRecoveryWrite(text: string | null): Promise<void> {
  const operation = recoveryWrites.then(async () => {
    try {
      if (typeof indexedDB !== 'undefined') {
        await writeIndexedRecovery(text);
        try { window.localStorage.removeItem(BROWSER_RECOVERY_KEY); } catch {
          // A readable stale fallback takes precedence on the next load.
          let fallback: string | null;
          try { fallback = window.localStorage.getItem(BROWSER_RECOVERY_KEY); }
          catch { return; }
          if (fallback !== null) throw new Error('Stale recovery fallback could not be cleared');
        }
        return;
      }
    } catch { /* fall through to the small-storage fallback */ }
    try {
      if (text === null) window.localStorage.setItem(BROWSER_RECOVERY_KEY, RECOVERY_CLEARED);
      else window.localStorage.setItem(BROWSER_RECOVERY_KEY, text);
    } catch {
      throw new Error('Browser recovery storage is unavailable');
    }
  });
  // Keep later writes possible after a failure while reporting this failure
  // to its caller.
  recoveryWrites = operation.catch(() => {});
  return operation;
}

export const browserDocumentHost: DocumentHost = {
  kind: 'browser',
  download: (fileName, content, contentType) => {
    const url = URL.createObjectURL(new Blob([content], { type: contentType }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  },
  downloadBase64: (fileName, content, contentType) => {
    const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  },
  writeClipboard: async (text) => {
    if (!navigator.clipboard) throw new Error('Clipboard API not available');
    await navigator.clipboard.writeText(text);
  },
  readRecovery: async () => {
    await recoveryWrites;
    try {
      const fallback = window.localStorage.getItem(BROWSER_RECOVERY_KEY);
      if (fallback !== null) return fallback === RECOVERY_CLEARED ? null : fallback;
    } catch { /* fall through to IndexedDB */ }
    try {
      if (typeof indexedDB !== 'undefined') {
        const value = await readIndexedRecovery();
        if (value !== null) return value;
      }
    } catch { /* fall through to the small-storage fallback */ }
    return null;
  },
  writeRecovery: (text) => queueRecoveryWrite(text),
  clearRecovery: () => queueRecoveryWrite(null),
};
