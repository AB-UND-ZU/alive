import { checkUnlocks, Unlock } from "../unlocks";
import { World } from "../../engine";
import { createJournal, savePages } from "../../engine/journal";
import { saveStore, summaryStore, runTransaction, readSlot, removeParts, head, writeSlot } from "./database";
import { createSaveWorker } from "./createWorker";
import type { SaveSegment } from "../../engine/saveGraph";
import {
  createSummary,
  isLoadable,
  getSummary,
  restoreSavedWorld,
  SaveSummary,
  setSaveSummaries,
  updateSaveSummary,
} from ".";

import { finishUpgrade, pendingUpgrades, upgradeSave } from "./upgrades";

export const loadSaveSummaries = async (
  mode: "readonly" | "readwrite" = "readwrite",
  onUpgrade?: (version: string) => void
) => {
  const earned = new Set<Unlock>();
  let upgrading = false;
  let upgradeError: unknown;
  const summaries = await runTransaction<SaveSummary[]>(mode, (transaction) => {
    const summariesStore = transaction.objectStore(summaryStore);
    const savesStore = transaction.objectStore(saveStore);
    const request = summariesStore.getAll();
    request.onsuccess = () => {
      // An earlier startup transaction may have finished while this one waited.
      const upgrades = mode === "readwrite" ? pendingUpgrades() : undefined;
      if (!upgrades) return;
      upgrading = true;
      const slots: SaveSummary[] = request.result;
      // Finish each release across all slots, reading one world at a time.
      const remaining = upgrades.flatMap((step) =>
        slots.map((_, index) => ({ step, index }))
      ).values();
      const next = () => {
        const entry = remaining.next();
        if (entry.done) return;
        const { step, index } = entry.value;
        if (index === 0) onUpgrade?.(step.version);
        const summary = slots[index];
        readSlot(transaction, summary.id, (save, slot) => {
          try {
            if (save?.snapshot) {
              if (isLoadable(save)) {
                const updated = upgradeSave(save, step, earned);
                removeParts(savesStore, slot);
                savesStore.put(updated);
                request.result[index] = getSummary(updated);
                summariesStore.put(request.result[index]);
              } else if (summary.version !== save.version) {
                request.result[index] = getSummary(save);
                summariesStore.put(request.result[index]);
              }
            }
            next();
          } catch (error) {
            upgradeError = error;
            transaction.abort();
          }
        });
      };
      next();
    };
    return request;
  }).catch((error) => {
    throw upgradeError ?? error;
  });
  if (upgrading) finishUpgrade(earned);
  setSaveSummaries(summaries || []);
};

type Request = {
  world: World;
  clean: boolean;
  promise: Promise<SaveSummary>;
  resolve: (summary: SaveSummary) => void;
  reject: (error: unknown) => void;
};

type Session = {
  expected?: string;
  commit: number;
  parts?: number;
  source?: World;
  journal?: ReturnType<typeof createJournal>;
  busy?: boolean;
  pending?: Request;
};
const sessions = new WeakMap<World, Session>();

// A portal installs a new world for the same slot, possibly while an earlier
// save is still in flight. The replacement must follow that write.
export function inheritSave(source: World, destination: World) {
  destination.metadata.saveId = source.metadata.saveId;
  const session = sessions.get(source);
  if (session) sessions.set(destination, session);
}

async function persist(session: Session, request: Request) {
  const { world } = request;
  checkUnlocks(world);
  const summary = createSummary(world);
  if (!world.metadata.saveId) {
    world.metadata.saveId = summary.id;
    void navigator.storage?.persist?.();
  }
  // On Island, about 24 increments can already take up as much space as
  // the base. Bound both the read cost and obsolete records in long sessions.
  const clean = request.clean || session.source !== world || !session.journal ||
    (session.parts ?? 0) >= 24;
  if (!session.journal || session.source !== world) {
    session.journal = createJournal(world);
    session.source = world;
  }
  const cut = session.journal.seal(clean);
  const segment: SaveSegment = {
    parent: clean ? null : session.commit,
    commit: session.commit + 1,
    headers: [cut.header], pages: [],
  };
  let worker: Worker | undefined;
  let finished = false;
  const release = () => {
    if (!finished) cut.finish();
    finished = true;
  };
  try {
    const previous = session.expected;
    worker = createSaveWorker();
    if (worker) {
      const channel = worker;
      session.expected = await new Promise<string>((resolve, reject) => {
        channel.onerror = event => reject(new Error(event.message));
        channel.onmessageerror = () => reject(new Error("Unreadable save message"));
        channel.onmessage = ({ data }) => {
          if (data.error) return reject(new Error(data.error));
          if (data.key) return resolve(data.key);
          try {
            if (!data.pull) release();
            channel.postMessage(data.pull ? cut.read(data.pull) : { end: true });
          } catch (error) { reject(error); }
        };
        channel.postMessage({ summary, expected: session.expected, segment });
      });
    } else {
      segment.pages = savePages([cut]);
      release();
      session.expected = await writeSlot(summary, session.expected, segment);
    }
    if (session.expected !== previous) {
      session.commit = segment.commit;
      session.parts = clean ? 1 : (session.parts ?? 0) + 1;
    }
    updateSaveSummary(summary);
    return summary;
  } finally {
    release();
    worker?.terminate();
  }
}

async function flush(session: Session) {
  const request = session.pending;
  if (session.busy || !request) return;
  session.pending = undefined;
  session.busy = true;
  try {
    request.resolve(await persist(session, request));
  } catch (error) {
    session.journal = undefined;
    request.reject(error);
  } finally {
    session.busy = false;
    void flush(session);
  }
}

export function storeGame(world: World, clean = false): Promise<SaveSummary> {
  let session = sessions.get(world);
  if (!session) {
    session = { commit: 0 };
    sessions.set(world, session);
  }
  if (session.pending) {
    session.pending.world = world;
    session.pending.clean ||= clean;
    return session.pending.promise;
  }
  let resolve!: Request["resolve"], reject!: Request["reject"];
  const promise = new Promise<SaveSummary>((ok, fail) => { resolve = ok; reject = fail; });
  session.pending = { world, clean, promise, resolve, reject };
  void flush(session);
  return promise;
}

export async function restoreGame(id: string) {
  let world: World | undefined;
  let failure: unknown;
  await runTransaction("readonly", transaction => {
    readSlot(transaction, id, (save, slot) => {
      if (!save) return;
      try {
        world = restoreSavedWorld(save);
        sessions.set(world, {
          commit: slot && "keys" in slot ? slot.commit : 0,
          expected: head(slot),
        });
      } catch (error) { failure = error; }
    });
  });
  if (failure) throw failure;
  if (!world) throw new Error(`Save ${id} not found!`);
  return world;
}

export const eraseGame = (id: string) =>
  runTransaction("readwrite", transaction => {
    const store = transaction.objectStore(saveStore);
    const request = store.get(id);
    request.onsuccess = () => {
      removeParts(store, request.result);
      transaction.objectStore(summaryStore).delete(id);
      store.delete(id);
    };
  });
