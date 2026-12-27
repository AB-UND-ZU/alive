import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Message, SequenceState } from "../components/sequencable";
import { getPresentations, presentationGenerations, previewSequences } from "../presentation";
import { disposeParticles } from "../systems/map";

export const refresh = (entity: TypedEntity) =>
  presentationGenerations.set(entity, (presentationGenerations.get(entity) || 0) + 1);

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

  const announce = (target: TypedEntity, line: Message) => {
    // A snapshot can retire a spent queue while a new line awaits confirmation.
    const previous = local.get(world.getEntityId(target))?.message;
    const message = previous?.args.messages.length ? previous : start(target, "message", "transientMessage", {
      messages: [] as Message[], index: 0, lastMessage: 0, received: 0,
    });
    // The host stacks simultaneous messages on the same side of the actor.
    line.orientation = message.args.messages[0]?.orientation ?? line.orientation;
    line.delay += message.elapsed;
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
  return { local, start, settle, announce };
};
