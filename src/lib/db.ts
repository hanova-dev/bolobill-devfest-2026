import type { StoredState } from "../types";
import { DEFAULT_STATE, sanitizeStoredState } from "./storage";

const DB_NAME = "bolobill_db_v1";
const DB_VERSION = 1;
const STORE_NAME = "kv";
const STATE_KEY = "app_state";
const LEGACY_STORAGE_KEY = "bolobill_state_v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

/**
 * Loads app state from IndexedDB.
 * Automatically migrates any real data from legacy localStorage while stripping
 * ALL leftover demo/sample records cleanly.
 */
export async function readPersistedState(): Promise<StoredState> {
  try {
    const fromIdb = await idbGet<unknown>(STATE_KEY);
    if (fromIdb && typeof fromIdb === "object") {
      // Also clean any leftover legacy demo localStorage if still present
      cleanupLegacyLocalStorage();
      return sanitizeStoredState(fromIdb);
    }
  } catch {
    // Fall back to localStorage read if IDB is blocked in restricted context
  }

  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      const migrated = sanitizeStoredState(parsed);
      try {
        await idbSet(STATE_KEY, migrated);
        cleanupLegacyLocalStorage();
      } catch {
        // Keep migrated copy in memory even if IDB write failed
      }
      return migrated;
    }
  } catch {
    // Ignore corrupt localStorage
  }

  return DEFAULT_STATE;
}

function cleanupLegacyLocalStorage() {
  try {
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function writePersistedState(state: StoredState): Promise<void> {
  try {
    await idbSet(STATE_KEY, state);
  } catch {
    // Quiet fallback if IDB quota/privacy mode blocks writes
  }
}

export async function clearPersistedState(): Promise<void> {
  cleanupLegacyLocalStorage();
  try {
    await idbDelete(STATE_KEY);
  } catch {
    // Ignore
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore
  }
  return false;
}
