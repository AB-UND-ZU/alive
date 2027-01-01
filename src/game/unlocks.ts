import { writing } from "../engine/changes";
import type { TypedEntity } from "../engine/entities";
import type { World } from "../engine";
import { INVENTORY } from "../engine/components/inventory";
import type { LevelName } from "../engine/components/level";
import { PLAYER } from "../engine/components/player";
import { getIdentifierAndComponents } from "../engine/utils";
import { existingFund } from "../engine/systems/popup";
import { getSaveSummaries } from "./saves";
import type { ClassKey } from "./balancing/classes";

const classes = ["knight", "mage", "???"] as const;
const levels = ["LEVEL_ISLAND", "LEVEL_GLACIER"] as const;
const unlockable = [...classes, ...levels] as const;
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

export function hasUnlock(key: ClassKey | LevelName, player?: TypedEntity) {
  const account = player?.[PLAYER];
  if (key === "rogue") return true;
  if (!account?.accountId) return unlocked.has(key);
  return (
    account.unlockedClasses?.some((name) => name === key) ||
    account.unlockedLevels?.some((name) => name === key) ||
    false
  );
}

export const persistUnlock = (key: Unlock) => {
  unlocked.add(key);
  localStorage.setItem(storageKey(key), "1");
};

const unlock = (key: Unlock) => {
  try { persistUnlock(key); } catch {}
};

export const setUnlocks = (value: boolean, player?: TypedEntity) => {
  const account = player?.[PLAYER];
  if (account?.accountId) {
    writing(account).unlockedClasses = value ? [...classes] : [];
    writing(account).unlockedLevels = value ? [...levels] : [];
    return;
  }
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

export const checkUnlocks = (
  world: World,
  grant: (key: Unlock) => void = unlock,
  player: TypedEntity | undefined = world.getEntity([PLAYER])
) => {
  const account = player?.[PLAYER];
  if (!player || !account || world.metadata.readOnlySaves || world.metadata.network) return;
  const earn = (key: Unlock) => {
    if (hasUnlock(key, player)) return;
    if (!account.accountId) grant(key);
    else if (key === "LEVEL_GLACIER" || key === "LEVEL_ISLAND")
      writing((writing(account).unlockedLevels ??= [])).push(key);
    else writing((writing(account).unlockedClasses ??= [])).push(key);
  };
  const level = world.metadata.gameEntity.LEVEL.name;
  if (
    level === "LEVEL_GLACIER" ||
    (level === "LEVEL_ISLAND" &&
      getIdentifierAndComponents(world, "glacier_port", ["LOCKABLE"])?.LOCKABLE.locked === false) ||
    (level === "LEVEL_MENU" && !account.accountId && getSaveSummaries().some(save => save.level === "LEVEL_GLACIER"))
  ) earn("LEVEL_GLACIER");
  const defeats = account.defeatedUnits;
  const bosses = world.metadata.gameEntity.LEVEL.defeatedBosses;
  if (defeats?.tutorialBoss || bosses?.tutorialBoss) earn("LEVEL_ISLAND");
  if (defeats?.chestBoss || bosses?.chestBoss) earn("???");
  if (defeats?.fireNomad || bosses?.fireNomad) earn("knight");
  if (!hasUnlock("mage", player) && player[INVENTORY] && existingFund(world, player, { stackable: "gem" }) > 0) {
    earn("mage");
  }
};
