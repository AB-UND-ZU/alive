import type { ServerTiming } from "./serverClock";
import type {
  DialogSequence,
  DiscoverySequence,
  MessageSequence,
  SpellSequence,
  FlashSequence,
  WeatherSequence,
} from "../components/sequencable";
import type { Position } from "../components/position";
import { isRemote } from "../mode";
import { signedDistance } from "../../game/math/std";
import { completionSounds } from "./sound";
import { captureSounds } from "../../game/sound/events";
import type { World } from "../ecs";
import { SEQUENCABLE, SEQUENCABLE_ACTIVE, sharesWeatherDrops } from "../components/sequencable";
import {
  isPresentationSequence,
  getPresentations,
  previewOwners,
  previewImpacts,
  previewSequences,
  completedPresentations as completed,
  presentations,
  notifyPresentations,
} from "../presentation";
import { rainDrops } from "../systems/water";
import { displayXp } from "./xp";
import { updateParticleMotions } from "../motion";
import { disposeParticles } from "../systems/map";
import { rerenderEntity } from "../systems/renderer";
import { RENDERABLE } from "../components/renderable";
import { PARTICLE } from "../components/particle";
import type { Sequence } from "../components/sequencable";
import * as sequences from "../../game/assets/sequences";

const localSounds = new Set(["toolCondition", "popupInteract", "chargeSlash", "artilleryWarning", "doorUnlock", "trapAura", "lightningFlash", "blockCondition", "zapCondition"]);

/** Preserve world-space drops when a snapshot moves their confirmed anchor. */
export const rebaseAmbientWeather = (world: World, id: number, from: Position, to: Position, size: number) => {
  if (from.x === to.x && from.y === to.y) return;
  const state = presentations.get(world)?.get(id)?.weather;
  if (!state) return;
  for (const drop of (state.args as WeatherSequence).drops) {
    const particle = world.getEntityByIdAndComponents(state.particles[drop.particle], [PARTICLE]);
    if (!particle) continue;
    particle[PARTICLE].offsetX = signedDistance(to.x, drop.position.x, size);
    particle[PARTICLE].offsetY += signedDistance(to.y, drop.position.y, size) -
      signedDistance(from.y, drop.position.y, size);
  }
};

// Refresh confirmed inputs without resetting local animation progress.
const liveFields: Record<string, string[]> = {
  giantAscension: ["scratches"],
  giantDemolition: ["scratches"],
  wormRoom: ["artillery"],
  soulRespawn: ["origin", "pet", "inFlight"],
  unitLimbs: ["orientation", "offsets"],
  creatureVanish: ["limbs"],
  hookCondition: ["catching", "showBait"],
  toolCondition: ["scratches"],
  tornadoSpin: ["radius", "amount", "inward"],
  trapAura: ["armed"],
  castBeam1: ["duration"],
  popupInteract: ["active"],
  fountainSplash: ["offset", "healingTurn"],
};

/** Run only audited presentation callbacks; gameplay sequences never execute here. */
export const renderPresentations = (world: World, limit: number, delta: number, roundTrip: number, timing?: ServerTiming, through = world.metadata.renderTime) => {
  const local = getPresentations(world);
  const remoteMenu = isRemote(world) && world.metadata.gameEntity.LEVEL.name === "LEVEL_MENU";
  let updated = false;
  world.metadata.presentation = true;
  try {
    for (const [id, states] of local) {
      const entity = world.getEntityById(id);
      for (const [type, state] of Object.entries(states)) {
        if ((type === "notice" || (previewSequences.has(state) && state.started === undefined)) &&
            entity?.SEQUENCABLE && entity.RENDERABLE &&
            (state.name !== "castBeam1" || (entity.ORIENTABLE && entity.POSITION)) &&
            (state.name !== "discLaunch" || entity.POSITION) &&
            (state.name !== "dialogText" || (entity.TOOLTIP && entity.POSITION && entity.SPRITE))) {
          if (completed.has(state)) continue;
          if (state.name !== "shovelCondition" || state.particles.tool || state.particles.soil)
            state.elapsed += delta;
          if (state.name === "acquireXp" && state.elapsed < 0.001) continue;
          const actor = world.assertComponents(entity, [SEQUENCABLE, RENDERABLE]);
          previewImpacts.get(state)?.advance(state.elapsed);
          const owner = previewOwners.get(state);
          const draw = () => (sequences[state.name] as Sequence<unknown>)(world, owner ?? actor, state);
          const result = owner ? captureSounds(() => {}, draw) : draw();
          if (result.updated) {
            rerenderEntity(world, entity);
            updated = true;
          }
          if (result.finished || state.particles.soil) completionSounds.get(state)?.();
          if (result.finished) {
            if (type === "notice") delete states[type];
            else {
              completed.add(state);
              disposeParticles(world, state);
            }
          }
          continue;
        }
        const playing =
          entity?.[SEQUENCABLE]?.states[
            type as keyof typeof entity.SEQUENCABLE.states
          ];
        if (
          !playing ||
          !entity ||
          !isPresentationSequence(entity, playing) ||
          (playing.name === "displayPopup" && !entity.POPUP?.active) ||
          playing.name !== state.name ||
          playing.started !== state.started ||
          playing.reference !== state.reference
        ) {
          previewImpacts.get(state)?.clear();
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
        // An older snapshot can still contain the previous swing.
        if (state && previewSequences.has(state) && state.started === undefined) continue;
        if (!state)
          states[type] = state = {
            ...playing,
            args: {
              ...playing.args,
              ...(playing.name === "castWave1" || playing.name === "giantMegaSpell" ? { memory: { ...(playing.args as SpellSequence).memory } } : {}),
              ...(playing.name === "lightningFlash" && (playing.args as FlashSequence).blink
                ? { blink: { ...(playing.args as FlashSequence).blink } } : {}),
              ...(playing.name === "tornadoSpin" ? { gusts: [] } : {}),
              ...(playing.name === "menuNpc" ? { memory: {} } : {}),
              ...(playing.name === "transientMessage" ? { messages: [], index: 0, received: 0 } : {}),
              ...(playing.name === "weatherStorm" ? { drops: [], batches: undefined } : {}),
            },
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
        // A preview starts on the input frame. Keep its unfolding and typing
        // clock through confirmation, tab changes and irregular snapshots.
        const localClock = previewSequences.has(state) || state.name === "popupInteract" || state.name === "doorUnlock" ||
          // A confirmed pickup starts at the shared stack on both screens.
          // Advancing by the network delay can skip the entire flight.
          (state.name === "itemCollect" && entity.PLAYER && !state.args.drop) ||
          state.name === "transientMessage" || state.name === "amountMarker" ||
          (state.name === "dialogText" && !state.args.overridden && !state.args.isIdle);
        // Time drawn ahead for an earlier effect must not age a fresh one.
        // Each effect advances locally between confirmed server times.
        const strike = state.name === "displayPopup" && entity.FORGABLE?.lastAction;
        if (playing.started === undefined || (localClock && !strike)) {
          state.elapsed += delta;
        } else if (state.name === "displayPopup" && !strike) {
          state.elapsed = Math.max(state.elapsed + delta, world.metadata.elapsed - playing.started);
        } else if (strike) {
          // A locally opened popup can be ahead of the confirmed swing.
          const time = Math.max(world.metadata.elapsed, through);
          const lead = strike === "swing"
            ? Math.min(timing ? timing.arrival - time : roundTrip, world.metadata.gameEntity.REFERENCE.tick) : 0;
          state.elapsed = time - playing.started + lead;
        } else if (state.name === "weatherStorm" && state.args.batches) {
          // Anchor each publication to server time. Between packets the last
          // drops can finish even after movement prediction has stopped.
          if (timing) state.elapsed = Math.max(state.elapsed, through - playing.started);
          else if (state.args.received !== world.metadata.elapsed || delta >= sequences.rainLifetime)
            state.elapsed = Math.max(0, world.metadata.elapsed - playing.started);
          else state.elapsed += delta;
          state.args.received = world.metadata.elapsed;
        } else if (state.name === "fountainSplash" ||
                   (state.name === "weatherStorm" && state.args.type === "rain")) {
          // A targeted drop can finish its splash during a gap. Only the
          // host changes the soil. Batched storms use their own clock above.
          state.elapsed = Math.max(state.elapsed + delta, through - playing.started);
        } else if (state.name === "flaskConsume") {
          // Follow the confirmed dose between packets without leading it by an input frame.
          state.elapsed = Math.max(
            state.particles.consumable ? state.elapsed + delta : 0,
            world.metadata.elapsed - playing.started
          );
        } else if (state.name === "soulRespawn") {
          state.elapsed = Math.min(limit - playing.started, Math.max(state.elapsed + delta, through - playing.started));
        } else if (timing) {
          state.elapsed = Math.max(state.elapsed, Math.min(limit, timing.time) - playing.started);
        } else {
          state.elapsed = Math.min(
            limit - playing.started,
            Math.max(state.elapsed, world.metadata.elapsed - playing.started) + delta
          );
        }
        if (previewSequences.has(state)) previewImpacts.get(state)?.advance(state.elapsed);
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
          if (result.finished || state.particles.soil) completionSounds.get(state)?.();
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
    if (displayXp(world)) updated = true;
    updateParticleMotions(world);
    world.cleanup();
  } finally {
    world.metadata.presentation = false;
  }
  if (updated) notifyPresentations(world);
};
