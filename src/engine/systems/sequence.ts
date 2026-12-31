import { customSprite, spriteRef } from "../../game/assets/spriteIds";
import { presentationNames, presentations } from "../presentation";
import { soundSource, withSoundSource } from "../../game/sound/events";
import { popupArgs } from "./popup";
import { PLAYER } from "../components/player";
import { POPUP } from "../components/popup";
import { RENDERABLE } from "../components/renderable";
import { World } from "../ecs";
import {
  Sequence,
  Sequencable,
  SEQUENCABLE,
  SEQUENCABLE_ACTIVE,
  SequenceState,
  CollectSequence,
  WeatherSequence,
  SpellSequence,
  SlashSequence,
} from "../components/sequencable";
import { REFERENCE } from "../components/reference";
import * as sequences from "../../game/assets/sequences";
import { rerenderEntity } from "./renderer";
import { hasComponent, requireComponent, TypedEntity } from "../entities";
import { disposeEntity, disposeFrame, disposeParticles, disposeSequence, removeSequenceState } from "./map";
import { entities } from "..";
import { getMotion, sampleMotion } from "../motion";
import { pendingPickups } from "../presentation";
import { LOOTABLE } from "../components/lootable";
import { PARTICLE } from "../components/particle";
import { lootHeight, particleHeight } from "../../renderers/interface/segments";
import { SPRITE } from "../components/sprite";
import { shotHit } from "../../game/assets/sprites";
import { colors } from "../../game/assets/colors";
import { createText } from "../../game/assets/ui";
import { createRng } from "../../game/math/rng";
import { add, choice, normalize } from "../../game/math/std";
import { Position } from "../components/position";
import { Orientation, orientationPoints } from "../components/orientable";
import { SHOOTABLE } from "../components/shootable";

export const hitScratchDuration = 150;
const scratchChars = [..."',.`·∙"];

export function createScratchParticle(
  world: World, origin: Position, delta: Position, color: string, duration: number, seed?: number
) {
  const position = add(origin, delta);
  const char = seed === undefined ? choice(...scratchChars) :
    scratchChars[Math.floor(createRng(seed)() * scratchChars.length)];
  return entities.createParticle(world, {
    [PARTICLE]: {
      offsetX: position.x, offsetY: position.y, offsetZ: particleHeight,
      animatedOrigin: origin, duration,
    },
    [RENDERABLE]: { generation: 1 },
    [SPRITE]: createText(char, color)[0],
  });
}

export type Scratches = Record<string, { offset: Position; side: Orientation; color: string; end: number }>;

export function updateScratches(world: World, state: SequenceState<{ scratches: Scratches }>) {
  const { scratches } = state.args;
  let updated = false;
  if (!world.metadata.presentation)
    for (const [name, scratch] of Object.entries(scratches))
      if (scratch.end <= state.elapsed) delete scratches[name];
  if (!world.metadata.headless) {
    for (const [name, id] of Object.entries(state.particles)) {
      if (scratches[name]?.end > state.elapsed) continue;
      disposeEntity(world, world.assertById(id));
      delete state.particles[name];
      updated = true;
    }
    for (const [name, { offset, side, color, end }] of Object.entries(scratches)) {
      if (state.particles[name] || end <= state.elapsed) continue;
      const part = createScratchParticle(world, offset, orientationPoints[side], color, end - state.elapsed);
      state.particles[name] = world.getEntityId(part);
      updated = true;
    }
  }
  return updated;
}

export const artilleryImpact = {
  range: 2,
  duration: 2,
  bounds: Object.fromEntries(
    [-1, 0, 1].flatMap(x => [-1, 0, 1].map(y => [`${x},${y}`, true]))
  ),
};

export function drawArtilleryTrail(
  world: World, particles: SequenceState<unknown>["particles"], offset: Position, rising: boolean,
  color = colors.red
) {
  for (let line = 0; line < 3; line++) {
    const shot = entities.createFibre(world, {
      ORIENTABLE: { facing: line === 1 ? "up" : undefined },
      PARTICLE: {
        offsetX: offset.x, offsetY: offset.y - (rising ? 9 : 0) - line, offsetZ: particleHeight,
        animatedOrigin: { x: offset.x, y: offset.y - (rising ? 0 : 9) - line },
        duration: world.metadata.gameEntity.REFERENCE.tick * (rising ? 1 : 2),
      },
      RENDERABLE: { generation: 1 },
      SPRITE: customSprite({
        name: "", layers: [{ char: "│", color }],
        facing: { up: [{ char: "║", color }] },
      }),
    });
    particles[`artillery${line}`] = world.getEntityId(shot);
  }
}

export const getSequences: (
  world: World,
  entity: TypedEntity
) => SequenceState<unknown>[] = (world, entity) =>
  Object.values({
    ...(entity[SEQUENCABLE]?.states || {}),
    ...(presentations.get(world)?.get(world.getEntityId(entity)) || {}),
  });

const shotParticle: ReturnType<typeof entities.createParticle> = {
  [PARTICLE]: {
    offsetX: 0,
    offsetY: 0,
    offsetZ: lootHeight,
  },
  [RENDERABLE]: { generation: 0 },
  [SPRITE]: spriteRef(shotHit),
};

// These effects form one shape around the cast. A visible launch shows the
// whole shape, even when its far end extends past the viewer's light.
const fullCasts = new Set<SequenceState<unknown>["name"]>([
  "castBeam1", "castWave1", "castBolt1", "castDash", "chargeSpear", "chargeSlash",
]);

const clipsCast = (world: World, entity: TypedEntity, name: SequenceState<unknown>["name"]) => {
  if (!entity.CASTABLE || !entity.POSITION) return false;
  if (!fullCasts.has(name)) return true;
  return entity.CASTABLE.caster !== world.metadata.localPlayerId &&
    !world.metadata.visibleCells.has(entity.POSITION.x * world.metadata.gameEntity.LEVEL.size + entity.POSITION.y);
};

const inSight = (world: World, origin: Position, x: number, y: number) => {
  const size = world.metadata.gameEntity.LEVEL.size;
  return world.metadata.visibleCells.has(
    normalize(origin.x + Math.round(x), size) * size + normalize(origin.y + Math.round(y), size)
  );
};

// Motion advances between sequence updates. Invalidate the cached stack only
// when a particle from an unseen source crosses the viewer's sight boundary.
export const castSightChanged = (
  world: World, entity: TypedEntity, state: SequenceState<unknown>, delta: number
) => {
  if (!entity.POSITION || !fullCasts.has(state.name) || !clipsCast(world, entity, state.name)) return false;
  for (const id of Object.values(state.particles)) {
    const particle = world.getEntityById(id);
    const motion = particle?.PARTICLE?.animatedOrigin && getMotion(particle);
    if (!motion) continue;
    const time = world.metadata.renderTime;
    const before = sampleMotion(motion, time - delta);
    const now = sampleMotion(motion, time);
    if (inSight(world, entity.POSITION, before.x, before.y) !== inSight(world, entity.POSITION, now.x, now.y))
      return true;
  }
  return false;
};

export const getParticles = (world: World, entity: TypedEntity) => {
  const particles: (typeof shotParticle)[] = [];
  const remote = world.metadata.network && !world.metadata.network.local;
  if (remote && entity.FOG && entity.FOG.visibility !== "visible" &&
      world.getEntityId(entity) !== world.metadata.localPlayerId &&
      !entity.SEQUENCABLE?.states.weather) return particles;
  for (const sequence of getSequences(world, entity)) {
    if (sequence.name === "displayPopup" && !entity[POPUP]?.active && presentations.has(world)) continue;
    // A local snapshot can land the item between presentation and paint.
    if (sequence.name === "itemCollect" && entity[LOOTABLE]) {
      const { drop, itemId, landed } = sequence.args as CollectSequence;
      if (drop && (landed || entity.INVENTORY?.items.includes(itemId) || pendingPickups.get(entity) === itemId)) continue;
    }
    const burst = sequence.name === "acquireXp";
    if (remote && burst && entity.POSITION &&
        !world.metadata.visibleCells.has(entity.POSITION.x * world.metadata.gameEntity.LEVEL.size + entity.POSITION.y))
      continue;
    const clip = remote && (burst || sequence.name === "hookCondition" || clipsCast(world, entity, sequence.name));
    for (const id of Object.values(sequence.particles)) {
      const particle = world.getEntityByIdAndComponents(id, [PARTICLE, RENDERABLE, SPRITE]);
      const owner = particle?.[PARTICLE]?.owner;
      if (!particle || (world.metadata.localPlayerId !== undefined && owner !== undefined &&
          owner !== world.metadata.localPlayerId)) continue;
      if (clip && entity.POSITION) {
        const { offsetX, offsetY, animatedOrigin } = particle[PARTICLE];
        const motion = animatedOrigin && (sequence.name === "castBlast" || fullCasts.has(sequence.name)) &&
          getMotion(particle);
        const point = motion ? sampleMotion(motion, world.metadata.renderTime) : undefined;
        if (!inSight(world, entity.POSITION, point?.x ?? offsetX, point?.y ?? offsetY)) continue;
      }
      particles.push(particle);
    }
  }
  if ((entity[SHOOTABLE]?.shots ?? 0) > 0) particles.push(shotParticle);
  return particles;
};

const SEQUENCE_DEBUG = false;

export const getSequence = <T extends keyof Sequencable["states"]>(
  world: World,
  entity: TypedEntity,
  type: T
): Sequencable["states"][T] =>
  (presentations.get(world)?.get(world.getEntityId(entity))?.[
    type
  ] as Sequencable["states"][T]) || entity[SEQUENCABLE]?.states[type];

const initialPresentationArgs = <A>(
  type: keyof Sequencable["states"],
  name: SequenceState<A>["name"],
  args: A
) => ({
  ...(args as object),
  ...(type === "interact" ? { generation: 0 } : {}),
  ...(type === "npc" || name === "totemAura" ? { memory: {} } : {}),
  ...(name !== "giantRingSpikes" && (args as SpellSequence)?.areas && { areas: [] }),
  ...(name === "giantMegaSpell" ? { memory: { ...(args as SpellSequence).memory } } : {}),
  ...(name === "chargeSlash" && (args as SlashSequence).sweep ? {
    sweep: (args as SlashSequence).sweep!.map(({ offset, sprite }) => ({ offset, sprite, areas: [] })),
  } : {}),
  ...(name === "tornadoSpin" ? { gusts: [], exertables: [] } : {}),
  ...(name === "chargeSlash" || name === "chargeSpear" ? { exertables: [] } : {}),
  ...(name === "weatherStorm" ? {
    drops: [],
    // Only confirmed landings are visible. The future target queue is private.
    ...((args as WeatherSequence).local && { local: { targets: [], perTick: 0 } }),
  } : {}),
} as A);

export const resumePresentations = (world: World) => {
  // Save files retain sequence progress, but the local clock restarts on load.
  // Older saves have only live arguments, including an already drawn popup.
  for (const entity of world.getEntities(["SEQUENCABLE_ACTIVE", "SEQUENCABLE"])) {
    const { states } = entity.SEQUENCABLE;
    for (const type of Object.keys(states) as (keyof Sequencable["states"])[]) {
      const state: SequenceState<unknown> = states[type]!;
      if (!presentationNames.has(state.name)) continue;
      if (state.started === undefined || world.metadata.elapsed === 0)
        state.started = world.metadata.elapsed - state.elapsed;
      state.initialArgs ??= type === "popup" && states.popup
        ? popupArgs(states.popup.args.transaction, states.popup.args.instant)
        : initialPresentationArgs(type, state.name, state.args);
    }
  }
};

export const createSequence = <T extends keyof Sequencable["states"], A>(
  world: World,
  entity: TypedEntity,
  type: T,
  name: SequenceState<A>["name"],
  args: A,
  sequenceEntity?: ReturnType<typeof entities.createFrame>
) => {
  if (SEQUENCE_DEBUG) console.info(Date.now(), `${name}: created`);

  if (!sequenceEntity) {
    sequenceEntity = entities.createFrame(world, {
      [REFERENCE]: {
        tick: -1,
        delta: 0,
        suspended: false,
        suspensionCounter: -1,
      },
      [RENDERABLE]: { generation: 1 },
    });
  }

  const states = requireComponent(entity, SEQUENCABLE).states;
  if (states[type]) {
    console.warn(
      `Aborting previous sequence "${type}" of following entity:`,
      entity
    );
    disposeSequence(world, entity, type);
  }

  (states[type] as SequenceState<A>) = {
    name,
    ...(presentationNames.has(name)
      ? {
          started: world.metadata.elapsed,
          initialArgs: initialPresentationArgs(type, name, args),
        }
      : {}),
    reference: world.getEntityId(sequenceEntity),
    elapsed: 0,
    args,
    particles: {},
  };
  if (!entity[SEQUENCABLE_ACTIVE]) world.addComponentToEntity(entity, SEQUENCABLE_ACTIVE, true);
};

export const replaceSequence: typeof createSequence = (
  world,
  entity,
  type,
  name,
  args,
  sequenceEntity
) => {
  if (getSequence(world, entity, type)) disposeSequence(world, entity, type);
  createSequence(world, entity, type, name, args, sequenceEntity);
};

export default function setupSequence(world: World) {
  const onUpdate = (delta: number) => {
    // frames created during this update have higher IDs and are kept
    const firstNewId = world.metadata.ecs.nextId;

    // to keep track of expired sequences, by frame and sequencable entity
    const sequenceFrames = new Map<number, Map<number, boolean>>();

    for (const entity of world.getMarkedEntities([SEQUENCABLE, RENDERABLE], SEQUENCABLE_ACTIVE)) {
      const sequencable = entity[SEQUENCABLE];

      const states = { ...sequencable.states };

      for (const sequenceName in states) {
        const sequenceType = sequenceName as keyof Sequencable["states"];
        const sequenceState = states[sequenceType]!;
        const sequenceEntity = world.assertByIdAndComponents(
          sequenceState.reference,
          [RENDERABLE]
        );
        // An effect created earlier in this update already spends its first
        // frame here. Effects created later start on the following update.
        if (sequenceState.elapsed === 0 && sequenceState.started === world.metadata.elapsed)
          sequenceState.started -= delta;
        sequenceState.elapsed += delta;
        const sequence = sequences[sequenceState.name] as Sequence<unknown>;
        const owner =
          sequenceType === "popup"
            ? entity[POPUP]?.owner
            : sequenceType === "interact"
            ? sequencable.states.interact?.args.owner
            : undefined;
        const source = soundSource(world, entity);
        source.owner =
          owner ??
          (sequenceType === "quest" && entity[PLAYER]
            ? world.getEntityId(entity)
            : undefined);
        const result = withSoundSource(source, () =>
          sequence(world, entity, sequenceState as any)
        );
        if (owner !== undefined || sequenceType === "focus") {
          for (const id of Object.values(sequenceState.particles)) {
            const particle = world.getEntityByIdAndComponents(id, [PARTICLE]);
            if (particle) particle[PARTICLE].owner = owner;
          }
        }

        // ignore newly added sequence frames
        if (
          sequenceState.reference < firstNewId &&
          hasComponent(sequenceEntity, REFERENCE)
        ) {
          let frameSequences = sequenceFrames.get(sequenceState.reference);
          if (!frameSequences) {
            frameSequences = new Map();
            sequenceFrames.set(sequenceState.reference, frameSequences);
          }
          frameSequences.set(world.getEntityId(entity), result.finished);
        }

        if (result.updated || result.finished) {
          if (SEQUENCE_DEBUG)
            console.info(
              Date.now(),
              `${sequenceState.name}: ${
                result.finished ? "finished" : "updated"
              }`
            );
          rerenderEntity(world, sequenceEntity);
        }

        if (result.finished) {
          disposeParticles(world, sequenceState);

          removeSequenceState(world, entity, sequenceType);
          entity[RENDERABLE].generation +=
            sequenceEntity[RENDERABLE].generation;
        }
      }
    }

    // delete finished sequence frames in ascending order
    const frameIds = [...sequenceFrames.keys()].sort((a, b) => a - b);
    for (const frameId of frameIds) {
      const frame = world.assertByIdAndComponents(frameId, [RENDERABLE]);
      const entitySequences = [...sequenceFrames.get(frameId)!.values()];

      if (entitySequences.every((finished) => finished)) {
        disposeFrame(world, frame);
      }
    }
  };

  return { onUpdate };
}
