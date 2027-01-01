import type { SaveGame, SaveSummary } from ".";
import { restoreGraphs, SaveSegment } from "../../engine/saveGraph";

// summaries are stored separately to list saves without reading whole worlds
const databaseName = "alive";
export const summaryStore = "summaries";
export const saveStore = "saves";

let database: Promise<IDBDatabase> | undefined;

const openDatabase = () => {
  if (!database) {
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(summaryStore, { keyPath: "id" });
        request.result.createObjectStore(saveStore, { keyPath: "id" });
      };
      request.onsuccess = () => {
        const connection = request.result;
        connection.onclose = () => {
          if (database === pending) database = undefined;
        };
        connection.onversionchange = () => {
          if (database === pending) database = undefined;
          connection.close();
        };
        resolve(connection);
      };
      request.onerror = () => reject(request.error);
    });
    database = pending;
    pending.catch(() => {
      if (database === pending) database = undefined;
    });
  }

  return database;
};

export const runTransaction = async <T>(
  mode: IDBTransactionMode,
  run: (transaction: IDBTransaction) => IDBRequest<T> | void
) => {
  let transaction: IDBTransaction;
  for (let attempt = 0; ; attempt += 1) {
    const pending = openDatabase();
    const connection = await pending;
    try {
      transaction = connection.transaction([summaryStore, saveStore], mode);
      break;
    } catch (error) {
      // Safari can close a background tab's connection before delivering onclose.
      if (
        !(error instanceof DOMException) ||
        error.name !== "InvalidStateError"
      ) {
        throw error;
      }
      if (database === pending) database = undefined;
      connection.close();
      if (attempt > 0) throw error;
    }
  }
  const request = run(transaction);

  return new Promise<T | undefined>((resolve, reject) => {
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Invalid or incomplete save"));
  });
};

export type Slot = SaveGame | { id: string; summary: SaveSummary; commit: number; header: SaveSegment["headers"][number]; keys: string[] };
type Part = { id: string; segment: SaveSegment };

export function removeParts(store: IDBObjectStore, slot?: Slot) {
  if (slot && "keys" in slot) for (const key of slot.keys) store.delete(key);
}

export const head = (slot?: Slot) => slot && ("keys" in slot
  ? slot.keys[slot.keys.length - 1] : slot.name);

export function readSlot(
  transaction: IDBTransaction, id: string,
  callback: (save?: SaveGame, slot?: Slot) => void
) {
  const store = transaction.objectStore(saveStore);
  const request = store.get(id);
  request.onsuccess = () => {
    const slot: Slot | undefined = request.result;
    if (!slot || !("keys" in slot)) return callback(slot, slot);
    const segments: SaveSegment[] = [];
    if (!slot.keys?.length || slot.summary?.id !== id) return transaction.abort();
    for (const key of slot.keys) {
      const part = store.get(key);
      part.onsuccess = () => {
        const record: Part = part.result;
        if (!record?.segment) return transaction.abort();
        segments.push(record.segment);
        if (segments.length === slot.keys.length) {
          try {
            if (record.segment.commit !== slot.commit) return transaction.abort();
            const [snapshot] = restoreGraphs(segments);
            if (slot.summary.playtime !== snapshot.playtime) return transaction.abort();
            callback({ ...slot.summary, snapshot }, slot);
          } catch {
            transaction.abort();
          }
        }
      };
    }
  };
}

export async function writeSlot(summary: SaveSummary, expected: string | undefined, segment: SaveSegment) {
  const id = summary.id;
  let key = "part/" + id + "/" + Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
  let failure: unknown;
  await runTransaction("readwrite", transaction => {
    const store = transaction.objectStore(saveStore);
    const request = store.get(id);
    request.onsuccess = () => {
      try {
        const slot: Slot | undefined = request.result;
        if (head(slot) !== expected) throw new Error("Save was changed or erased");
        const clean = segment.parent === null;
        const keys = slot && "keys" in slot ? slot.keys : [];
        if (!clean && !keys.length) throw new Error("Missing save base");
        const header = segment.headers[0];
        if (slot && "keys" in slot) {
          if (segment.commit !== slot.commit + 1 || (!clean && segment.parent !== slot.commit))
            throw new Error("Invalid save parent");
          // Pause and background notifications can describe the same instant.
          if (!clean && !segment.pages.length &&
              JSON.stringify(header) === JSON.stringify(slot.header) &&
              JSON.stringify(summary) === JSON.stringify(slot.summary)) {
            key = slot.keys[slot.keys.length - 1];
            return;
          }
        }
        if (clean) removeParts(store, slot);
        store.put({ id: key, segment });
        store.put({ id, summary, commit: segment.commit, header, keys: clean ? [key] : [...keys, key] });
        transaction.objectStore(summaryStore).put(summary);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
  }).catch(error => { throw failure ?? error; });
  return key;
}
