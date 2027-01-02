import { writing } from "../changes";
import { play } from "../../game/sound";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { entities } from "../../engine";
import { Position, POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import { REFERENCE } from "../components/reference";
import {
  BurnSequence,
  DecaySequence,
  SEQUENCABLE,
  SmokeSequence,
} from "../components/sequencable";
import { BURNABLE, BURNABLE_COMBUSTED } from "../components/burnable";
import { disposeEntity, getCellEntities, registerEntity } from "./map";
import { createSequence } from "./sequence";
import { getSequence } from "./sequence";
import addAffectable, { AFFECTABLE, getEmptyAffectable } from "../components/affectable";
import { SWIMMABLE } from "../components/swimmable";
import { copy } from "../../game/math/std";
import { BELONGABLE } from "../components/belongable";
import { CASTABLE, getEmptyCastable } from "../components/castable";
import { ORIENTABLE } from "../components/orientable";
import { SPRITE } from "../components/sprite";
import { none } from "../../game/assets/sprites";
import { FRAGMENT } from "../components/fragment";
import { STRUCTURABLE } from "../components/structurable";
import { getItemBaseSprite, queueMessage } from "../../game/assets/utils";
import { colors } from "../../game/assets/colors";
import { getLootable } from "./collect";
import { INVENTORY } from "../components/inventory";
import { ITEM } from "../components/item";
import { createItemAsDrop, placeRemains } from "./drop";
import { REMAINABLE } from "../components/remainable";
import { createText } from "../../game/assets/ui";

export const isBurnable = (world: World, entity: TypedEntity): entity is TypedEntity<"BURNABLE"> => hasComponent(entity, BURNABLE);

export const getBurnables = (world: World, position: Position) =>
  getCellEntities(world, position).filter((entity) =>
    isBurnable(world, entity)
  ) as TypedEntity<"POSITION" | "BURNABLE">[];

export const isBurning = (world: World, entity: TypedEntity) =>
  entity[BURNABLE]?.burning;

export const convertPlantBurn = (world: World, entity: TypedEntity<"BURNABLE">) => {
  const affectable = entity[AFFECTABLE] ?? getEmptyAffectable();
  if (entity[BURNABLE].burning) writing(affectable).burn = Math.max(affectable.burn, 2);
  if (!entity[AFFECTABLE]) addAffectable(world, entity, affectable);
  world.removeComponentFromEntity(entity, BURNABLE, false);
};

export const getBurning = (world: World, position: Position) =>
  getCellEntities(world, position).find((entity) =>
    isBurning(world, entity)
  ) as TypedEntity<"POSITION" | "BURNABLE"> | undefined;

// create static smoke animation from point where unit or terrain extinguishes
export const extinguishEntity = (world: World, entity: TypedEntity) => {
  if (entity[BURNABLE]?.burning || (entity[AFFECTABLE]?.burn ?? 0) > 0) {
    play(world, entity, "extinguish");
  }
  if (entity[AFFECTABLE]) {
    writing(entity[AFFECTABLE]).burn = 0;
  }
  if (entity[BURNABLE]) {
    writing(entity[BURNABLE]).burning = false;
  }

  if (entity[BURNABLE]?.smokeless) return;

  const castableEntity = entities.createSpell(world, {
    [BELONGABLE]: { faction: entity[BELONGABLE]?.faction || "nature" },
    [CASTABLE]: getEmptyCastable(world, entity),
    [ORIENTABLE]: {},
    [POSITION]: copy(requireComponent(entity, POSITION)),
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SPRITE]: none,
  });
  createSequence<"smoke", SmokeSequence>(
    world,
    castableEntity,
    "smoke",
    "smokeWind",
    { generation: 0, extinguish: 3, simmer: false }
  );
};

export default function setupBurn(world: World) {
  let referenceGenerations = -1;
  if (world.metadata.regional) world.metadata.restoreClocks.push(() => { referenceGenerations = -1; });

  const onUpdate = (delta: number) => {
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    referenceGenerations = generation;

    // burn terrain
    for (const entity of world.getEntities([
      POSITION,
      BURNABLE,
      RENDERABLE,
      SEQUENCABLE,
    ])) {
      // skip if not burning
      if (!isBurning(world, entity)) continue;

      // burn whole structures
      const burningEntities = [];
      const structureId = entity[STRUCTURABLE]
        ? world.getEntityId(entity)
        : entity[FRAGMENT]?.structure;
      const structureEntity = world.getEntityByIdAndComponents(structureId, [
        STRUCTURABLE,
      ]);

      if (structureEntity) {
        const fragmentEntities = world
          .getEntities([POSITION, BURNABLE, FRAGMENT, RENDERABLE, SEQUENCABLE])
          .filter(
            (fragmentEntity) =>
              fragmentEntity[FRAGMENT].structure === structureId
          );

        // light up all fragments
        fragmentEntities.forEach((fragmentEntity) => {
          writing(fragmentEntity[BURNABLE]).burning = true;
        });

        burningEntities.push(...fragmentEntities);
      } else {
        burningEntities.push(entity);
      }

      // create burning animation
      burningEntities.forEach((burningEntity) => {
        const simmer = burningEntity[BURNABLE].simmer;
        if (
          !getSequence(world, burningEntity, "burn") &&
          !getSequence(world, burningEntity, "smoke")
        ) {
          const sequenceEntity = entities.createFrame(world, {
            [REFERENCE]: {
              tick: -1,
              delta: 0,
              suspended: false,
              suspensionCounter: -1,
            },
            [RENDERABLE]: { generation: 1 },
          });
          if (!simmer) {
            createSequence<"burn", BurnSequence>(
              world,
              burningEntity,
              "burn",
              "fireBurn",
              { generation: 0 },
              sequenceEntity
            );
          }

          if (
            !burningEntity[BURNABLE].smokeless &&
            (burningEntity[BURNABLE].eternal ||
              burningEntity[REMAINABLE]?.cell ||
              simmer)
          )
            createSequence<"smoke", SmokeSequence>(
              world,
              burningEntity,
              "smoke",
              "smokeWind",
              { generation: 0, extinguish: 0, simmer },
              sequenceEntity
            );
        }
      });
    }

    // burn units
    for (const entity of world.getEntities([
      POSITION,
      AFFECTABLE,
      RENDERABLE,
      SEQUENCABLE,
    ])) {
      if (entity[AFFECTABLE].burn > 0 && !getSequence(world, entity, "burn")) {
        createSequence<"burn", BurnSequence>(
          world,
          entity,
          "burn",
          "fireBurn",
          { generation: 0 }
        );
        queueMessage(world, entity, {
          line: createText("BURNING", colors.yellow),
          orientation: "up",
          fast: false,
          delay: 0,
        });
      }
    }

    // extinguish swimming units
    for (const entity of world.getEntities([
      AFFECTABLE,
      BELONGABLE,
      POSITION,
      RENDERABLE,
      SEQUENCABLE,
      SWIMMABLE,
    ])) {
      if (entity[SWIMMABLE].swimming && entity[AFFECTABLE].burn > 0) {
        extinguishEntity(world, entity);
      }
    }

    // decay combusted units
    for (const entity of world.getMarkedEntities(
      [POSITION, BURNABLE, RENDERABLE, SEQUENCABLE, SPRITE], BURNABLE_COMBUSTED
    )) {
      if (!getSequence(world, entity, "decay")) {
        createSequence<"decay", DecaySequence>(
          world,
          entity,
          "decay",
          "creatureDecay",
          { fast: true }
        );
      }
    }

    // dispose decayed units
    for (const entity of world.getMarkedEntities(
      [POSITION, BURNABLE, RENDERABLE, SEQUENCABLE, SPRITE], BURNABLE_COMBUSTED
    )) {
      if (!entity[BURNABLE].decayed) continue;

      placeRemains(world, entity);

      // transfer smoke sequence
      const smokeState = entity[SEQUENCABLE].states.smoke;
      const castableEntity = entities.createSpell(world, {
        [BELONGABLE]: { faction: entity[BELONGABLE]?.faction || "nature" },
        [CASTABLE]: getEmptyCastable(world, entity),
        [ORIENTABLE]: {},
        [POSITION]: copy(entity[POSITION]),
        [RENDERABLE]: { generation: 0 },
        [SEQUENCABLE]: {
          states: smokeState ? { smoke: smokeState } : {},
        },
        [SPRITE]: none,
      });
      registerEntity(world, castableEntity);

      disposeEntity(world, entity, true);

      // check if there are any drops in same cell and re-drop to fix sprites
      const lootable = getLootable(world, entity[POSITION]);
      const itemEntity =
        lootable &&
        world.getEntityByIdAndComponents(lootable[INVENTORY].items[0], [ITEM]);

      if (itemEntity) {
        disposeEntity(world, lootable, false);

        const dropEntity = createItemAsDrop(
          world,
          copy(entity[POSITION]),
          entities.createItem,
          {
            [ITEM]: itemEntity[ITEM],
            [SPRITE]: getItemBaseSprite(itemEntity[ITEM]),
          }
        );
        const carrierEntity = world.assertById(dropEntity[ITEM].carrier);
        registerEntity(world, carrierEntity);
      }
    }
  };

  return { onUpdate };
}
