import { writing } from "../changes";
import { requireComponent, TypedEntity } from "../entities";
import { World } from "../ecs";
import { systemsFrame } from "../../renderers/interface/clock";
import { POSITION } from "../components/position";
import { RENDERABLE } from "../components/renderable";
import {
  add,
  combine,
  copy,
} from "../../game/math/std";
import { choice, random, decisions } from "../decisions";
import { play } from "../../game/sound";
import { REFERENCE } from "../components/reference";
import { MOVABLE } from "../components/movable";
import { disposeEntity, getCell, registerEntity } from "./map";
import {
  ORIENTABLE,
  Orientation,
  orientationPoints,
} from "../components/orientable";
import { SEQUENCABLE } from "../components/sequencable";
import { entities } from "..";
import { Layer, Sprite, SpriteRef, SPRITE } from "../components/sprite";
import { INVENTORY } from "../components/inventory";
import { BELONGABLE } from "../components/belongable";
import { isWalkable } from "./movement";
import { STATS } from "../components/stats";
import { ATTACKABLE } from "../components/attackable";
import { Homing, HOMING } from "../components/homing";
import { getOpaque } from "./enter";
import { Castable, CASTABLE, getEmptyCastable } from "../components/castable";
import { EXERTABLE } from "../components/exertable";
import { FOG } from "../components/fog";
import { iterations } from "../../game/math/tracing";
import { LEVEL } from "../components/level";
import { BURNABLE } from "../components/burnable";
import { DROPPABLE } from "../components/droppable";
import { setIdentifier } from "../utils";
import { createCell } from "../../bindings/creation";
import { relativeOrientations } from "../../game/math/path";
import { SHOOTABLE } from "../components/shootable";
import { IDENTIFIABLE } from "../components/identifiable";
import { BEHAVIOUR } from "../components/behaviour";
import { namedSprite, spriteRef } from "../../game/assets/spriteIds";
import { disc, homing, summon } from "../../game/assets/templates/particles";
import { attemptBubbleAbsorb } from "./magic";
import { getRoot, isDead } from "./damage";
import { noteEffect } from "../effectEvents";
import { rerenderEntity } from "./renderer";
import { HARVESTABLE } from "../components/harvestable";
import { BUMPABLE } from "../components/bumpable";
import { generateUnitData } from "../../game/balancing/units";

export const decayHoming = (world: World, entity: TypedEntity<"HOMING">) => {
  writing(entity[HOMING]).decayedGeneration =
    world.metadata.gameEntity[RENDERABLE].generation;
  writing(requireComponent(entity, MOVABLE)).orientations = [];
  rerenderEntity(world, entity);
};

export const isHomingActive = (world: World, entity: TypedEntity<"HOMING">) =>
  entity[HOMING].decayedGeneration === undefined;

export const isHomingDisposable = (world: World, entity: TypedEntity<"HOMING">) =>
  world.metadata.gameEntity[RENDERABLE].generation >
  (entity[HOMING].decayedGeneration ?? Infinity);

const discConfig: Record<
  Homing["type"],
  { sprite: Sprite; orbit?: boolean } & Partial<Castable>
> = {
  fireDisc: { sprite: disc.default.fire, magic: 1, burn: 2 },
  fireOrbit: {
    sprite: disc.default.fire,
    magic: 1,
    burn: 2,
    orbit: true,
  },
  healDisc: { sprite: disc.default.earth, heal: 8 },
  wormTower: { sprite: summon.default.fire, magic: 1, burn: 2, retrigger: 2 },
  oakTower: { sprite: summon.iron.default, magic: 2, retrigger: 2 },
  oakHedge: { sprite: homing.default.earth, forceAffecting: true },
  giantBlock: { sprite: summon.iron.default },
  giantFreeze: { sprite: homing.diamond.default, magic: 2, freeze: 1 },
  oakLily: { sprite: summon.default.earth, magic: 2, retrigger: 2 },
  ilexTulip: { sprite: summon.default.earth, magic: 1, retrigger: 2 },
  ironDisc: { sprite: disc.iron.default, magic: 1 },
  goldDisc: { sprite: disc.gold.default, magic: 2 },
  rubyDisc: { sprite: disc.ruby.default, magic: 2, knock: 1 },
  ironOrbit: { sprite: disc.iron.default, magic: 1, orbit: true },
};

export const isHomingOrbit = (type: Homing["type"]) => !!discConfig[type].orbit;

const homingBlink = new Map<Homing["type"], [SpriteRef, SpriteRef]>();
for (const [type, sprite] of [
  ["oakHedge", homing.default.earth],
  ["giantFreeze", homing.diamond.default],
  ["goldDisc", homing.gold.default],
] as const) {
  const frame = (visible: boolean) => {
    const dot = (layers: Layer[]) => visible
      ? layers.some(layer => layer.char === "∙") ? layers : [...layers, { char: "∙", color: sprite.layers[0].color }]
      : layers.filter(layer => layer.char !== "∙");
    return spriteRef(namedSprite(`${sprite.id}_${visible ? "blink_on" : "blink_off"}`, {
      ...sprite,
      layers: dot(sprite.layers),
      facing: Object.fromEntries(Object.entries(sprite.facing!).map(([facing, layers]) => [facing, dot(layers)])),
    }));
  };
  homingBlink.set(type, [frame(true), frame(false)]);
}

export const homingSprite = (type: Homing["type"], targeted: boolean, time: number) =>
  (targeted && homingBlink.get(type)?.[Math.floor(time / 200) % 2]) || spriteRef(discConfig[type].sprite);

const HOMING_TTL = 30;

export const shootHoming = (
  world: World,
  caster: TypedEntity,
  homingData: Omit<Homing, "generation">,
  origin = requireComponent(caster, POSITION),
  audible = true
) => {
  const size = world.metadata.gameEntity[LEVEL].size;
  const { sprite, orbit, ...castable } = discConfig[homingData.type];
  const discEntity = entities.createHoming(world, {
    [BELONGABLE]: { faction: "wild" },
    [CASTABLE]: {
      ...getEmptyCastable(world, caster),
      ...castable,
    },
    [EXERTABLE]: { castable: -1 },
    [HOMING]: {
      ttl: homingData.ttl || HOMING_TTL,
      generation: world.metadata.gameEntity[RENDERABLE].generation,
      ...homingData,
      positions: homingData.positions.map((position) =>
        combine(size, position)
      ),
    },
    [FOG]: { type: "float", visibility: "hidden" },
    [MOVABLE]: {
      orientations: [],
      reference: world.getEntityId(world.metadata.gameEntity),
      lastInteraction: 0,
      // Finish the leg even on the shorter of two alternating fixed-step turns.
      spring: { duration: Math.floor(world.metadata.gameEntity[REFERENCE].tick / systemsFrame) * systemsFrame },
      flying: true,
      swimming: false,
    },
    [ORIENTABLE]: {},
    [POSITION]: copy(origin),
    [RENDERABLE]: { generation: 0 },
    [SPRITE]: homingSprite(homingData.type, homingData.target !== undefined, world.metadata.elapsed),
  });
  writing(discEntity[EXERTABLE]).castable = world.getEntityId(discEntity);
  registerEntity(world, discEntity);
  noteEffect(world, "launch", world.getEntityId(caster), origin);

  if (audible) play(world, discEntity, "disc", { actor: caster });

  return discEntity;
};

export default function setupHoming(world: World) {
  let referenceGenerations = -1;
  let lastBlink = -1;
  const entityReferences: Record<string, number> = {};

  const onUpdate = (delta: number) => {
    const blink = Math.floor(world.metadata.elapsed / 200) % 2;
    if (lastBlink !== blink) {
      lastBlink = blink;
      for (const shot of world.getEntities([HOMING, SPRITE, RENDERABLE])) {
        if (shot[HOMING].target === undefined) continue;
        const sprite = homingBlink.get(shot[HOMING].type)?.[blink];
        if (!sprite || shot[SPRITE].id === sprite.id || !isHomingActive(world, shot)) continue;
        writing(shot)[SPRITE] = sprite;
        rerenderEntity(world, shot);
        if (blink === 0) play(world, shot, "homing");
      }
    }

    const generation = world
      .getEntities([RENDERABLE, REFERENCE])
      .reduce((total, entity) => entity[RENDERABLE].generation + total, 0);

    if (referenceGenerations === generation) return;

    const size = world.metadata.gameEntity[LEVEL].size;
    const worldGeneration = world.metadata.gameEntity[RENDERABLE].generation;
    referenceGenerations = generation;

    // handle disc hits and timeouts
    for (const entity of world.getEntities([CASTABLE, HOMING, POSITION])) {
      if (!isHomingActive(world, entity)) continue;

      // stop if caster dies
      const casterEntity = world.getEntityById(entity[CASTABLE].caster);

      if (!casterEntity || isDead(world, casterEntity)) {
        decayHoming(world, entity);
        continue;
      }

      // register disc hits
      const affectedId = Object.keys(entity[CASTABLE].affected)[0];
      const hasAffected = !!world.getEntityById(parseInt(affectedId));

      // register waypoint reaches
      const nextPosition = entity[HOMING].positions[0];
      const destination = entity[HOMING].positions.length === 1;
      const reached =
        nextPosition &&
        entity[POSITION].x === nextPosition.x &&
        entity[POSITION].y === nextPosition.y;

      // register timeouts
      const timeout =
        entity[HOMING].ttl &&
        worldGeneration - entity[HOMING].generation > entity[HOMING].ttl;

      if (!hasAffected && !reached && !timeout) continue;

      if (
        reached &&
        !destination &&
        !(hasAffected && !entity[CASTABLE].retrigger)
      ) {
        const reachedPosition = writing(entity[HOMING].positions).shift();

        if (isHomingOrbit(entity[HOMING].type) && reachedPosition) {
          writing(entity[HOMING].positions).push(reachedPosition);
        }

        continue;
      } else if (
        !timeout &&
        !(reached && entity[HOMING].type === "wormTower") &&
        !(hasAffected && !entity[CASTABLE].retrigger)
      ) {
        // remain only without TTL and retriggering discs
        continue;
      }

      decayHoming(world, entity);
    }

    // handle disc effects
    for (const entity of decisions(world, world.getEntities([CASTABLE, HOMING, POSITION]), "homing")) {
      if (!isHomingDisposable(world, entity)) continue;

      const affectedId = Object.keys(entity[CASTABLE].affected)[0];
      const affectedEntity = world.getEntityById(parseInt(affectedId));

      // prevent if bubble is active
      let hasAffected = !!affectedEntity;

      if (affectedEntity && attemptBubbleAbsorb(world, affectedEntity)) {
        hasAffected = false;
      }

      const nextPosition = entity[HOMING].positions[0];
      const reached =
        nextPosition &&
        entity[POSITION].x === nextPosition.x &&
        entity[POSITION].y === nextPosition.y;

      if (entity[HOMING].type === "wormTower" && reached) {
        const boss = world.getEntityById(entity[CASTABLE].caster);
        if (!boss || isDead(world, boss)) continue;
        const created = createCell(
          world,
          copy(entity[POSITION]),
          "wormTower",
          "hidden"
        );
        for (const candidate of created.all)
          if (candidate[POSITION]) registerEntity(world, candidate);
        setIdentifier(world, created.cell, "worm:tower");
      } else if (entity[HOMING].type === "oakTower" && reached) {
        const caster = world.getEntityById(entity[CASTABLE].caster);
        if (!caster || isDead(world, getRoot(world, caster))) {
          disposeEntity(world, entity);
          continue;
        }
        const towerEntity = createCell(
          world,
          copy(entity[POSITION]),
          "oakTower",
          "hidden"
        ).cell;
        setIdentifier(world, towerEntity, "oak:tower");
      } else if (entity[HOMING].type === "oakLily" && reached) {
        // clear bushes
        const cell = getCell(world, entity[POSITION]);
        const bushEntity = Object.values(cell).find(
          (bush) => bush[IDENTIFIABLE]?.name === "oak:spawn"
        );

        if (bushEntity) {
          disposeEntity(world, bushEntity);
        }

        const cloverEntity = createCell(
          world,
          copy(entity[POSITION]),
          "oakLily",
          "hidden"
        ).cell;

        // offset clovers to prevent all moving at same time
        if (random(0, 1) === 0 && cloverEntity[BEHAVIOUR]) {
          writing(cloverEntity[BEHAVIOUR].patterns).shift();
        }
      } else if (entity[HOMING].type === "ilexTulip" && reached) {
        const caster = world.getEntityById(entity[CASTABLE].caster);
        if (caster && !isDead(world, getRoot(world, caster)))
          createCell(world, copy(entity[POSITION]), "ilexTulip", "hidden");
      } else if (entity[HOMING].type === "oakHedge" && hasAffected) {
        const targetEntity = world.getEntityByIdAndComponents(
          entity[HOMING].target,
          [POSITION]
        );

        if (targetEntity) {
          // surround target with bushes
          for (const iteration of iterations) {
            const side = combine(
              size,
              targetEntity[POSITION],
              iteration.direction
            );

            if (!isWalkable(world, side)) continue;

            const { sprite, stats, faction, scratch, harvestable } =
              generateUnitData(choice("oakHedge1", "oakHedge2"));
            const hedgeEntity = entities.createPlant(world, {
              [ATTACKABLE]: { scratchColor: scratch },
              [BELONGABLE]: { faction },
              [BUMPABLE]: { generation: 0 },
              [BURNABLE]: {
                burning: false,
                eternal: false,
                simmer: false,
                combusted: false,
                decayed: false,
              },
              [DROPPABLE]: { decayed: false },
              [FOG]: { visibility: "hidden", type: "object" },
              [HARVESTABLE]: harvestable,
              [INVENTORY]: { items: [] },
              [POSITION]: side,
              [RENDERABLE]: { generation: 0 },
              [SEQUENCABLE]: { states: {} },
              [SHOOTABLE]: { shots: 0 },
              [SPRITE]: sprite,
              [STATS]: stats,
            });
            registerEntity(world, hedgeEntity);
            setIdentifier(world, hedgeEntity, "oak:hedge");
          }
        }
      }
    }

    // orient discs
    for (const entity of world.getEntities([
      HOMING,
      MOVABLE,
      ORIENTABLE,
      POSITION,
    ])) {
      if (!isHomingActive(world, entity)) continue;

      // skip movements when appearing
      const entityId = world.getEntityId(entity);
      if (!(entityId in entityReferences)) continue;

      let orientation: Orientation | undefined;
      if (entity[HOMING].target) {
        const targetEntity = world.getEntityByIdAndComponents(
          entity[HOMING].target,
          [POSITION]
        );

        if (targetEntity) {
          orientation = relativeOrientations(
            world,
            entity[POSITION],
            targetEntity[POSITION]
          )[0];
        }
      } else if (entity[HOMING].positions.length > 0) {
        orientation = relativeOrientations(
          world,
          entity[POSITION],
          entity[HOMING].positions[0]
        )[0];
      }

      if (!orientation) {
        decayHoming(world, entity);
        writing(entity[MOVABLE]).orientations = [];
        continue;
      }

      if (entity[HOMING].target === undefined) writing(entity[ORIENTABLE]).facing = orientation;
      writing(entity[MOVABLE]).orientations = [orientation];
    }

    // dispose disc when hitting wall
    for (const entity of world.getEntities([
      HOMING,
      MOVABLE,
      ORIENTABLE,
      POSITION,
    ])) {
      if (!isHomingActive(world, entity)) continue;

      const entityId = world.getEntityId(entity);
      const movableReference = world.assertByIdAndComponents(
        entity[MOVABLE].reference,
        [REFERENCE, RENDERABLE]
      );
      const entityReference = movableReference[RENDERABLE].generation;

      // skip if reference frame is unchanged
      if (entityReferences[entityId] === entityReference) continue;

      entityReferences[entityId] = entityReference;

      const facing = entity[MOVABLE].orientations[0];
      if (!facing) continue;

      const delta = orientationPoints[facing];
      const target = add(entity[POSITION], delta);

      if (getOpaque(world, target)) {
        decayHoming(world, entity);
        continue;
      }
      // A local publication interval can straddle two world turns.
      if (entity[HOMING].type === "goldDisc" || entity[HOMING].type === "ironDisc" || entity[HOMING].type === "ironOrbit")
        noteEffect(world, "launch", entityId, target);
    }

    // dispose decayed shots
    const selectedHoming = [...world.getEntities([CASTABLE, HOMING, POSITION])];
    for (const entity of selectedHoming) {
      if (!isHomingDisposable(world, entity)) continue;

      const entityId = world.getEntityId(entity);
      noteEffect(world, "impact", entityId, entity[POSITION]);
      disposeEntity(world, entity);
      delete entityReferences[entityId];
    }
  };

  return { onUpdate };
}
