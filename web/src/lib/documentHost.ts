import { downloadFile } from '../renderer/lib/download';
/** Narrow host contract for browser-only document controls. */
export interface DocumentHost {
  readonly kind: 'browser';
  download(fileName: string, content: string | Uint8Array<ArrayBuffer> | Blob, contentType: string): void;
  downloadBase64(fileName: string, content: string, contentType: string): void;
  writeClipboard(text: string): Promise<void>;
  /** The newest copy left by a page that is no longer open. */
  readRecovery(): Promise<RecoveryCopy | null>;
  /** Write or clear this page's own copy; other pages' copies are untouched. */
  writeRecovery(text: string): Promise<void>;
  clearRecovery(): Promise<void>;
  /** Delete a copy the user restored or discarded. */
  discardRecovery(slot: string): Promise<void>;
}

export interface RecoveryCopy { slot: string; text: string }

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

// Each page keeps its copy in a slot of its own, so that saving or starting a
// document in one tab cannot remove another tab's unsaved work. The model in
// formal/tla/Recovery.tla checks this; change both together.

/** The single slot that versions up to 2.31 shared between all tabs. */
const LEGACY_SLOT = RECOVERY_RECORD_KEY;
const SLOT_LOCK_PREFIX = 'chematic-draw/recovery/';
const ownSlot = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
let ownSlotHeld: Promise<void> | undefined;

/**
 * Holds a lock named after this page's slot until the page goes away, which
 * tells other pages that the copy in it still has an owner. Without the Web
 * Locks API every other slot counts as left behind.
 */
function holdOwnSlot(): Promise<void> {
  ownSlotHeld ??= new Promise<void>((resolve) => {
    if (!navigator.locks) { resolve(); return; }
    void navigator.locks.request(SLOT_LOCK_PREFIX + ownSlot, () => {
      resolve();
      return new Promise<never>(() => {});
    }).catch(() => resolve());
  });
  return ownSlotHeld;
}

async function liveSlots(): Promise<Set<string>> {
  const slots = new Set([ownSlot]);
  if (!navigator.locks) return slots;
  const { held = [], pending = [] } = await navigator.locks.query();
  for (const { name } of [...held, ...pending]) {
    if (name?.startsWith(SLOT_LOCK_PREFIX)) slots.add(name.slice(SLOT_LOCK_PREFIX.length));
  }
  return slots;
}

const fallbackKey = (slot: string) => (slot === LEGACY_SLOT ? BROWSER_RECOVERY_KEY : `${BROWSER_RECOVERY_KEY}:${slot}`);

interface StoredCopy { savedAt: number; text: string }

/** Legacy records are bare strings; newer ones carry the time they were saved. */
function storedCopy(slot: string, value: unknown): StoredCopy | null {
  if (slot === LEGACY_SLOT) return typeof value === 'string' ? { savedAt: 0, text: value } : null;
  try {
    const record = typeof value === 'string' ? JSON.parse(value) : value;
    if (record && typeof record.text === 'string' && typeof record.savedAt === 'number') return record;
  } catch { /* not a record this version wrote */ }
  return null;
}

async function readIndexedCopies(): Promise<Map<string, StoredCopy>> {
  const db = await openRecoveryDb();
  try { return await new Promise((resolve, reject) => {
    const transaction = db.transaction(RECOVERY_STORE_NAME, 'readonly');
    const store = transaction.objectStore(RECOVERY_STORE_NAME);
    const keys = store.getAllKeys();
    const values = store.getAll();
    transaction.oncomplete = () => {
      const copies = new Map<string, StoredCopy>();
      keys.result.forEach((key, index) => {
        const copy = storedCopy(String(key), values.result[index]);
        if (copy) copies.set(String(key), copy);
      });
      resolve(copies);
    };
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB read failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB read aborted'));
  }); } finally { db.close(); }
}

async function writeIndexedRecovery(slot: string, text: string | null): Promise<void> {
  const db = await openRecoveryDb();
  try { await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(RECOVERY_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(RECOVERY_STORE_NAME);
    if (text === null) store.delete(slot); else store.put({ savedAt: Date.now(), text }, slot);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write aborted'));
  }); } finally { db.close(); }
}

let recoveryWrites: Promise<void> = Promise.resolve();

function queueRecoveryWrite(slot: string, text: string | null): Promise<void> {
  const operation = recoveryWrites.then(async () => {
    await holdOwnSlot();
    const key = fallbackKey(slot);
    try {
      if (typeof indexedDB !== 'undefined') {
        await writeIndexedRecovery(slot, text);
        try { window.localStorage.removeItem(key); } catch {
          // A readable stale fallback takes precedence on the next load.
          let fallback: string | null;
          try { fallback = window.localStorage.getItem(key); }
          catch { return; }
          if (fallback !== null) throw new Error('Stale recovery fallback could not be cleared');
        }
        return;
      }
    } catch { /* fall through to the small-storage fallback */ }
    try {
      if (text === null) window.localStorage.setItem(key, RECOVERY_CLEARED);
      else window.localStorage.setItem(key, slot === LEGACY_SLOT ? text : JSON.stringify({ savedAt: Date.now(), text }));
    } catch {
      throw new Error('Browser recovery storage is unavailable');
    }
  });
  // Keep later writes possible after a failure while reporting this failure
  // to its caller.
  recoveryWrites = operation.catch(() => {});
  return operation;
}

async function newestLeftCopy(): Promise<RecoveryCopy | null> {
  let copies = new Map<string, StoredCopy>();
  try {
    if (typeof indexedDB !== 'undefined') copies = await readIndexedCopies();
  } catch { /* fall through to the small-storage fallback */ }
  try {
    // A fallback is written only when IndexedDB failed, so it is the newer one.
    const storage = window.localStorage;
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (key !== BROWSER_RECOVERY_KEY && !key?.startsWith(`${BROWSER_RECOVERY_KEY}:`)) continue;
      const slot = key === BROWSER_RECOVERY_KEY ? LEGACY_SLOT : key.slice(BROWSER_RECOVERY_KEY.length + 1);
      const value = storage.getItem(key);
      const copy = storedCopy(slot, value);
      if (value === RECOVERY_CLEARED || !copy) copies.delete(slot);
      // The shared fallback of an older version comes first, as it did there.
      else copies.set(slot, slot === LEGACY_SLOT ? { ...copy, savedAt: Infinity } : copy);
    }
  } catch { /* keep what IndexedDB returned */ }
  const live = await liveSlots();
  const left = [...copies].filter(([slot]) => !live.has(slot)).sort(([, a], [, b]) => b.savedAt - a.savedAt)[0];
  return left ? { slot: left[0], text: left[1].text } : null;
}

export const browserDocumentHost: DocumentHost = {
  kind: 'browser',
  download: (fileName, content, contentType) => downloadFile(fileName, content, contentType),
  downloadBase64: (fileName, content, contentType) => {
    const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
    downloadFile(fileName, bytes, contentType);
  },
  writeClipboard: async (text) => {
    if (!navigator.clipboard) throw new Error('Clipboard API not available');
    await navigator.clipboard.writeText(text);
  },
  readRecovery: async () => {
    await holdOwnSlot();
    await recoveryWrites;
    return newestLeftCopy();
  },
  writeRecovery: (text) => queueRecoveryWrite(ownSlot, text),
  clearRecovery: () => queueRecoveryWrite(ownSlot, null),
  discardRecovery: (slot) => queueRecoveryWrite(slot, null),
};
