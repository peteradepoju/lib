// A small key-value store in IndexedDB. The device copy of the catalogue lives in `kv`, and book
// files (PDFs, EPUBs, Office documents, scans) live in `blobs`, so lib opens instantly, reading
// works on a plane, and a book you have already opened never downloads twice.

const DB = "lib", STORE = "kv", BLOBS = "blobs";
let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS);
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(db => new Promise<T>((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req ? (req.result as T) : (undefined as T));
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}

export const idb = {
  get: <T>(key: string) => tx<T | undefined>(STORE, "readonly", s => s.get(key) as IDBRequest<T | undefined>),
  set: (key: string, value: unknown) => tx<void>(STORE, "readwrite", s => { s.put(value, key); }),
  del: (key: string) => tx<void>(STORE, "readwrite", s => { s.delete(key); }),
  keys: () => tx<IDBValidKey[]>(STORE, "readonly", s => s.getAllKeys()),
  clear: () => Promise.all([tx<void>(STORE, "readwrite", s => { s.clear(); }), tx<void>(BLOBS, "readwrite", s => { s.clear(); })]),
  getBlob: (key: string) => tx<Blob | undefined>(BLOBS, "readonly", s => s.get(key) as IDBRequest<Blob | undefined>),
  setBlob: (key: string, b: Blob) => tx<void>(BLOBS, "readwrite", s => { s.put(b, key); }),
  delBlob: (key: string) => tx<void>(BLOBS, "readwrite", s => { s.delete(key); }),
  blobKeys: () => tx<IDBValidKey[]>(BLOBS, "readonly", s => s.getAllKeys()),
  /** How much of the browser's quota the library is using, for Reserve Storage. */
  usage: async () => {
    try { const e = await navigator.storage?.estimate?.(); return { used: e?.usage ?? 0, quota: e?.quota ?? 0 }; }
    catch { return { used: 0, quota: 0 }; }
  },
};
