import type { World } from "../engine";
import { INVENTORY } from "../engine/components/inventory";
import type { LevelName } from "../engine/components/level";
import { PLAYER } from "../engine/components/player";
import { getIdentifierAndComponents } from "../engine/utils";
import { existingFund } from "../engine/systems/popup";
import { getSaveSummaries } from "./saves";
import type { ClassKey } from "./balancing/classes";

const unlockable = ["knight", "mage", "???", "LEVEL_ISLAND", "LEVEL_GLACIER"] as const;
const unlocked = new Set<ClassKey | LevelName>();
export type Unlock = (typeof unlockable)[number];
const storageKey = (key: Unlock) =>
  key.startsWith("LEVEL_") ? "alive.level." + key.slice(6).toLowerCase() : "alive.class." + key;

export const loadUnlocks = () => {
  try {
    for (const key of unlockable) {
      if (localStorage.getItem(storageKey(key)) === "1") unlocked.add(key);
      else unlocked.delete(key);
    }
  } catch {}
};

export const hasUnlock = (key: ClassKey | LevelName) =>
  key === "rogue" || unlocked.has(key);

export const persistUnlock = (key: Unlock) => {
  unlocked.add(key);
  localStorage.setItem(storageKey(key), "1");
};

const unlock = (key: Unlock) => {
  try { persistUnlock(key); } catch {}
};

export const setUnlocks = (value: boolean) => {
  for (const key of unlockable) {
    if (value) unlock(key);
    else {
      unlocked.delete(key);
      try {
        localStorage.removeItem(storageKey(key));
      } catch {}
    }
  }
};

export const checkUnlocks = (world: World, grant: (key: Unlock) => void = unlock) => {
  if (world.metadata.readOnlySaves) return;
  const player = world.getEntity([PLAYER]);
  if (!player) return;
  const level = world.metadata.gameEntity.LEVEL.name;
  if (!hasUnlock("LEVEL_GLACIER") && (
    level === "LEVEL_GLACIER" ||
    (level === "LEVEL_ISLAND" &&
      getIdentifierAndComponents(world, "glacier_port", ["LOCKABLE"])?.LOCKABLE.locked === false) ||
    (level === "LEVEL_MENU" && getSaveSummaries().some(save => save.level === "LEVEL_GLACIER"))
  )) grant("LEVEL_GLACIER");
  const defeats = player[PLAYER].defeatedUnits;
  if (defeats?.tutorialBoss && !hasUnlock("LEVEL_ISLAND")) grant("LEVEL_ISLAND");
  if (defeats?.chestBoss && !hasUnlock("???")) grant("???");
  if (defeats?.fireNomad && !hasUnlock("knight")) grant("knight");
  if (!hasUnlock("mage") && player[INVENTORY] && existingFund(world, player, { stackable: "gem" }) > 0) {
    grant("mage");
  }
};
