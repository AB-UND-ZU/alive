import { customSprite, spriteRef } from "../../game/assets/spriteIds";
import { RENDERABLE } from "../components/renderable";
import { World } from "../ecs";
import {
  Sequence,
  Sequencable,
  SEQUENCABLE,
  SEQUENCABLE_ACTIVE,
  SequenceState,
} from "../components/sequencable";
import { REFERENCE } from "../components/reference";
import * as sequences from "../../game/assets/sequences";
import { rerenderEntity } from "./renderer";
import { hasComponent, requireComponent, TypedEntity } from "../entities";
import { disposeFrame, disposeParticles, disposeSequence, removeSequenceState } from "./map";
import { entities } from "..";
import { PARTICLE } from "../components/particle";
import { lootHeight, particleHeight } from "../../renderers/interface/segments";
import { SPRITE } from "../components/sprite";
import { shotHit } from "../../game/assets/sprites";
import { colors } from "../../game/assets/colors";
import { createText } from "../../game/assets/ui";
import { add, choice } from "../../game/math/std";
import { Position } from "../components/position";
import { SHOOTABLE } from "../components/shootable";

export const hitScratchDuration = 150;
const scratchChars = [..."',.`·∙"];

export function createScratchParticle(
  world: World, origin: Position, delta: Position, color: string, duration: number
) {
  const position = add(origin, delta);
  return entities.createParticle(world, {
    [PARTICLE]: {
      offsetX: position.x, offsetY: position.y, offsetZ: particleHeight,
      animatedOrigin: origin, duration,
    },
    [RENDERABLE]: { generation: 1 },
    [SPRITE]: createText(choice(...scratchChars), color)[0],
  });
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
  hasComponent(entity, SEQUENCABLE) ? Object.values(entity[SEQUENCABLE].states) : [];

const shotParticle: ReturnType<typeof entities.createParticle> = {
  [PARTICLE]: {
    offsetX: 0,
    offsetY: 0,
    offsetZ: lootHeight,
  },
  [RENDERABLE]: { generation: 0 },
  [SPRITE]: spriteRef(shotHit),
};

export const getParticles = (world: World, entity: TypedEntity) => {
  const particles: (typeof shotParticle)[] = [];
  const states = entity[SEQUENCABLE]?.states;
  for (const sequence of getSequences(world, entity)) {
    // An active prompt owns the icon, including the first frame after sync.
    if (states?.interact && sequence === states.discovery) continue;
    for (const id of Object.values(sequence.particles)) {
      const particle = world.getEntityById(id);
      if (particle) particles.push(particle);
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
): Sequencable["states"][T] => entity[SEQUENCABLE]?.states[type];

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
        const local =
          sequenceType === "dialog" ||
          sequenceType === "interact" ||
          (sequenceType === "message" && world.getEntityId(entity) === world.metadata.controlled);
        const sequenceState = states[sequenceType]!;
        // A peer's strike first becomes visible on receipt. Catching up the
        // world must not consume the swing or the target's impact animation.
        if (world.metadata.controller?.replaying) {
          const player = sequenceType === "marker"
            ? states.marker?.args.player
            : entity.PLAYER && (sequenceType === "melee" || sequenceState.name === "toolCondition")
            ? world.getEntityId(entity)
            : undefined;
          if (local || (player && player !== world.metadata.controlled)) continue;
        }
        const sequenceEntity = world.assertByIdAndComponents(
          sequenceState.reference,
          [RENDERABLE]
        );
        // A network step may span an entire turn before this effect was born.
        if (sequenceState.reference < world.metadata.firstStepId) sequenceState.elapsed += delta;
        const sequence = sequences[sequenceState.name] as Sequence<unknown>;
        if (world.metadata.multiplayer)
          world.metadata.reader = local ? world.metadata.controlled : entity.POPUP?.owner ?? entity.IDENTIFIABLE?.owner;
        const result = sequence(world, entity, sequenceState);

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
