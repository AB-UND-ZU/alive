import { writing } from "../changes";
import type { TypedEntity } from "../entities";
import { getClosestPlayer } from "../players";
import { POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { SWIMMABLE } from "../components/swimmable";
import { World } from "../ecs";
import { getEntityGeneration, rerenderEntity } from "./renderer";
import { REFERENCE } from "../components/reference";
import { attributes, MAX_STAT_VALUE, Stats, STATS } from "../components/stats";
import { createSequence, getSequence } from "./sequence";
import {
  ProgressSequence,
  SEQUENCABLE,
  XpSequence,
} from "../components/sequencable";
import { none } from "../../game/assets/sprites";
import { INVENTORY } from "../components/inventory";
import { LOOTABLE } from "../components/lootable";
import { ITEM } from "../components/item";
import { entities } from "..";
import { BELONGABLE } from "../components/belongable";
import { CASTABLE, getEmptyCastable } from "../components/castable";
import { ORIENTABLE } from "../components/orientable";
import { SPRITE } from "../components/sprite";
import { clamp, copy, getDistance } from "../../game/math/std";
import { disposeEntity } from "./map";
import { FOG, fogVisibility } from "../components/fog";
import { PLAYER } from "../components/player";
import { isDead } from "./damage";
import { isGhost } from "./fate";
import { LEVEL } from "../components/level";
import { ClassKey, getClassData } from "../../game/balancing/classes";
import { SPAWNABLE } from "../components/spawnable";
import { queueMessage } from "../../game/assets/utils";
import { colors } from "../../game/assets/colors";
import { createText } from "../../game/assets/ui";

export type Level = {
  level: number;
  xp: number;
  maxHp: number;
  maxMp: number;
};

const levelingStats: Record<ClassKey, Level[]> = {
  scout: [{ level: 1, xp: Infinity, maxHp: 0, maxMp: 0 }],
  rogue: [
    { level: 1, xp: 10, maxHp: 1, maxMp: 0 },
    { level: 2, xp: 15, maxHp: 1, maxMp: 1 },
    { level: 3, xp: 20, maxHp: 2, maxMp: 1 },
    { level: 4, xp: 30, maxHp: 2, maxMp: 2 },
    { level: 5, xp: 40, maxHp: 3, maxMp: 2 },
    { level: 6, xp: 50, maxHp: 3, maxMp: 2 },
    { level: 7, xp: 65, maxHp: 4, maxMp: 2 },
    { level: 8, xp: 80, maxHp: 4, maxMp: 2 },
    { level: 9, xp: 99, maxHp: 5, maxMp: 3 },
    { level: 10, xp: Infinity, maxHp: 0, maxMp: 0 },
  ],
  knight: [
    { level: 1, xp: 10, maxHp: 1, maxMp: 0 },
    { level: 2, xp: 15, maxHp: 2, maxMp: 0 },
    { level: 3, xp: 20, maxHp: 2, maxMp: 1 },
    { level: 4, xp: 30, maxHp: 3, maxMp: 1 },
    { level: 5, xp: 40, maxHp: 4, maxMp: 1 },
    { level: 6, xp: 50, maxHp: 4, maxMp: 1 },
    { level: 7, xp: 65, maxHp: 4, maxMp: 2 },
    { level: 8, xp: 80, maxHp: 5, maxMp: 2 },
    { level: 9, xp: 99, maxHp: 5, maxMp: 2 },

    { level: 10, xp: Infinity, maxHp: 0, maxMp: 0 },
  ],
  mage: [
    { level: 1, xp: 10, maxHp: 0, maxMp: 1 },
    { level: 2, xp: 15, maxHp: 1, maxMp: 1 },
    { level: 3, xp: 20, maxHp: 1, maxMp: 2 },
    { level: 4, xp: 30, maxHp: 2, maxMp: 2 },
    { level: 5, xp: 40, maxHp: 3, maxMp: 2 },
    { level: 6, xp: 50, maxHp: 3, maxMp: 2 },
    { level: 7, xp: 60, maxHp: 3, maxMp: 3 },
    { level: 8, xp: 85, maxHp: 3, maxMp: 3 },
    { level: 9, xp: 90, maxHp: 4, maxMp: 4 },
    { level: 10, xp: Infinity, maxHp: 0, maxMp: 0 },
  ],
  "???": [{ level: 1, xp: Infinity, maxHp: 0, maxMp: 0 }],
};

export const getInitialXp = (classKey: ClassKey) =>
  levelingStats[classKey][0].xp;

export const getLevelStats = (classKey: ClassKey, level: number) => {
  const classLevels = levelingStats[classKey];
  const stats = classLevels.slice(0, level - 1).reduce((total, levelStats) => {
    writing(total).maxHp += levelStats.maxHp;
    writing(total).maxMp += levelStats.maxMp;
    return total;
  }, getClassData(classKey).stats);
  writing(stats);
  stats.maxXp =
    levelingStats[classKey][Math.min(level - 1, classLevels.length - 1)].xp;
  return stats;
};

export const getChangedClassStats = (
  current: Stats,
  from: ClassKey,
  to: ClassKey,
  gear: Pick<Stats, "maxHp" | "maxMp"> = { maxHp: 0, maxMp: 0 }
): Stats => {
  const level = Math.max(1, current.level);
  const previous = getLevelStats(from, level);
  const next = getLevelStats(to, level);
  for (const stat of attributes) {
    const bonus = (current[stat] ?? 0) - previous[stat];
    const equipped = stat === "maxHp" || stat === "maxMp" ? gear[stat] : 0;
    writing(next)[stat] = clamp(next[stat] + bonus - equipped, 0, MAX_STAT_VALUE) + equipped;
  }
  writing(next).maxHp = clamp(next.maxHp, 1, next.maxHpCap + gear.maxHp);
  writing(next).maxMp = Math.min(next.maxMp, next.maxMpCap + gear.maxMp);
  return {
    ...current,
    ...next,
    level: current.level,
    hp: current.hp > 0
      ? clamp(next.maxHp - (current.maxHp - current.hp), 1, next.maxHp)
      : 0,
    mp: Math.min(current.mp, next.maxMp),
  };
};

export const hasLevelUp = (world: World, entity: TypedEntity<"STATS">) =>
  entity[STATS].level > 0 && entity[STATS].xp >= entity[STATS].maxXp;

function releaseXp(
  world: World, entity: TypedEntity<"POSITION">, offering?: XpSequence["offering"], recipient?: number
) {
  const castableEntity = entities.createSpell(world, {
    [BELONGABLE]: { faction: "nature" },
    [CASTABLE]: getEmptyCastable(world, entity),
    [ORIENTABLE]: {},
    [POSITION]: copy(entity[POSITION]),
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
  });
  createSequence<"xp", XpSequence>(
    world,
    castableEntity,
    "xp",
    "acquireXp",
    {
      generation: 0, offering, recipient,
    }
  );
}

export default function setupLeveling(world: World) {
  let referencesGeneration = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referencesGeneration = -1; });
  let worldGeneration = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { worldGeneration = world.metadata.gameEntity.RENDERABLE.generation; });
  const entityGenerations: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const size = world.metadata.gameEntity[LEVEL].size;

    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    // A retiring sequence can cancel the world tick in the reference sum.
    const currentWorldGeneration = world.metadata.gameEntity[RENDERABLE].generation;
    if (referencesGeneration === generation && currentWorldGeneration === worldGeneration) return;

    referencesGeneration = generation;

    // level up entities
    for (const entity of world.getEntities([
      POSITION,
      SWIMMABLE,
      STATS,
      SPAWNABLE,
    ])) {
      const entityId = world.getEntityId(entity);
      const entityGeneration = getEntityGeneration(world, entity);

      if (entityGenerations[entityId] === entityGeneration) continue;

      entityGenerations[entityId] = entityGeneration;

      if (
        hasLevelUp(world, entity) &&
        !getSequence(world, entity, "progress")
      ) {
        const levelingStat = levelingStats[entity[SPAWNABLE].classKey];
        const currentLevel = levelingStat.find(
          (level) => level.level === entity[STATS].level
        )!;
        const maxLevel = levelingStat.slice(-1)[0].level;
        const level = Math.min(maxLevel, entity[STATS].level + 1);
        const targetLevel = levelingStat.find(
          (targetLevel) => targetLevel.level === level
        )!;

        // send one ring per level and apply stats after the last ring
        createSequence<"progress", ProgressSequence>(
          world,
          entity,
          "progress",
          "levelUp",
          {
            level,
            note: 0,
            ring: 0,
            xp: currentLevel.xp,
            maxXp: targetLevel.xp,
            maxHp: currentLevel.maxHp,
            maxMp: currentLevel.maxMp,
          }
        );

        queueMessage(world, entity, {
          line: createText(`Level ${level}!`, colors.black, colors.lime),
          orientation: "up",
          fast: false,
          delay: 0,
        });

        rerenderEntity(world, entity);
      }
    }

    // animate XP collection
    const hero = world.getEntity([PLAYER, POSITION]);

    if (
      (!world.metadata.warpPlayer &&
        (!hero || isDead(world, hero) || isGhost(world, hero))) ||
      currentWorldGeneration === worldGeneration
    )
      return;

    worldGeneration = currentWorldGeneration;

    for (const entity of world.getEntities([
      FOG,
      INVENTORY,
      LOOTABLE,
      POSITION,
    ])) {
      const collector = world.metadata.warpPlayer
        ? getClosestPlayer(world, entity[POSITION], [PLAYER], (position, player) =>
            getDistance(position, entity[POSITION], size, 1) <= 4 &&
            fogVisibility(world, entity, player) === "visible")
        : hero;
      const offering = entity[LOOTABLE].offering;
      if (!offering && (
        !collector || fogVisibility(world, entity, collector) !== "visible" ||
        getDistance(collector[POSITION], entity[POSITION], size, 1) > 4
      ))
        continue;

      // skip if not XP drop
      const xpItem = entity[INVENTORY].items.find(
        (itemId) =>
          world.assertByIdAndComponents(itemId, [ITEM])[ITEM].stat === "xp"
      );
      if (!xpItem) continue;

      const xpEntity = world.assertByIdAndComponents(xpItem, [ITEM]);
      const amount = xpEntity[ITEM].amount;

      releaseXp(world, entity, offering,
        world.metadata.warpPlayer && !offering && collector ? world.getEntityId(collector) : undefined);

      if (amount <= 1) {
        disposeEntity(world, entity);
      } else {
        writing(xpEntity[ITEM]).amount -= 1;
        const containerEntity = world.assertById(xpEntity[ITEM].carrier);
        rerenderEntity(world, containerEntity);
      }
    }
  };

  return { onUpdate };
}
