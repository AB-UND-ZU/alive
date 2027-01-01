import { getTutorialRoom } from "../../game/levels/tutorial/areas";
import { normalize } from "../../game/math/std";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Orientation } from "../components/orientable";
import type { AuraSequence, SlashSequence, Message, SequenceState } from "../components/sequencable";
import type { Position } from "../components/position";
import { getRenderedPosition, setPredictedPosition } from "../motion";
import { previewLayers } from "../components/layer";
import { structureAt } from "../systems/enter";
import { isImmersible } from "../systems/immersion";
import { notifyPresentations, completedPresentations, getPresentations, presentationGenerations, previewSequences } from "../presentation";
import { disposeParticles } from "../systems/map";

export const refresh = (entity: TypedEntity) =>
  presentationGenerations.set(entity, (presentationGenerations.get(entity) || 0) + 1);

export const previewPosition = (world: World, entity: TypedEntity<"POSITION">, position?: Position) => {
  const from = getRenderedPosition(entity);
  const to = position ?? entity.POSITION;
  setPredictedPosition(entity, position);
  if (entity.PLAYER && entity.LAYER && world.getEntityId(entity) === world.metadata.localPlayerId) {
    if (position) previewLayers.set(entity, { structure: structureAt(world, entity, position) });
    else previewLayers.delete(entity);
  }
  if (entity.PLAYER?.interface?.camera && world.getEntityId(entity) === world.metadata.localPlayerId &&
      world.metadata.gameEntity.LEVEL.name === "LEVEL_TUTORIAL") {
    const camera = world.getEntityById(entity.PLAYER.interface.camera);
    const size = world.metadata.gameEntity.LEVEL.size;
    const room = position && getTutorialRoom(position, size, entity.POSITION);
    if (camera) setPredictedPosition(camera, room && {
      x: normalize(room.offsetX, size),
      y: normalize(room.offsetY, size),
    });
  }
  if (!from || !to || (from.x === to.x && from.y === to.y)) return;
  // A local step changes the fog boundary even on uninterrupted dry land.
  if ((entity.PLAYER && world.getEntityId(entity) === world.metadata.localPlayerId) ||
      ((entity.SWIMMABLE || entity.SHADOWABLE) && isImmersible(world, from) !== isImmersible(world, to)))
    notifyPresentations(world);
};

export const createTurnPreview = (world: World) => {
  const local = getPresentations(world);
  const start = <A>(entity: TypedEntity, key: string, name: SequenceState<A>["name"], args: A, elapsed = 0) => {
    const id = world.getEntityId(entity);
    const states = local.get(id) || {};
    const state: SequenceState<A> = { name, args, reference: id, particles: {}, elapsed };
    if (states[key]) disposeParticles(world, states[key]);
    states[key] = state;
    local.set(id, states);
    previewSequences.add(state);
    return state;
  };

  const settle = (accepted: boolean) => {
    const adopt = (entity: TypedEntity, key: string, state: SequenceState<{}>, playing?: SequenceState<unknown>) => {
      const states = local.get(world.getEntityId(entity));
      if (states?.[key] !== state) return;
      if (accepted && playing?.name === state.name) {
        state.reference = playing.reference;
        state.started = playing.started;
      } else {
        disposeParticles(world, state);
        delete states[key];
      }
      refresh(entity);
    };
    return adopt;
  };

  // Contact precedes the sequence update, so the first frame ends on the
  // committed turn. Match that turn even for repeated casts in one direction.
  const settleCast = (caster: TypedEntity, key: string, state: SequenceState<AuraSequence | SlashSequence>,
    facing: Orientation, accepted: boolean, tick?: number) => {
    const id = world.getEntityId(caster);
    const source = local.get(id);
    if (getPresentations(world) !== local || (source?.[key] !== state && tick === undefined)) return;
    const type = state.name === "chargeSpear" ? "slash" : "aura";
    const effect = accepted && world.getEntities(["CASTABLE", "SEQUENCABLE", "ORIENTABLE"]).find(entity => {
      const live = entity.SEQUENCABLE.states[type];
      return entity.CASTABLE.caster === id && entity.ORIENTABLE.facing === facing &&
        live?.name === state.name && (tick === undefined ||
          live.commit === undefined || live.commit === tick) &&
        live.args.material === state.args.material &&
        live.args.element === state.args.element && !local.get(world.getEntityId(entity))?.[type];
    });
    const live = effect && effect.SEQUENCABLE.states[type];
    if (!effect || !live) return settle(false)(caster, key, state);
    // A newer attack has already replaced this preview and retired its particles.
    // Mark the matching host effect as played so it cannot start a second time.
    if (source?.[key] === state) delete source[key];
    else completedPresentations.add(state);
    const effectId = world.getEntityId(effect);
    state.reference = live.reference;
    state.started = live.started;
    if ("castable" in state.args) state.args.castable = effectId;
    local.set(effectId, { ...local.get(effectId), [type]: state });
    refresh(caster);
  };

  const announce = (target: TypedEntity, line: Message, waitForReceipt = false) => {
    // A snapshot can retire a spent queue while a new line awaits confirmation.
    const previous = local.get(world.getEntityId(target))?.message;
    const message = previous?.args.messages.length ? previous : start(target, "message", "transientMessage", {
      messages: [] as Message[], index: 0, lastMessage: 0, received: 0,
    });
    // The host stacks simultaneous messages on the same side of the actor.
    line.orientation = message.args.messages[0]?.orientation ?? line.orientation;
    const due = line.delay + message.elapsed;
    // Reserve the line alongside its flight. A matching host message
    // releases it, even when the reply arrives after its original cue.
    line.delay = waitForReceipt ? Infinity : due;
    message.args.messages.push(line);
    return (accepted: boolean) => {
      const messages = target.SEQUENCABLE?.states.message;
      // Another player can hit the same target before our turn is processed.
      const echo = accepted ? messages?.args.messages.find(entry =>
        entry.stack !== undefined && entry.stack >= message.args.received &&
        entry.line.length === line.line.length &&
        entry.line.every((sprite, i) => sprite.id === line.line[i].id)
      )?.stack : undefined;
      if (echo !== undefined && messages) {
        if (waitForReceipt) line.delay = Math.max(due, message.elapsed);
        message.reference = messages.reference;
        message.started = messages.started;
        for (const { stack, ...other } of messages.args.messages) {
          if (stack !== undefined && stack >= message.args.received && stack < echo)
            message.args.messages.push(other);
        }
        message.args.received = echo + 1;
      } else {
        message.args.messages = message.args.messages.filter((entry: Message) => entry !== line);
        if (line.stack !== undefined)
          for (const [key, id] of Object.entries(message.particles)) {
            if (!key.startsWith(`char-${line.stack}-`)) continue;
            const particle = world.getEntityById(id);
            if (particle) world.removeEntity(particle, false);
            delete message.particles[key];
          }
        if (!message.args.messages.length) settle(false)(target, "message", message);
      }
    };
  };
  return { local, start, settle, settleCast, announce };
};
