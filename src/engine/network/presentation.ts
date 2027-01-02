import type {
  DialogSequence,
  Sequencable,
  SequenceState,
  DiscoverySequence,
  MessageSequence,
  SpellSequence,
  FlashSequence,
  WeatherSequence,
} from "../components/sequencable";
import type { Position } from "../components/position";
import type { TypedEntity } from "../entities";
import type { Frame } from "./protocol";
import { isRemote } from "../mode";
import { captureSounds } from "../../game/sound/events";
import type { World } from "../ecs";
import { SEQUENCABLE, SEQUENCABLE_ACTIVE, sharesWeatherDrops } from "../components/sequencable";
import {
  isPresentationSequence,
  getPresentations,
  completedPresentations as completed,
  notifyPresentations,
} from "../presentation";
import { rainDrops } from "../systems/water";
import { updateParticleMotions } from "../motion";
import { disposeParticles } from "../systems/map";
import { rerenderEntity } from "../systems/renderer";
import { RENDERABLE } from "../components/renderable";
import { PARTICLE } from "../components/particle";
import type { Sequence } from "../components/sequencable";
import * as sequences from "../../game/assets/sequences";

const localSounds = new Set(["toolCondition", "popupInteract", "chargeSlash", "artilleryWarning", "doorUnlock", "trapAura", "lightningFlash", "blockCondition", "zapCondition"]);

// Refresh confirmed inputs without resetting local animation progress.
const liveFields: Record<string, string[]> = {
  giantAscension: ["scratches"],
  giantDemolition: ["scratches"],
  wormRoom: ["artillery"],
  soulRespawn: ["origin", "pet", "inFlight"],
  unitLimbs: ["orientation", "offsets"],
  creatureVanish: ["limbs"],
  hookCondition: ["catching", "showBait", "tossed"],
  toolCondition: ["scratches"],
  tornadoSpin: ["radius", "amount", "inward"],
  trapAura: ["areas", "memory"],
  castBeam1: ["duration"],
  popupInteract: ["active"],
  fountainSplash: ["offset", "healingTurn"],
};

// A peer's entire contact animation can be shorter than a round trip.
// Remember starts as the ordered deltas arrive, even when several land
// before one paint. Long-running effects stay on the level clock.
const contacts = ["melee", "marker"] as const;
const received = new WeakMap<object, number>();
export type Contact = {
  id: number;
  arrival?: number;
  slot: typeof contacts[number];
  state: NonNullable<Sequencable["states"][typeof contacts[number]]>;
};

export type Arrivals = Map<number, {
  step?: { from: Position; to: Position; at: number }[];
  bump?: number;
}>;

export function collectChanges(
  previous: Frame, frame: Frame, queue: Contact[], arrivals: Arrivals, receivedAt?: number
) {
  const arrival = receivedAt === undefined ? undefined : Math.max(frame.t, receivedAt);
  for (const id of frame.edited?.keys ?? []) {
    const row = frame.rows.get(id) as TypedEntity;
    const before = previous.rows.get(id) as TypedEntity | undefined;
    if (!before) continue;
    if (row.POSITION !== before.POSITION ||
        row.BUMPABLE?.generation !== before.BUMPABLE?.generation) {
      const moves = arrivals.get(id) ?? {};
      if (row.POSITION && before.POSITION && row.POSITION !== before.POSITION)
        (moves.step ??= []).push({ from: before.POSITION, to: row.POSITION, at: arrival ?? frame.t });
      if (row.BUMPABLE?.generation !== before.BUMPABLE?.generation) moves.bump = arrival;
      arrivals.set(id, moves);
    }
    if (!row.SEQUENCABLE || row.SEQUENCABLE === before.SEQUENCABLE) continue;
    for (const slot of contacts) {
      const state = row.SEQUENCABLE.states[slot];
      if (state && state.reference !== before.SEQUENCABLE?.states[slot]?.reference)
        queue.push({ id, slot, state, arrival });
    }
  }
}

export function confirmContacts(world: World, queue: Contact[]) {
  const local = getPresentations(world);
  for (const { id, slot, state, arrival } of queue) {
    if (!world.getEntityById(id) || world.metadata.renderTime - (arrival ?? state.started ?? 0) > 500) continue;
    let states = local.get(id);
    if (!states) local.set(id, (states = {}));
    const predicted = states[slot];
    // An earlier acknowledgement must not displace the next swing.
    if (arrival !== undefined && predicted?.started !== undefined && arrival < predicted.started) continue;
    if (predicted && predicted.reference < 0 &&
        Math.abs((predicted.started ?? 0) - (state.started ?? 0)) < 180) {
      received.set(predicted, predicted.started ?? world.metadata.renderTime);
      predicted.reference = state.reference;
      predicted.started = state.started;
      continue;
    }
    if (predicted) disposeParticles(world, predicted);
    const effect = { ...state, args: { ...state.args }, particles: {}, elapsed: 0 };
    states[slot] = effect;
    received.set(effect, arrival ?? world.metadata.renderTime);
  }
}

function contactFinished(world: World, entity: TypedEntity, state: SequenceState<unknown>, start: number) {
  if (!entity.SEQUENCABLE || !entity.RENDERABLE ||
      (state.name === "swordAttack" && (!entity.EQUIPPABLE || !entity.MELEE))) return true;
  state.elapsed = world.metadata.renderTime - start;
  const draw = sequences[state.name] as Sequence<unknown>;
  return draw(world, world.assertComponents(entity, ["SEQUENCABLE", "RENDERABLE"]), state).finished;
}

/** Run only audited presentation callbacks; gameplay sequences never execute here. */
export const renderPresentations = (world: World, contact?: { start: number; target?: number; waiting: boolean }) => {
  // A correction can move a pending swing across a turn boundary. Keep the
  // first visible start until that command is settled or rejected.
  const predictedStart = (id: number, type: string) =>
    contact && ((type === "melee" && id === world.metadata.localPlayerId) ||
      (type === "marker" && id === contact.target)) ? contact.start : undefined;
  const local = getPresentations(world);
  const remoteMenu = isRemote(world) && world.metadata.gameEntity.LEVEL.name === "LEVEL_MENU";
  let updated = false;
  world.metadata.presentation = true;
  try {
    for (const [id, states] of local) {
      const entity = world.getEntityById(id);
      for (const [type, state] of Object.entries(states)) {
        if (type === "notice" && entity?.SEQUENCABLE && entity.RENDERABLE) {
          state.elapsed = world.metadata.renderTime - state.started!;
          const result = sequences.transientMessage(world, world.assertComponents(entity, [
            SEQUENCABLE, RENDERABLE,
          ]), state);
          if (result.updated) {
            rerenderEntity(world, entity);
            updated = true;
          }
          if (!result.finished) continue;
        }
        const playing =
          entity?.[SEQUENCABLE]?.states[
            type as keyof typeof entity.SEQUENCABLE.states
          ];
        if (playing && state.reference < 0 && playing.name === state.name &&
            Math.abs((playing.started ?? 0) - (state.started ?? 0)) < 180) {
          state.reference = playing.reference;
          state.started = playing.started;
        }
        const start = received.get(state) ?? (contact?.waiting ? predictedStart(id, type) : undefined);
        if (!playing && entity && start !== undefined && !completed.has(state) &&
            !contactFinished(world, entity, state, start)) continue;
        if (
          !playing ||
          !entity ||
          !isPresentationSequence(entity, playing) ||
          (playing.name === "displayPopup" && !entity.POPUP?.active) ||
          playing.name !== state.name ||
          playing.started !== state.started ||
          playing.reference !== state.reference
        ) {
          disposeParticles(world, state);
          delete states[type];
          if (entity?.[RENDERABLE]) rerenderEntity(world, entity);
          updated = true;
        }
      }
      if (!Object.keys(states).length) local.delete(id);
    }
    for (const entity of world.getMarkedEntities([SEQUENCABLE, RENDERABLE], SEQUENCABLE_ACTIVE)) {
      const id = world.getEntityId(entity);
      for (const [type, playing] of Object.entries(
        entity[SEQUENCABLE].states
      )) {
        if (!playing || !isPresentationSequence(entity, playing)) continue;
        if (playing.name === "menuNpc" && !remoteMenu) continue;
        if (playing.name === "pointerArrow" && id !== world.metadata.localPlayerId && entity.PLAYER) continue;
        if (
          playing.name === "displayPopup" &&
          (!entity.POPUP?.active ||
            entity.POPUP.owner !== world.metadata.localPlayerId)
        )
          continue;
        let states = local.get(id);
        if (!states) local.set(id, (states = {}));
        let state = states[type];
        if (!state)
          states[type] = state = {
            ...playing,
            args: {
              ...(playing.initialArgs ?? playing.args),
              ...(playing.name === "castWave1" || playing.name === "giantMegaSpell" ? { memory: { ...(playing.args as SpellSequence).memory } } : {}),
              ...(playing.name === "lightningFlash" && (playing.args as FlashSequence).blink
                ? { blink: { ...(playing.args as FlashSequence).blink } } : {}),
              ...(playing.name === "tornadoSpin" ? { gusts: [] } : {}),
              ...(playing.name === "menuNpc" ? { memory: {} } : {}),
              ...(playing.name === "transientMessage" ? { messages: [], index: 0, received: 0 } : {}),
              ...(playing.name === "weatherStorm" ? { drops: [], batches: undefined } : {}),
            },
            elapsed: 0,
            particles: {},
          };
        if (playing.name === "transientMessage") {
          // The host numbers the lines when queued, including delayed ones.
          const { messages, index } = playing.args as MessageSequence;
          if (index > state.args.received) {
            for (const { stack, ...line } of messages)
              if (stack !== undefined && stack >= state.args.received)
                state.args.messages.push(line);
            state.args.received = index;
          }
        }
        if (playing.name === "weatherStorm") {
          const weather = playing.args as WeatherSequence;
          state.args.position = weather.position;
          state.args.end = weather.end;
          if (weather.batches) {
            if (state.args.batches !== weather.batches) {
              state.args.batches = weather.batches;
              const size = world.metadata.gameEntity.LEVEL.size;
              state.args.drops = weather.batches.flatMap(batch => rainDrops(size, batch));
            }
          } else if (sharesWeatherDrops(weather)) state.args.drops = weather.drops;
        }
        const fields = liveFields[playing.name];
        if (fields) {
          const inputs = playing.args as Record<string, unknown>;
          for (const field of fields) state.args[field] = inputs[field];
        }
        if (playing.name === "dialogText") {
          const text = remoteMenu && entity.IDENTIFIABLE?.name.startsWith("settings_")
            ? entity.TOOLTIP!.dialogs[0]
            : (playing.args as DialogSequence).text;
          if (text.length !== state.args.text.length) {
            disposeParticles(world, state);
            state.elapsed = state.args.timestamp = 0;
          }
          state.args.text = text;
        }
        if (playing.name === "discoveryIdle" && !remoteMenu)
          state.args.force = (playing.args as DiscoverySequence).force;
        // Client-only particles use a monotonic playhead. An input acknowledgement
        // changes the simulation reference without restarting its animation.
        const start = (playing.reference < 0 ? predictedStart(id, type) : undefined) ??
          received.get(state) ?? playing.started;
        const age = start === undefined ? playing.elapsed : world.metadata.renderTime - start;
        state.elapsed = Math.max(state.elapsed, age);
        if (state.name === "transientMessage" && !state.args.messages.length) continue;
        if (completed.has(state)) continue;
        let changed = false;
        if (state.name === "menuNpc") {
          changed = sequences.menuNpc(world, entity, state).updated;
        } else if (state.name === "displayPopup") {
          const popup = entity.POPUP!;
          changed = sequences.displayPopup(world, world.assertComponents(entity, ["POPUP"]), state as never).updated;
          for (const id of Object.values(state.particles)) {
            const particle = world.getEntityByIdAndComponents(id, [PARTICLE]);
            if (particle) particle[PARTICLE].owner = popup.owner;
          }
        } else {
          const draw = () => (sequences[state.name] as Sequence<unknown>)(world, entity, state);
          const result = localSounds.has(state.name) ? draw() : captureSounds(() => {}, draw);
          if (state.name === "popupInteract")
            for (const id of Object.values(state.particles)) {
              const particle = world.getEntityByIdAndComponents(id, [PARTICLE]);
              if (particle) particle[PARTICLE].owner = state.args.owner;
            }
          changed = result.updated;
          if (result.finished) {
            completed.add(state);
            disposeParticles(world, state);
            state.particles = {};
            changed = true;
          }
        }
        if (changed) {
          rerenderEntity(world, entity);
          updated = true;
        }
      }
    }
    updateParticleMotions(world);
    world.cleanup();
  } finally {
    world.metadata.presentation = false;
  }
  if (updated) notifyPresentations(world);
  return updated;
};
