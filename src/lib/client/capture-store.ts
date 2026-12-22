import type { ProcessedImage } from "./image";

/** A capture that has not reached the server yet, kept so closing the tab cannot lose it. */
export interface SavedCapture {
  key: string;
  image: ProcessedImage;
}

export interface CaptureStore {
  load(): Promise<SavedCapture[]>;
  save(capture: SavedCapture): Promise<void>;
  remove(key: string): Promise<void>;
}

const DB_NAME = "insight-memory";
const STORE = "captures";

/** Bytes rather than Blobs: Safari can lose the file behind a stored Blob. */
interface Row {
  key: string;
  owner: string;
  main: ArrayBuffer;
  thumb: ArrayBuffer;
  width: number;
  height: number;
  capturedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("blocked"));
  });
}

type Work<T> = (store: IDBObjectStore) => IDBRequest<T> | void;

/**
 * Captures of one guest in IndexedDB. Strictly a safety net: where storage is blocked or full
 * every call resolves quietly and uploads work from memory alone, as they would without it.
 */
export function captureStore(owner: string): CaptureStore {
  let db: Promise<IDBDatabase> | null = null;
  // One operation at a time, so a capture's removal can never overtake its own save.
  let last: Promise<unknown> = Promise.resolve();

  function run<T>(mode: IDBTransactionMode, fallback: T, prepare: () => Work<T> | Promise<Work<T>>): Promise<T> {
    const result = last.then(async () => {
      try {
        const work = await prepare();
        const conn = await (db ??= openDb());
        return await new Promise<T>((resolve, reject) => {
          const tx = conn.transaction(STORE, mode);
          const req = work(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(req ? req.result : fallback);
          tx.onabort = tx.onerror = () => reject(tx.error);
        });
      } catch {
        db = null; // reopen next time: iOS closes connections of backgrounded pages
        return fallback;
      }
    });
    last = result;
    return result;
  }

  return {
    async load() {
      const rows = await run<Row[]>("readonly", [], () => (s) => s.getAll());
      const jpeg = (bytes: ArrayBuffer) => new Blob([bytes], { type: "image/jpeg" });
      return rows
        .filter((r) => r.owner === owner)
        .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
        .map((r) => ({
          key: r.key,
          image: { blob: jpeg(r.main), thumb: jpeg(r.thumb), width: r.width, height: r.height, capturedAt: r.capturedAt },
        }));
    },
    save: ({ key, image }) =>
      run<void>("readwrite", undefined, async () => {
        const [main, thumb] = await Promise.all([image.blob.arrayBuffer(), image.thumb.arrayBuffer()]);
        const row: Row = { key, owner, main, thumb, width: image.width, height: image.height, capturedAt: image.capturedAt };
        return (s) => void s.put(row);
      }),
    remove: (key) => run<void>("readwrite", undefined, () => (s) => void s.delete(key)),
  };
}
