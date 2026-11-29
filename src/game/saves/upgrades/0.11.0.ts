import { MOVABLE } from "../../../engine/components/movable";
import { STATS } from "../../../engine/components/stats";
import { TAMEABLE } from "../../../engine/components/tameable";
import { refreshPetClock } from "../../../engine/systems/petCare";
import { getPetLevelStats } from "../../balancing/pets";
import { entities } from "../../../engine";
import { createSnapshot, restoreSnapshot } from "../../../engine/snapshot";
import {
  disposeEntity,
  getCellEntities,
  registerEntity,
} from "../../../engine/systems/map";
import { removePopup } from "../../../engine/systems/popup";
import { createItemAsDrop } from "../../../engine/systems/drop";
import { placePlot } from "../../../engine/systems/trigger";
import { getIdentifierAndComponents } from "../../../engine/utils";
import { spirit } from "../../assets/templates/items";
import { book, bench, campfire, mapBoat } from "../../assets/sprites";
import { spriteRef } from "../../assets/spriteIds";
import { unitDefinitions } from "../../balancing/units";
import { npcSequence } from "../../assets/utils";
import { getConstruction } from "../../balancing/building";
import { getHarvestConfig } from "../../balancing/harvesting";
import {
  banditCampLine,
  breadRequest,
  breadRequestLines,
  waterWelcomeLine,
  startWorkshopQuest,
  waterWorkshops,
} from "../../levels/island/quests";
import { combine, normalize } from "../../math/std";
import type { SaveGame } from "..";

export default function upgrade(save: SaveGame): SaveGame {
  const world = restoreSnapshot(save.snapshot);
  for (const entity of world.metadata.ecs.entities) {
    if (entity.MOUNTABLE?.medium === "water" && entity.POI)
      entity.POI.sprite = mapBoat;
    const state = entity[TAMEABLE];
    const stats = entity[STATS];
    if (state && stats) {
      if (state.owner !== undefined && entity.FOG) entity.FOG.type = "float";
      const next = getPetLevelStats(state, stats.level);
      if (stats.hp > 0 && stats.maxHp !== next.maxHp) {
        stats.hp = Math.max(
          Math.min(1, stats.hp),
          stats.hp + next.maxHp - stats.maxHp
        );
      }
      stats.maxHp = next.maxHp;
      stats.maxXp = next.maxXp;
      stats.armor = next.armor;
      if (stats.haste !== next.haste) {
        stats.haste = next.haste;
        if (entity[MOVABLE]) refreshPetClock(world, entity, stats, state);
      }
    }
    const popup = entity.POPUP;
    const price = popup?.deals[0]?.prices[0];
    if (
      entity.NPC?.type === "earthChief" &&
      popup?.tabs.includes("quest") &&
      price?.amount === 5 &&
      (price.stackable === "sapling" || price.stackable === "bread")
    ) {
      Object.assign(price, breadRequest);
      popup.lines[popup.tabs.indexOf("quest")] = breadRequestLines();
    }
    if (entity.NPC?.type === "waterChief" && popup?.tabs.includes("quest")) {
      const prices = popup.deals[0]?.prices ?? [];
      const lines = popup.lines[popup.tabs.indexOf("quest")];
      for (const [index, line] of lines.entries()) {
        if (
          prices[0]?.stackable === "letter" &&
          line.some((sprite) => sprite.id === spirit.wood.water.id)
        )
          lines[index] = waterWelcomeLine();
        if (
          prices[0]?.stackable === "book" &&
          line.some((sprite) => sprite.id === campfire.id)
        )
          lines[index] = banditCampLine();
      }
      const ground = prices.find(
        (price) => price.stackable === "sand" || price.stackable === "gravel"
      );
      if (ground) {
        ground.amount = 30;
        if (!popup.choices.some((item) => item.offhand === "shield"))
          popup.choices.push({
            offhand: "shield",
            material: "wood",
            amount: 1,
          });
      }
    }
    const resource = entity.FORGABLE
      ? "anvil"
      : entity.BREWABLE
      ? "kettle"
      : entity.SPRITE?.id === bench.id && entity.COLLIDABLE
      ? "bench"
      : undefined;
    if (!resource) continue;
    if (resource === "bench" && !entity.CRAFTABLE)
      world.addComponentToEntity(entity, "CRAFTABLE", {});
    if (!entity.HARVESTABLE)
      world.addComponentToEntity(
        entity,
        "HARVESTABLE",
        getHarvestConfig(resource).harvestable
      );
    if (!entity.DROPPABLE)
      world.addComponentToEntity(entity, "DROPPABLE", { decayed: false });
  }

  const level = world.metadata.gameEntity.LEVEL;
  const chief = getIdentifierAndComponents(world, "waterChief", [
    "SEQUENCABLE",
  ]);
  let legacyVillage = false;
  for (const npc of ["waterTrader", "waterSmith", "waterDruid"] as const) {
    const resident = getIdentifierAndComponents(world, npc, ["POSITION"]);
    if (!resident) continue;
    const { cell, component } = waterWorkshops[npc];
    // Only the old generator authored a workstation on an igloo floor.
    for (let x = 0; x < level.size; x++) {
      const y = level.objects[x].findIndex(
        (objects, y) => objects?.includes(cell) && level.cells[x][y] === "igloo"
      );
      if (y < 0) continue;
      legacyVillage = true;
      const station = { x, y };
      let left = x,
        right = x,
        bottom = y;
      while (level.cells[normalize(left - 1, level.size)][y] === "igloo")
        left--;
      while (level.cells[normalize(right + 1, level.size)][y] === "igloo")
        right++;
      while (level.cells[x][normalize(bottom + 1, level.size)] === "igloo")
        bottom++;
      const existing = getCellEntities(world, station).find(
        (e) => e[component]
      );
      const inUse =
        existing?.POPUP?.active ||
        existing?.INVENTORY?.items.length ||
        existing?.BREWABLE?.queue.length ||
        existing?.FORGABLE?.steps.length ||
        existing?.FORGABLE?.completed;
      if (existing && !inUse) disposeEntity(world, existing, false, false);
      level.objects[x][y] = level.objects[x][y]?.filter(
        (object) => object !== cell
      );
      if (npc === "waterTrader" && !inUse)
        placePlot(world, getConstruction("bench"), station);
      const stock = resident.POPUP?.deals;
      removePopup(world, resident);
      startWorkshopQuest(
        world,
        resident,
        npc,
        { x: normalize(left, level.size), y },
        { x: normalize(right, level.size), y: normalize(bottom, level.size) },
        station,
        stock
      );
      break;
    }
  }
  if (legacyVillage && chief) {
    npcSequence(world, chief, "waterChiefNpc", {});
    // Cleared camps still need a recoverable book. Leave carried letters alone.
    for (let x = 0; x < level.size; x++) {
      level.objects[x].forEach((objects, y) => {
        if (!objects?.includes("bandit_camp") || !level.initialized[x][y])
          return;
        for (const dx of [-1, 1])
          for (const dy of [-1, 1]) {
            const corner = combine(level.size, { x, y }, { x: dx, y: dy });
            const chest = getCellEntities(world, corner).find(
              (e) => e.SPRITE?.id === unitDefinitions.goldChest.sprite.id
            );
            const letter = chest?.INVENTORY?.items
              .map((id) => world.getEntityById(id))
              .find((e) => e?.ITEM?.stackable === "letter");
            if (letter?.ITEM) {
              letter.ITEM.stackable = "book";
              letter.SPRITE = spriteRef(book);
              return;
            }
          }
        const item = createItemAsDrop(
          world,
          combine(level.size, { x, y }, { x: 1, y: 1 }),
          entities.createItem,
          { ITEM: { stackable: "book", amount: 1, bound: false }, SPRITE: book }
        );
        registerEntity(
          world,
          world.assertByIdAndComponents(item.ITEM.carrier, ["POSITION"])
        );
      });
    }
  }
  return { ...save, snapshot: createSnapshot(world) };
}
