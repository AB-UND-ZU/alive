import { writing } from "../changes";
import { RENDERABLE } from "../components/renderable";
import { World } from "../ecs";
import { petKnockout, revivePet } from "./petCare";
import { landPets, unmountVessel } from "./vessel";
import { TAMEABLE } from "../components/tameable";
import { REFERENCE } from "../components/reference";
import { ATTACKABLE } from "../components/attackable";
import { getEntityEquipmentStats, isDead } from "./damage";
import {
  PerishSequence,
  PointerSequence,
  ReviveSequence,
  SEQUENCABLE,
  VisionSequence,
} from "../components/sequencable";
import { entities } from "..";
import { disposeEntity, getCellEntities, registerEntity } from "./map";
import { DROPPABLE } from "../components/droppable";
import { requireComponent, hasComponent, TypedEntity } from "../entities";
import { FOG } from "../components/fog";
import { INVENTORY } from "../components/inventory";
import { Position, POSITION } from "../components/position";
import { SPRITE } from "../components/sprite";
import { TOOLTIP } from "../components/tooltip";
import { none, tombstone1 } from "../../game/assets/sprites";
import { ITEM } from "../components/item";
import { SWIMMABLE } from "../components/swimmable";
import { copy } from "../../game/math/std";
import { emptyReceivedStats, PLAYER } from "../components/player";
import { LIGHT } from "../components/light";
import { VIEWABLE } from "../components/viewable";
import { SPAWNABLE } from "../components/spawnable";
import { EQUIPPABLE } from "../components/equippable";
import { MOVABLE } from "../components/movable";
import { findAdjacentDroppable, isDecayed, MAX_DROP_RADIUS } from "./drop";
import { REVIVABLE } from "../components/revivable";
import { ACTIONABLE } from "../components/actionable";
import { COLLECTABLE } from "../components/collectable";
import { MELEE } from "../components/melee";
import { ORIENTABLE } from "../components/orientable";
import { SOUL } from "../components/soul";
import { questSequence } from "../../game/assets/utils";
import { TRACKABLE } from "../components/trackable";
import { createSequence } from "./sequence";
import { BELONGABLE } from "../components/belongable";
import { getClassData } from "../../game/balancing/classes";
import { heroBaseHaste, STATS } from "../components/stats";
import { getHasteInterval } from "./movement";
import { PUSHABLE } from "../components/pushable";
import { AFFECTABLE, getEmptyAffectable } from "../components/affectable";
import { defaultLight, rememberEquipmentLimits } from "./consume";
import { LAYER } from "../components/layer";
import {
  getIdentifier,
  setHighlight,
  setIdentifier,
  setNeedle,
} from "../utils";
import { closePopup } from "./popup";
import { getBurning } from "./burn";
import { CONDITIONABLE } from "../components/conditionable";
import { SHOOTABLE } from "../components/shootable";
import { colors } from "../../game/assets/colors";
import { BUMPABLE } from "../components/bumpable";
import { createChest } from "../../bindings/creation";
import { graveChest } from "../../game/assets/templates/units";
import { spriteRef } from "../../game/assets/spriteIds";

export const isGhost = (world: World, entity: TypedEntity) => !!entity[PLAYER]?.ghost;

export const isRespawning = (world: World, entity: TypedEntity) =>
  isGhost(world, entity) && entity[MOVABLE]?.flying;

export const isSoulReady = (world: World, entity: TypedEntity) =>
  isGhost(world, entity) && entity[SOUL]?.ready;

export const isRevivable = (world: World, entity: TypedEntity) =>
  entity[REVIVABLE]?.available;

export const getRevivable = (world: World, position: Position, player?: TypedEntity) =>
  getCellEntities(world, position).find(
    (target) => isRevivable(world, target) && (!player || canRevive(world, target, player))
  );

export const canRevive = (world: World, entity: TypedEntity, target: TypedEntity) =>
  isRevivable(world, entity) && isGhost(world, target) && hasComponent(target, SOUL) &&
  (!world.metadata.warpPlayer || target[SOUL].tombstoneId === world.getEntityId(entity));

export const reviveEntity = (world: World, entity: TypedEntity, target: TypedEntity) => {
  const spawn = requireComponent(target, SPAWNABLE);
  writing(requireComponent(entity, REVIVABLE)).available = false;
  const tooltip = requireComponent(entity, TOOLTIP);
  writing(tooltip);
  tooltip.dialogs = [];
  tooltip.changed = true;
  tooltip.override = undefined;

  // trigger vision and respawn on halo
  createSequence<"vision", VisionSequence>(
    world,
    target,
    "vision",
    "changeRadius",
    { fast: true }
  );
  createSequence<"revive", ReviveSequence>(
    world,
    target,
    "revive",
    "soulRespawn",
    {
      tombstoneId: world.getEntityId(entity),
      target:
        (world.metadata.warpPlayer && getIdentifier(world, "spawn")?.POSITION) ||
        spawn.position,
      viewable: spawn.viewable,
      light: spawn.light,
    }
  );
};

const transferPets = (world: World, previous: TypedEntity, next: TypedEntity) => {
  if (previous[PLAYER]?.mount && previous[POSITION]) landPets(world, previous, previous[POSITION]);
  const owner = world.getEntityId(previous);
  for (const pet of world.getEntities([TAMEABLE, STATS, FOG])) {
    if (pet[TAMEABLE].owner !== owner) continue;
    if (next[PLAYER]?.ghost) {
      writing(pet[STATS]).hp = 0;
      petKnockout(world, pet);
      writing(pet);
      pet[FOG] = { type: "float", visibility: "visible", fixed: true };
    } else {
      delete writing(pet[FOG]).fixed;
      revivePet(world, pet);
    }
    writing(pet[TAMEABLE]).owner = world.getEntityId(next);
  }
};

export const createHero = (world: World, halo: TypedEntity<"BELONGABLE" | "POSITION" | "SPAWNABLE">) => {
  const { stats, sprite, swimming } = getClassData(
    halo[SPAWNABLE].classKey,
    halo[SPAWNABLE].hairColor
  );

  const frameId = world.getEntityId(
    entities.createFrame(world, {
      [REFERENCE]: {
        tick: getHasteInterval(world, heroBaseHaste + stats.haste),
        delta: 0,
        suspended: true,
        suspensionCounter: -1,
      },
      [RENDERABLE]: { generation: 0 },
    })
  );
  const heroEntity = entities.createHero(world, {
    [ACTIONABLE]: {
      spellTriggered: false,
      skillTriggered: false,
      interactTriggered: false,
      toolEquipped: false,
    },
    [AFFECTABLE]: getEmptyAffectable(),
    [ATTACKABLE]: { scratchColor: colors.silver },
    [BELONGABLE]: { faction: halo[BELONGABLE].faction },
    [BUMPABLE]: { generation: 0 },
    [COLLECTABLE]: {},
    [CONDITIONABLE]: {},
    [DROPPABLE]: { decayed: false },
    [EQUIPPABLE]: {},
    [FOG]: { visibility: "visible", type: "unit" },
    [INVENTORY]: { items: [] },
    [LAYER]: {},
    [LIGHT]: { visibility: 1, brightness: 1, darkness: 0 },
    [MELEE]: { hits: 0 },
    [MOVABLE]: {
      orientations: [],
      reference: frameId,
      spring: {
        mass: 0.1,
        friction: 50,
        tension: 1000,
      },
      lastInteraction: 0,
      flying: false,
      swimming: false,
    },
    [ORIENTABLE]: {},
    [PLAYER]: {
      accountId: halo[PLAYER]?.accountId,
      unlockedClasses: halo[PLAYER]?.unlockedClasses,
      unlockedLevels: halo[PLAYER]?.unlockedLevels,
      visitedLevels: halo[PLAYER]?.visitedLevels,
      explored: halo[PLAYER]?.ghost ? halo[PLAYER].explored : undefined,
      username: halo[PLAYER]?.username,
      admin: halo[PLAYER]?.admin,
      questDrops: halo[PLAYER]?.ghost ? halo[PLAYER].questDrops : undefined,
      completedQuests: halo[PLAYER]?.ghost ? halo[PLAYER].completedQuests : undefined,
      connected: halo[PLAYER]?.connected,
      interface: halo[PLAYER]?.ghost ? halo[PLAYER].interface : undefined,
      ghost: false,
      receivedStats: { ...emptyReceivedStats },
      defeatedUnits: { ...halo[PLAYER]?.defeatedUnits },
      kills: halo[PLAYER]?.kills || 0,
      deaths: halo[PLAYER]?.deaths || 0,
      quickItems: halo[PLAYER]?.quickItems || {},
      chatHistory: halo[PLAYER]?.chatHistory || [],
    },
    [POSITION]: copy(halo[POSITION]),
    [PUSHABLE]: {},
    [RENDERABLE]: { generation: 0 },
    [SEQUENCABLE]: { states: {} },
    [SHOOTABLE]: { shots: 0 },
    [SPAWNABLE]: {
      classKey: halo[SPAWNABLE].classKey,
      hairColor: halo[SPAWNABLE].hairColor,
      position: copy(halo[SPAWNABLE].position),
      light: halo[SPAWNABLE].light,
      viewable: halo[SPAWNABLE].viewable,
      quest: halo[SPAWNABLE].quest,
    },
    [SPRITE]: sprite,
    [STATS]: {
      hp: halo[SOUL]?.stats.maxHp || stats.maxHp,
      mp: 0,
      xp: 0,
      ...stats,
      ...halo[SOUL]?.stats,
    },
    [SWIMMABLE]: { swimming: false, sprite: swimming },
    [TOOLTIP]: { dialogs: [], persistent: false, nextDialog: -1 },
    [VIEWABLE]: { ...halo[SPAWNABLE].viewable },
  });
  setIdentifier(world, heroEntity, "hero");

  createSequence<"vision", VisionSequence>(
    world,
    heroEntity,
    "vision",
    "changeRadius",
    { light: halo[SPAWNABLE].light, fast: false }
  );
  createSequence<"pointer", PointerSequence>(
    world,
    heroEntity,
    "pointer",
    "pointerArrow",
    {}
  );

  if (heroEntity[PLAYER].accountId)
    writing(heroEntity[VIEWABLE]).owner = world.getEntityId(heroEntity);
  return heroEntity;
};

export default function setupFate(world: World) {
  let referencesGeneration = -1;

  const onUpdate = (delta: number) => {
    // Keep animating decay and flight until the server replaces the actor.
    if (world.metadata.regional) return;
    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referencesGeneration === generation) return;

    referencesGeneration = generation;

    // initiate respawn sequence before decaying
    for (const entity of world.getEntities([
      PLAYER,
      BELONGABLE,
      DROPPABLE,
      RENDERABLE,
      POSITION,
      INVENTORY,
      MOVABLE,
      LAYER,
      LIGHT,
      VIEWABLE,
      SPAWNABLE,
      EQUIPPABLE,
      SEQUENCABLE,
      STATS,
    ])) {
      if (isDead(world, entity) && isDecayed(world, entity)) {
        // disable any focus
        setNeedle(world, undefined, entity);
        setHighlight(world, undefined, undefined, undefined, entity);

        // close popups
        if (entity[PLAYER].popup) {
          closePopup(world, entity, world.assertById(entity[PLAYER].popup));
        }

        const vessel = world.getEntityByIdAndComponents(entity[PLAYER].mount, [
          "MOUNTABLE", POSITION, MOVABLE,
        ]);
        if (vessel) unmountVessel(world, entity, vessel);

        const defaultVision =
          entity[LIGHT].visibility === defaultLight.visibility &&
          entity[LIGHT].brightness === defaultLight.brightness;

        // create tombstone and play RIP animation
        const tombstonePosition = getBurning(world, entity[POSITION])
          ? findAdjacentDroppable(world, entity[POSITION])
          : copy(entity[POSITION]);
        const tombstoneEntity = entities.createTombstone(world, {
          [FOG]: { visibility: "visible", type: "object" },
          [LAYER]: { structure: entity[LAYER].structure },
          [POSITION]: copy(tombstonePosition),
          [RENDERABLE]: { generation: 0 },
          [REVIVABLE]: { available: false },
          [SEQUENCABLE]: { states: {} },
          [SPRITE]: tombstone1,
          [SWIMMABLE]: { swimming: false },
          [TOOLTIP]: { dialogs: [], nextDialog: -1, persistent: false },
        });
        createSequence<"perish", PerishSequence>(
          world,
          tombstoneEntity,
          "perish",
          "tragicDeath",
          { fast: defaultVision }
        );
        registerEntity(world, tombstoneEntity);

        const equipment = { ...entity[EQUIPPABLE] };
        const equipped = new Set(Object.values(equipment));
        const belongings = entity[INVENTORY].items.filter(id => !equipped.has(id));
        const carried = entity[INVENTORY].items.filter(id => equipped.has(id));
        if (belongings.length) {
          const position = findAdjacentDroppable(world, tombstonePosition, MAX_DROP_RADIUS, false);
          const chest = createChest(world, "woodChest", position, []);
          writing(chest)[SPRITE] = spriteRef(graveChest);
          writing(chest[FOG]).visibility = "visible";
          writing(chest[LAYER]).structure = entity[LAYER].structure;
          writing(chest[INVENTORY]).items = belongings;
          const chestId = world.getEntityId(chest);
          for (const id of belongings) {
            const { ITEM: item } = world.assertByIdAndComponents(id, [ITEM]);
            writing(item);
            item.carrier = chestId;
            item.bound = false;
          }
          registerEntity(world, chest);
        }
        writing(entity[INVENTORY]).items = [];
        writing(entity);
        entity[EQUIPPABLE] = {};

        // create halo and reduce vision radius
        const frameId = world.getEntityId(
          entities.createFrame(world, {
            [REFERENCE]: {
              tick: getHasteInterval(world, 0),
              delta: 0,
              suspended: true,
              suspensionCounter: -1,
            },
            [RENDERABLE]: { generation: 0 },
          })
        );

        const haloEntity = entities.createHalo(world, {
          [ACTIONABLE]: {
            spellTriggered: false,
            skillTriggered: false,
            interactTriggered: false,
            toolEquipped: false,
          },
          [BELONGABLE]: { faction: entity[BELONGABLE].faction },
          [BUMPABLE]: { generation: 0 },
          [EQUIPPABLE]: {},
          [INVENTORY]: { items: carried },
          [LAYER]: { structure: entity[LAYER].structure },
          [LIGHT]: { ...entity[SPAWNABLE].light },
          [MOVABLE]: {
            orientations: [],
            reference: frameId,
            spring: {
              mass: 5,
              friction: 100,
              tension: 200,
            },
            lastInteraction: 0,
            flying: false,
            swimming: false,
          },
          [PLAYER]: {
            accountId: entity[PLAYER].accountId,
            unlockedClasses: entity[PLAYER].unlockedClasses,
            unlockedLevels: entity[PLAYER].unlockedLevels,
            visitedLevels: entity[PLAYER].visitedLevels,
            explored: entity[PLAYER].explored,
            username: entity[PLAYER].username,
            admin: entity[PLAYER].admin,
            questDrops: entity[PLAYER].questDrops,
            completedQuests: entity[PLAYER].completedQuests,
            connected: entity[PLAYER].connected,
            interface: entity[PLAYER].interface,
            ghost: true,
            receivedStats: { ...emptyReceivedStats },
            defeatedUnits: entity[PLAYER].defeatedUnits,
            kills: entity[PLAYER].kills,
            deaths: entity[PLAYER].deaths + 1,
            quickItems: entity[PLAYER].quickItems,
            chatHistory: entity[PLAYER].chatHistory,
          },
          [POSITION]: copy(tombstonePosition),
          [RENDERABLE]: { generation: 0 },
          [SEQUENCABLE]: {
            states: {},
          },
          [SOUL]: {
            stats: {
              level: entity[STATS].level,
              maxHp: entity[STATS].maxHp,
              maxMp: entity[STATS].maxMp,
              maxXp: entity[STATS].maxXp,
            },
            equipment,
            ready: false,
            tombstoneId: world.getEntityId(tombstoneEntity),
          },
          [SPAWNABLE]: {
            classKey: entity[SPAWNABLE].classKey,
            hairColor: entity[SPAWNABLE].hairColor,
            position: copy(entity[SPAWNABLE].position),
            light: { ...entity[SPAWNABLE].light },
            viewable: { ...entity[VIEWABLE] },
            quest: entity[SEQUENCABLE].states.quest,
          },
          [SPRITE]: none,
          [VIEWABLE]: {
            active: entity[VIEWABLE].active,
            priority: 10,
            spring: {
              mass: 1,
              friction: 30,
              tension: 200,
            },
          },
        });
        createSequence<"vision", VisionSequence>(
          world,
          haloEntity,
          "vision",
          "changeRadius",
          {
            light: { visibility: 1.5, brightness: 1.5, darkness: 0 },
            fast: defaultVision,
          }
        );
        const haloId = world.getEntityId(haloEntity);
        for (const id of carried)
          writing(world.assertByIdAndComponents(id, [ITEM])[ITEM]).carrier = haloId;
        transferPets(world, entity, haloEntity);
        registerEntity(world, haloEntity);
      }
    }

    // grant souls a new life
    for (const entity of world.getEntities([
      BELONGABLE,
      SEQUENCABLE,
      RENDERABLE,
      SOUL,
      LIGHT,
      POSITION,
      VIEWABLE,
      SPAWNABLE,
      EQUIPPABLE,
      INVENTORY,
      PLAYER,
    ])) {
      if (!isSoulReady(world, entity)) continue;

      // spawn new hero
      const heroEntity = createHero(world, entity);
      transferPets(world, entity, heroEntity);

      const heroId = world.getEntityId(heroEntity);
      writing(heroEntity)[EQUIPPABLE] = entity[SOUL].equipment ?? entity[EQUIPPABLE];
      writing(heroEntity[INVENTORY]).items = entity[INVENTORY].items;
      writing(entity[INVENTORY]).items = [];
      writing(entity);
      entity[EQUIPPABLE] = {};
      for (const id of heroEntity[INVENTORY].items)
        writing(world.assertByIdAndComponents(id, [ITEM])[ITEM]).carrier = heroId;
      rememberEquipmentLimits(heroEntity, getEntityEquipmentStats(world, heroEntity));

      const compass = world.getEntityByIdAndComponents(heroEntity[EQUIPPABLE].compass, [TRACKABLE]);
      const spawn = getIdentifier(world, "spawn");
      if (compass && spawn) writing(compass[TRACKABLE]).target = world.getEntityId(spawn);

      // set waypoint quest to tombstone
      const tombstoneEntity = world.getEntityById(entity[SOUL].tombstoneId);
      if (tombstoneEntity) {
        questSequence(world, heroEntity, "tombstoneQuest", {}, tombstoneEntity);
      }

      registerEntity(world, heroEntity);

      // dispose soul
      writing(entity[SOUL]).ready = false;
      disposeEntity(world, entity);
    }
  };

  return { onUpdate };
}
