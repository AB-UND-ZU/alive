import { getLocalPlayer } from "../../engine/players";
import type { World } from "../../engine";
import { slots } from "../../engine/components/equippable";
import type { Item, Stackable } from "../../engine/components/item";
import type { TypedEntity } from "../../engine/entities";
import {
  getEntityBaseStats,
  isDead,
  isEnemy,
  isNeutral,
} from "../../engine/systems/damage";
import { isLootable } from "../../engine/systems/collect";
import { isOutside } from "../../engine/systems/enter";
import { getCellEntities } from "../../engine/systems/map";
import { getSequence } from "../../engine/systems/sequence";
import { getIdentifier, getIdentifierAndComponents } from "../../engine/utils";
import {
  maxWorldRows,
  minWorldColumns,
} from "../../renderers/interface/dimensions";
import { getActiveViewable } from "../../renderers/interface/hooks";
import {
  objectHeight,
  terrainHeight,
  wallHeight,
} from "../../renderers/interface/segments";
import { getDistance, normalize, signedDistance, within } from "../math/std";
import { colors } from "../assets/colors";
import { resolveSprite } from "../assets/spriteIds";
import { lastTitleBlock } from "../levels/menu/title";
import { wormRadius, wormSize } from "../levels/island/areas";
import { getItemStats } from "../balancing/equipment";
import { getItemSellPrice } from "../balancing/trading";
import type { MusicMix } from "./player";
import {
  bossLayers,
  buildingLayers,
  heartbeatLayers,
  itemMusicGroup,
  mobMusicGroups,
  weightedLayerGroups,
  weightedLayerLimit,
} from "./groups";
import type { MusicLayer } from "./synthesis";

type Terrain =
  | "sand"
  | "stone"
  | "rubble"
  | "path"
  | "water"
  | "ice"
  | "trees"
  | "plants";
const terrains: Record<string, Terrain | undefined> = {
  water: "water",
  water_deep: "water",
  water_shallow: "water",
  sand: "sand",
  beach: "sand",
  mountain: "stone",
  rock: "stone",
  ore: "stone",
  stone: "stone",
  iron: "stone",
  gold: "stone",
  desert_rock: "stone",
  rubble: "rubble",
  path: "path",
  ice: "ice",
  snow: "ice",
  birch: "trees",
  tree: "trees",
  palm: "trees",
  palm_fruit: "trees",
  glacier_tree: "trees",
  stem: "trees",
  grass: "plants",
  bush: "plants",
  hedge: "plants",
  leaves: "plants",
  flower: "plants",
  berry: "plants",
  leaf: "plants",
  fruit: "plants",
};
const titleTerrains: Partial<Record<string, Terrain>> = {
  [colors.maroon]: "rubble",
  [colors.grey]: "stone",
  [colors.blue]: "water",
  [colors.yellow]: "sand",
  [colors.purple]: "ice",
  [colors.green]: "plants",
};
const [terrainLayers, mobLayers, itemLayers] = weightedLayerGroups;
type TerrainLayer = (typeof terrainLayers)[number];
type MobLayer = (typeof mobLayers)[number];
type ItemLayer = (typeof itemLayers)[number];
type Scores<Layer extends MusicLayer> = Partial<Record<Layer, number>>;

const questLoot = new Set<Stackable>(["book", "letter", "schema", "golem"]);

function itemWeight(item: Item) {
  const important =
    item.element ||
    slots.some((slot) => item[slot]) ||
    (item.stackable && questLoot.has(item.stackable));
  const price = getItemSellPrice(item)[0]?.amount ?? 0;
  return Math.max(price, important ? 50 : 1) * Math.max(1, item.amount);
}

const isEnragedGolem = (entity: TypedEntity) =>
  (entity.NPC?.type === "golem" || entity.NPC?.type === "goldGolem") &&
  entity.BEHAVIOUR?.patterns.some(
    (pattern) => pattern.name === "golem" && pattern.memory.phase >= 5
  );

function mobWeight(world: World, entity: TypedEntity) {
  const stats = getEntityBaseStats(world, entity);
  let damage = stats.spike;
  for (const slot of ["weapon", "skill", "spell"] as const) {
    const item = world.getEntityByIdAndComponents(entity.EQUIPPABLE?.[slot], [
      "ITEM",
    ])?.ITEM;
    if (!item) continue;
    const attack = getItemStats(item, entity.NPC?.type);
    damage = Math.max(
      damage,
      attack.melee ? attack.melee + stats.power : 0,
      attack.magic ? attack.magic + stats.wisdom : 0,
      attack.true
    );
  }
  return Math.max(1, stats.maxHp + damage * 3);
}

const strongest = <Layer extends MusicLayer>(
  layers: readonly Layer[],
  scores: Scores<Layer>
) =>
  layers
    .filter((name) => (scores[name] ?? 0) > 0)
    .sort((a, b) => (scores[b] ?? 0) - (scores[a] ?? 0))
    .slice(0, weightedLayerLimit);

const strength = (count: number, half: number) => count / (count + half);
const halfWeightDistance = 4;

function glacierMusic(world: World, hero: TypedEntity<"PLAYER">, large?: TypedEntity): MusicMix["backing"] {
  const rooms = getIdentifier(world, "glacier_rooms");
  if (!rooms) return "glacier";
  const state = getSequence(world, rooms, "npc");
  if (large && isDead(world, large)) return "silent";
  // The kill count survives looting. A smaller form or an active resurrection
  // still owns the encounter between the earlier defeats.
  if (!large && hero.PLAYER.defeatedUnits.giantBoss &&
      !getIdentifier(world, "giantBoss") && !getIdentifier(world, "giant_revived")) {
    const reviving = world.getEntities(["IDENTIFIABLE", "SEQUENCABLE"]).some(
      ({ IDENTIFIABLE, SEQUENCABLE }) =>
        (IDENTIFIABLE.name === "giant_ghost" || IDENTIFIABLE.name === "giant_ascension") &&
        SEQUENCABLE.states.npc
    );
    if (!reviving) return "silent";
  }
  return state?.args.memory.current === "giant" ? "giant" : "glacier";
}

export function sceneMusic(world: World): MusicMix {
  const level = world.metadata.gameEntity.LEVEL;
  const mix: MusicMix = {
    rightPad: 1,
    innerVoice: 1,
    quietPad: 1,
    kick: 1,
    bass: 1,
  };
  if (level.name === "LEVEL_MENU") {
    const block = lastTitleBlock.get(level);
    const color = block
      ? resolveSprite(block.SPRITE).layers[0].color
      : colors.maroon;
    const terrain = titleTerrains[color];
    if (terrain) mix[terrain] = 0.65;
    return mix;
  }

  const hero = getLocalPlayer(world, ["POSITION"]);
  const structure = hero?.LAYER?.structure;
  if (structure) mix.indoors = true;
  let pianoOverride: (typeof buildingLayers)[number] | undefined;
  if (level.name === "LEVEL_TUTORIAL") {
    mix.backing = "tutorial";
  } else if (level.name === "LEVEL_GLACIER") {
    const ascension = getIdentifier(world, "giant_ascension");
    const step = ascension && getSequence(world, ascension, "npc")?.args.step;
    if (step === "rings" || step === "build")
      return { backing: "silent", immediateBacking: true, indoors: !!structure };
    const large = getIdentifier(world, "giant_large");
    mix.backing = hero ? glacierMusic(world, hero, large) : "glacier";
    if (large && mix.backing === "giant") mix.immediateBacking = true;
    if (mix.backing === "silent") return { backing: "silent", houses: 1, indoors: !!structure };
  } else if (hero) {
    const oakRoom = getIdentifier(world, "oakRoom");
    if (oakRoom?.VIEWABLE?.active) {
      const oak = getIdentifier(world, "oak_boss");
      if (oak && !isDead(world, oak)) {
        mix.backing = "oakBoss";
        if (oak.BELONGABLE?.faction === "wild") pianoOverride = "houses";
      }
    }
    const wormRoom = getIdentifierAndComponents(world, "wormRoom", ["POSITION"]);
    if (wormRoom) {
      const dx = signedDistance(wormRoom.POSITION.x, hero.POSITION.x, level.size);
      const dy = signedDistance(wormRoom.POSITION.y, hero.POSITION.y, level.size);
      if (Math.abs(dx) < wormSize.x && Math.abs(dy) < wormSize.y) {
        const worm = getIdentifier(world, "worm_boss");
        if (worm && !isDead(world, worm)) mix.backing = "wormBoss";
        if (getDistance(wormRoom.POSITION, hero.POSITION, level.size) <= wormRadius)
          pianoOverride = "buildings";
      }
    }
  }
  if (pianoOverride) mix[pianoOverride] = 1;
  const view = getActiveViewable(world.getEntities(["VIEWABLE", "POSITION"]), world);
  if (!hero || !view) return mix;
  const cells = {
    water: 0,
    ice: 0,
    trees: 0,
    plants: 0,
    sand: 0,
    stone: 0,
    rubble: 0,
    path: 0,
  };
  const weightedCells = { ...cells };
  const terrainScores: Scores<TerrainLayer> = {};
  const mobScores: Scores<MobLayer> = {};
  const itemScores: Scores<ItemLayer> = {};
  let total = 0;
  let walls = 0;
  let weightedWalls = 0;
  const buildingCounts = { houses: 0, buildings: 0, igloos: 0 };
  const seenBuildings = new Set<number>();
  const columns = Math.min(minWorldColumns, level.size);
  const rows = Math.min(maxWorldRows, level.size);
  const left = Math.ceil(
    view.POSITION.x + (view.VIEWABLE.fraction?.x ?? 0) - columns / 2
  );
  const top = Math.ceil(
    view.POSITION.y + (view.VIEWABLE.fraction?.y ?? 0) - rows / 2
  );
  for (let dx = 0; dx < columns; dx++) {
    const x = normalize(left + dx, level.size);
    for (let dy = 0; dy < rows; dy++) {
      const y = normalize(top + dy, level.size);
      const position = { x, y };
      const distance = getDistance(hero.POSITION, position, level.size);
      const proximity = halfWeightDistance / (halfWeightDistance + distance);
      const entities = getCellEntities(world, position);
      const inside =
        !!structure &&
        entities.find((entity) => entity.ENTERABLE)?.FRAGMENT?.structure ===
          structure;
      let seen =
        (!structure || inside) &&
        world.metadata.visibleCells.has(x * level.size + y);
      const cell = level.cells[x]?.[y];
      let terrain = cell?.startsWith("jetty_")
        ? ("path" as const)
        : terrains[cell];
      let opaque = cell === "mountain",
        covered = false,
        height = terrainHeight;
      for (const entity of entities) {
        if (!entity.SPRITE || !entity.RENDERABLE) continue;
        const fog = entity.FOG;
        const visible = fog?.visibility === "visible";
        if (
          fog?.type === "air" ||
          fog?.visibility === "hidden" ||
          (fog?.type === "unit" && !visible)
        )
          continue;
        const outside = !inside && isOutside(world, entity, structure);
        if (outside && !(fog?.fixed && visible)) continue;
        if (!outside && (fog?.type === "terrain" || fog?.type === "object")) {
          seen = true;
          if (fog.type === "object" && !entity.NPC) height = objectHeight;
        }
        if (entity.ENTERABLE && entity.FRAGMENT) {
          const id = entity.FRAGMENT.structure;
          if (!seenBuildings.has(id)) {
            seenBuildings.add(id);
            const center = world.getEntityByIdAndComponents(id, ["POSITION"])
              ?.POSITION;
            const style =
              (center &&
                level.cells[normalize(center.x, level.size)]?.[
                  normalize(center.y, level.size)
                ]) ?? cell;
            if (style?.startsWith("fortress_")) buildingCounts.buildings++;
            else if (style === "igloo" || style?.startsWith("igloo_"))
              buildingCounts.igloos++;
            else buildingCounts.houses++;
          }
        }
        const dark = !!entity.LIGHT?.darkness;
        if (dark) opaque = true;
        if (entity.COVERABLE || entity.FREEZABLE?.frozen) covered = true;
        if (entity.NPC && !isDead(world, entity)) {
          const hostile = isEnemy(world, entity) && !isNeutral(world, entity);
          const layer = isEnragedGolem(entity) || (entity.NPC.type === "fireNomad" && hostile)
            ? "fairy"
            : mobMusicGroups[entity.NPC.type];
          if (layer && (entity.NPC.type !== "ilexElite" || hostile))
            mobScores[layer] =
              (mobScores[layer] ?? 0) + proximity * mobWeight(world, entity);
          if (hostile) mix.hats = 1;
        } else if (
          entity.BEHAVIOUR?.patterns.some(({ name }) => name === "tumbleweed") &&
          !isDead(world, entity)
        ) {
          mobScores.plantMobs =
            (mobScores.plantMobs ?? 0) + proximity * mobWeight(world, entity);
        }
        if (
          !outside &&
          entity.INVENTORY &&
          isLootable(world, entity) &&
          (dark
            ? distance < (hero.LIGHT?.brightness || Infinity)
            : visible)
        ) {
          for (const id of entity.INVENTORY.items) {
            const item = world.getEntityByIdAndComponents(id, [
              "ITEM",
              "SPRITE",
            ])?.ITEM;
            if (!item) continue;
            const layer = itemMusicGroup(item);
            itemScores[layer] =
              (itemScores[layer] ?? 0) + proximity * itemWeight(item);
          }
        }
      }
      if (!seen) continue;
      total++;
      if (covered) terrain = "ice";
      if (terrain) {
        cells[terrain]++;
        weightedCells[terrain] += proximity;
        terrainScores[terrain] =
          (terrainScores[terrain] ?? 0) + proximity * (1 + height);
      }
      if (opaque) {
        walls++;
        weightedWalls += proximity;
      }
    }
  }
  const piano = buildingLayers.reduce((best, layer) =>
    buildingCounts[layer] > buildingCounts[best] ? layer : best
  );
  if (!pianoOverride && buildingCounts[piano]) mix[piano] = 1;

  const t = Math.max(
    0,
    Math.min(1, (0.85 - cells.water / Math.max(1, total)) / 0.5)
  );
  const land = (mix.kick = mix.bass = t * t * (3 - 2 * t));
  const ground = cells.sand + cells.stone + cells.rubble + cells.path;
  const foliage = cells.trees + cells.plants;
  const shaker = foliage + 0.23 * cells.water;
  const terrainVolumes: Scores<TerrainLayer> = {
    snare: strength(walls, 6),
    frameDrum: strength(ground, 25) * land,
    rim: strength(ground + foliage, 25) * land,
    seedShaker: strength(shaker, 25),
  };
  for (const key of Object.keys(cells) as Terrain[]) {
    terrainVolumes[key] = strength(
      cells[key],
      key === "stone" ? 7 : key === "ice" ? 18 : key === "path" ? 14 : 24
    );
  }
  const weightedGround =
    weightedCells.sand +
    weightedCells.stone +
    weightedCells.rubble +
    weightedCells.path;
  const weightedFoliage = weightedCells.trees + weightedCells.plants;
  terrainScores.snare = weightedWalls * (1 + wallHeight);
  const groundPercussionWeight = land / 3;
  terrainScores.frameDrum = weightedGround * groundPercussionWeight;
  terrainScores.rim = (weightedGround + weightedFoliage) * groundPercussionWeight;
  terrainScores.seedShaker =
    (1 + objectHeight) * weightedFoliage + 0.23 * weightedCells.water;

  for (const layer of strongest(terrainLayers, terrainScores))
    mix[layer] = terrainVolumes[layer];
  for (const layer of strongest(mobLayers, mobScores)) mix[layer] = 1;
  for (const layer of strongest(itemLayers, itemScores)) mix[layer] = 1;

  if (isDead(world, hero)) return mix;
  const health = hero.STATS && hero.STATS.hp / hero.STATS.maxHp;
  if (health && health < 0.3) {
    const urgency = health <= 0.1 ? 2 : health <= 0.2 ? 1 : 0;
    mix[heartbeatLayers[urgency]] = 1 - 1.5 * health;
  }
  // A boss can still be active underground during a phase.
  const topLeft = { x: left, y: top };
  const bottomRight = { x: left + columns - 1, y: top + rows - 1 };
  let nearestBoss: (typeof bossLayers)[number] | undefined;
  let nearestDistance = Infinity;
  for (const entity of world.getEntities(["NPC", "POSITION", "STATS"])) {
    const type = entity.NPC.type;
    const largeGiant = entity.IDENTIFIABLE?.name === "giant_large" && mix.backing === "giant";
    if (type === "oakBoss" || type === "wormBoss" || (type === "giantBoss" && !largeGiant))
      continue;
    if (
      !(
        type.endsWith("Boss") ||
        type.endsWith("Elite") ||
        type === "fireNomad"
      )
    )
      continue;
    if (!largeGiant && !within(topLeft, bottomRight, entity.POSITION, level.size)) continue;
    if (isDead(world, entity)) continue;
    if (!isEnemy(world, entity) || isNeutral(world, entity)) continue;
    const position =
      type === "ilexElite"
        ? { x: entity.POSITION.x, y: entity.POSITION.y + 1 }
        : entity.POSITION;
    const distance = getDistance(position, hero.POSITION, level.size);
    const range = type === "fireNomad" ? 15 : 10;
    if ((!largeGiant && distance > range) || distance >= nearestDistance) continue;

    const fraction = entity.STATS.hp / entity.STATS.maxHp;
    const octave =
      fraction > 0.75 ? 0 : fraction > 0.5 ? 1 : fraction > 0.25 ? 2 : 3;
    nearestBoss = bossLayers[octave];
    nearestDistance = distance;
  }
  if (nearestBoss) mix[nearestBoss] = 1;
  return mix;
}
