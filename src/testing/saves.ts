import { createJournal, savePages } from "../engine/journal";
import { restoreGraphs, SaveSegment } from "../engine/saveGraph";
import { saveUpgrades, upgradeSave } from "../game/saves/upgrades";
import { createSave, restoreSavedWorld, SaveGame } from "../game/saves";
import type { Sprite } from "../engine/components/sprite";
import { runGeneration } from "../game/levels/generation";
import { deserialize, serialize } from "v8";
import { World } from "../engine";
import { createSystems, preloadLevel } from "../engine/ecs";
import { createSnapshot, restoreSnapshot } from "../engine/snapshot";

export const restoreUpgradedSave = (save: SaveGame) => {
  const updated = saveUpgrades.reduce(
    (current, step) => upgradeSave(current, step, new Set()),
    save
  );
  const world = restoreSnapshot(updated.snapshot);
  world.metadata.saveId = updated.id;
  return world;
};

/**
 * Save a world and load it again like a saved game. The snapshot passes the
 * structured clone algorithm IndexedDB uses, then systems start fresh.
 * Kept apart from the harness, which the Wiki bundles for browsers.
 */
export const saveAndLoad = (world: World, version?: string, probe?: ReturnType<typeof saveProbe>) => {
  const save = deserialize(serialize(createSave(world, undefined, probe?.())));
  const loaded = version ? restoreUpgradedSave({ ...save, version }) : restoreSavedWorld(save);
  loaded.metadata.initial = false;
  createSystems(loaded);
  preloadLevel(loaded);
  return loaded;
};

// Follow the same snapshot handoff as a session when the portal finishes closing.
export const receiveGeneratedWorld = (world: World, report?: (line: Sprite[]) => void) => {
  let arrival: World | undefined;
  world.metadata.generateLevel = (destination) => {
    runGeneration(
      { ...destination, source: createSnapshot(world) },
      (message) => {
        if ("line" in message) report?.(message.line);
        if ("snapshot" in message) {
          arrival = restoreSnapshot(message.snapshot);
          createSystems(arrival);
          preloadLevel(arrival);
        }
      }
    );
  };
  return () => {
    if (!arrival) throw new Error("Portal did not finish");
    return arrival;
  };
};

/** Compare the actual base plus changes to the independent full capture. */
export function saveProbe(world: World) {
  const journal = createJournal(world);
  const chain: SaveSegment[] = [];
  function capture() {
    const cut = journal.seal(!chain.length);
    try {
      chain.push(deserialize(serialize({
        parent: chain.length || null, commit: chain.length + 1,
        headers: [cut.header], pages: savePages([cut]),
      })));
    } finally { cut.finish(); }
  }
  capture();
  return () => {
    capture();
    const [snapshot] = restoreGraphs(chain);
    const reference = createSnapshot(world);
    if (world.metadata.warpPlayer) for (const [, row] of reference.entities) {
      if (row.PLAYER) delete (row.PLAYER as { admin?: boolean }).admin;
      if (row.LEVEL) delete (row.LEVEL as { serverPlayers?: unknown }).serverPlayers;
    }
    expect(snapshot).toEqual(reference);
    return snapshot;
  };
}
