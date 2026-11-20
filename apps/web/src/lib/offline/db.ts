/**
 * Minimal promise wrapper over IndexedDB. The POS stores its offline data here:
 * the mutation outbox now, and later cached menus, open orders and receipts.
 */
export const DB_NAME = 'restopilot';
export const DB_VERSION = 1;
export const STORES = { outbox: 'outbox' } as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(factory: IDBFactory = globalThis.indexedDB): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.outbox)) {
        const store = db.createObjectStore(STORES.outbox, { keyPath: 'id' });
        store.createIndex('by_seq', 'seq', { unique: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

/** Test hook: close the cached connection and delete the database. */
export async function resetDbForTests(factory: IDBFactory = globalThis.indexedDB): Promise<void> {
  if (dbPromise) (await dbPromise.catch(() => null))?.close();
  dbPromise = null;
  await new Promise<void>((resolve, reject) => {
    const req = factory.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function withStore<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | Promise<T>,
): Promise<T> {
  const db = await openDb();
  const tx = db.transaction(store, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  const result = fn(tx.objectStore(store));
  const value = result instanceof IDBRequest ? await promisify(result) : await result;
  await done;
  return value;
}
