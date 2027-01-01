import { invalidateForecast } from "../forecast";
import type { Signal } from "./signals";
import type { Fog } from "../components/fog";
import { createTurnPreview, refresh } from "./turnPreview";
import { getLocalPlayer, predictedInteractions } from "../players";
import setupInteract from "../systems/interact";
import type { TypedEntity } from "../entities";
import type { ServerTiming } from "./serverClock";
import { createRemoteMotion } from "./remoteMotion";
import { preservePopup } from "../systems/popupInput";
import { createXpPrediction, displayXp } from "./xp";
import { createDiscTurns } from "./discs";
import { createPetTurns } from "./pet";
import { createIncomingMelee } from "./melee";
import { previewImpacts } from "../presentation";
import { createWorldTurns } from "./worldTurns";
import { createGrowthPrediction } from "./harvest";
import { createPrediction } from "./prediction";
import { actorTick } from "./axes";
import { systemsFrame } from "../../renderers/interface/clock";
import { turnDelay } from "../systems/tick";
import { setCellEntity } from "../systems/map";
import { getActiveSpell } from "../systems/magic";
import { isWalkable } from "../systems/movement";
import { rebaseAmbientWeather, renderPresentations } from "./presentation";
import { presentations, projectedTurns } from "../presentation";
import type { SoundEvent } from "../../game/sound/events";
import { LEVEL, LevelName } from "../components/level";
import type { Light } from "../components/light";
import {
  getRenderedPosition,
  releaseCameraMotion,
  moveMotion,
  bumpEntity,
  getCameraMotion,
  updateParticleMotion,
  updateCameraMotion,
  resetMotions,
} from "../motion";
import { normalize, signedDistance } from "../../game/math/std";
import { POSITION, Position } from "../components/position";
import { PARTICLE } from "../components/particle";
import { RENDERABLE } from "../components/renderable";
import createWorld, { createLevel } from "../ecs";
import { restoreSnapshot, WorldSnapshot } from "../snapshot";
import type { Motion } from "../actorInput";
import type { SequenceClock, Waypoint } from "./networkState";

export type StateFrame = {
  sequence: number;
  removed?: number[];
  removedComponents?: [number, string[]][];
  serverTime: number;
  motion?: Motion | null;
  cells?: number[];
  visibleCells?: number[];
  clocks?: SequenceClock[];
  waypoints?: Waypoint[];
  snapshot: WorldSnapshot;
  realm?: LevelName;
  effects?: import("./networkState").EffectEvent[];
  sounds?: (SoundEvent & { id: number; time: number })[];
};

/** No gameplay systems are installed in this authoritative-state view. */
export const createReplica = (now?: () => number, sendStep?: Parameters<typeof createPrediction>[3]) => {
  const world = createWorld("view");
  const remote = createRemoteMotion(world);
  const { discover } = setupInteract(world);
  let prompt: { hero: TypedEntity; target: TypedEntity; stop: () => void } | undefined;
  let lastProbe = "";
  const previewInteraction = () => {
    if (!world.metadata.network || world.metadata.network.local) return;
    const hero = getLocalPlayer(world, ["POSITION", "SEQUENCABLE", "RENDERABLE"]);
    if (!hero) return;
    const position = getRenderedPosition(hero);
    const key = [sequence, world.getEntityId(hero), position.x, position.y, hero.PLAYER.popup].join("/");
    if (key === lastProbe) return;
    lastProbe = key;
    const current = hero.PLAYER.interact;
    const preview = !current?.active && !hero.PLAYER.popup && !hero.PLAYER.ghost &&
      !hero.CONDITIONABLE?.build && Number.isInteger(position.x) && Number.isInteger(position.y)
      ? discover(hero, position) : undefined;
    const target = world.getEntityById(preview?.interaction.active);
    if (prompt && (target !== prompt.target || prompt.hero !== hero)) {
      predictedInteractions.delete(prompt.hero);
      prompt.stop();
      prompt = undefined;
    }
    if (!target || !preview?.args) return;
    predictedInteractions.set(hero, preview.interaction);
    if (prompt) return;
    const { start, settle, local } = createTurnPreview(world);
    const state = start(target, "interact", "popupInteract", preview.args);
    const source = world.getEntityId(target);
    prompt = { hero, target, stop() {
      // The private prompt gets its own anchor on confirmation. Keep the
      // existing animation and sound when both sides picked the same unit.
      const id = hero.PLAYER?.interface?.prompts?.[source];
      const anchor = world.getEntityById(id);
      const confirmed = anchor?.SEQUENCABLE?.states.interact;
      const states = local.get(source);
      if (id && anchor && confirmed && states?.interact === state &&
          hero.PLAYER?.interact?.active === source && confirmed.args.text === state.args.text &&
          confirmed.args.orientation === state.args.orientation && !local.get(id)?.interact) {
        delete states.interact;
        state.reference = confirmed.reference;
        state.started = confirmed.started;
        local.set(id, { ...local.get(id), interact: state });
        refresh(target);
        refresh(anchor);
      } else settle(false)(target, "interact", state);
    } };
    refresh(target);
  };
  const discs = createDiscTurns(world);
  const turnTimes: number[] = [];
  const pets = createPetTurns(world);
  const incoming = createIncomingMelee(world);
  const xp = createXpPrediction(world);
  const growth = createGrowthPrediction(world);
  const turns = createWorldTurns(world);
  let retargetedAt: number | undefined;
  let drawElapsed = 0;
  const prediction = createPrediction(world, () => { retargetedAt = now?.(); }, now ?? (() => drawElapsed), sendStep);
  let knownCells = new Set<number>();
  let sequence = -1;
  let serverTime = -1;
  let receivedAt = 0;
  let lastProgressAt = 0;
  let projectedTime = 0;
  let stalled = false;
  let localPlayerId: number | undefined;
  let detachedCamera: (Position & { level: LevelName }) | undefined;
  const receive = (frame: StateFrame, afterRestore?: () => void) => {
    if (
      !Number.isSafeInteger(frame.sequence) ||
      frame.sequence <= sequence ||
      !Number.isFinite(frame.serverTime) ||
      frame.serverTime < serverTime ||
      frame.serverTime < 0
    )
      return false;
    const changeRealm = frame.realm !== undefined && frame.realm !== world.metadata.gameEntity[LEVEL]?.name;
    const restart = sequence < 0 || changeRealm;
    const reset = restart || localPlayerId !== world.metadata.localPlayerId;
    // A halo inherits the camera and springs. Keep their independent clock.
    const presentationTime = restart ? frame.serverTime : world.metadata.renderTime;
    world.metadata.elapsed = presentationTime;
    world.metadata.renderTime = presentationTime;
    if (reset) {
      if (prompt) predictedInteractions.delete(prompt.hero);
      prompt = undefined;
      lastProbe = "";
      projectedTurns.delete(world);
      remote.clear();
      for (const states of presentations.get(world)?.values() || [])
        for (const state of Object.values(states)) {
          previewImpacts.get(state)?.clear();
          for (const id of Object.values(state.particles)) {
            const particle = world.getEntityById(id);
            if (particle) world.removeEntity(particle, false);
          }
        }
      presentations.delete(world);
    }
    if (changeRealm && world.metadata.gameEntity[LEVEL]) {
      for (const entity of [...world.getEntities([])])
        world.removeEntity(entity, false);
      releaseCameraMotion(world);
    }
    const size = world.metadata.gameEntity[LEVEL]?.size;
    if (!reset && size && frame.waypoints?.length)
      remote.queue(frame.waypoints, sequence, frame.serverTime, size, turns.owns);
    let ownerMoved = false;
    if (size && sequence >= 0)
      for (const [id, components] of frame.snapshot.entities) {
        const entity = world.getEntityByIdAndComponents(id, [POSITION]);
        const position = components[POSITION] as Position | undefined;
        if (!reset && entity && position)
          rebaseAmbientWeather(world, id, entity[POSITION], position, size);
        if (
          entity &&
          position &&
          (entity[POSITION].x !== position.x ||
            entity[POSITION].y !== position.y)
        ) {
          ownerMoved ||= id === world.metadata.localPlayerId;
          if (prediction.owns(id) || turns.owns(entity) || pets.owns(entity) || discs.owns(entity)) continue;
          if (remote.hinted(entity)) continue;
          if (entity.NPC && remote.pending(entity)) continue;
          if (entity.SEQUENCABLE?.states.revive?.args.inFlight) continue;
          // A dash removes MOVABLE while charging. Its confirmed landing
          // still uses the native spring, even across several cells.
          const dash = entity.PLAYER && !entity.MOVABLE && getActiveSpell(world, entity, "castDash");
          const snap = reset || (entity.PLAYER && (
            Math.abs(signedDistance(entity[POSITION].x, position.x, size)) +
            Math.abs(signedDistance(entity[POSITION].y, position.y, size)) > (dash ? dash.args.range : 2)
          ));
          if (!snap && !dash && entity.PLAYER && world.metadata.localPlayerId !== undefined &&
              id !== world.metadata.localPlayerId) {
            remote.sample(entity, position, frame.serverTime, size);
          } else {
            if (entity.PLAYER) remote.forget(entity);
            moveMotion(world, entity, position.x, position.y, size, !snap);
          }
        }
      }
    const bumps =
      sequence < 0
        ? []
        : frame.snapshot.entities.flatMap(([id, components]) => {
            const value = components.BUMPABLE as
              | import("../components/bumpable").Bumpable
              | undefined;
            const previous = world.getEntityById(id)?.BUMPABLE;
            return value?.orientation &&
              value.generation !== previous?.generation
              ? [[id, value] as const]
              : [];
          });
    const previousMap = world.metadata.gameEntity[LEVEL]?.map;
    // Lighting traces depend on opaque cells, not every rendered generation.
    const wasOpaque = (id: number) => (world.getEntityById(id)?.LIGHT?.darkness ?? 0) > 0;
    const affectsOcclusion = (name: string) =>
      name === "POSITION" || name === "LIGHT" || name === "ENTERABLE";
    const changedOcclusion = frame.removed && (
      frame.removed.some(wasOpaque) ||
      frame.snapshot.entities.some(([id, components]) =>
        ((components.LIGHT as Light | undefined)?.darkness ?? 0) > 0 ||
        (wasOpaque(id) && Object.keys(components).some(affectsOcclusion))
      ) ||
      frame.removedComponents?.some(([id, names]) =>
        wasOpaque(id) && names.some(affectsOcclusion)
      )
    );
    const dirty = new Map<string, Position>();
    const mark = (position: Position) =>
      dirty.set(`${position.x},${position.y}`, position);
    // Visual changes don't change cell membership or collision. Other
    // components can affect native passability even without a position change.
    const spatialIds = new Set(frame.removed);
    const markSpatial = (id: number, names: string[]) => {
      if (names.some(name => name !== RENDERABLE && name !== "SPRITE" && name !== "FOG")) spatialIds.add(id);
    };
    for (const [id, components] of frame.snapshot.entities) {
      markSpatial(id, Object.keys(components));
      if (components.FOG) {
        const entity = world.getEntityById(id);
        if (entity?.RENDERABLE && entity.FOG?.visibility !== (components.FOG as Fog).visibility)
          refresh(entity);
      }
    }
    for (const [id, names] of frame.removedComponents ?? []) markSpatial(id, names);
    for (const id of spatialIds) {
      const entity = world.getEntityByIdAndComponents(id, [POSITION]);
      if (!entity) continue;
      const position = { ...entity[POSITION] };
      mark(position);
      const cell = previousMap?.[position.x]?.[position.y];
      if (cell) setCellEntity(cell, id);
    }
    const restorePopup = !reset && preservePopup(world);
    restoreSnapshot(
      frame.snapshot,
      undefined,
      world,
      frame.removed,
      frame.removedComponents
    );
    if (restorePopup) restorePopup();
    for (const [id, name, elapsed, dialog] of frame.clocks ?? []) {
      const state = world.getEntityById(id)?.SEQUENCABLE?.states[name];
      if (state) {
        state.elapsed = elapsed;
        if (dialog) Object.assign(state.args, dialog);
      }
    }
    for (const [id, bump] of bumps) {
      // A late acknowledgment must not adopt a newer turn's bump.
      if (id === world.metadata.localPlayerId && frame.motion?.axisSeq != null &&
          prediction.hasLaterBump(frame.motion.axisSeq)) continue;
      const entity = world.getEntityById(id);
      if (entity) bumpEntity(world, entity, bump.orientation, bump.generation);
    }
    const level = world.metadata.gameEntity[LEVEL];
    const rebuild =
      !frame.removed ||
      level.map !== previousMap ||
      level.initialized.length !== level.size;
    if (rebuild) {
      level.map = {};
      level.initialized = Array.from({ length: level.size }, () =>
        Array<boolean>(level.size).fill(false)
      );
      level.walkable = Array.from({ length: level.size }, () =>
        Array<number>(level.size).fill(0)
      ) as typeof level.walkable;
    }
    const updated = rebuild
      ? world.getEntities([POSITION])
      : [...spatialIds].flatMap((id) => {
          const entity = world.getEntityByIdAndComponents(id, [POSITION]);
          return entity ? [entity] : [];
        });
    for (const entity of updated) {
      const x = normalize(entity[POSITION].x, level.size),
        y = normalize(entity[POSITION].y, level.size);
      const cell = ((level.map[x] ||= {})[y] ||= {});
      setCellEntity(cell, world.getEntityId(entity), entity);
      mark({ x, y });
    }
    if (reset && !frame.removed) knownCells = new Set();
    if (frame.cells) {
      const next = new Set(frame.cells);
      for (const cell of knownCells)
        if (!next.has(cell)) mark({ x: Math.floor(cell / level.size), y: cell % level.size });
      for (const cell of next)
        if (rebuild || !knownCells.has(cell)) mark({ x: Math.floor(cell / level.size), y: cell % level.size });
      knownCells = next;
    }
    for (const { x, y } of dirty.values()) {
      level.initialized[x][y] =
        knownCells.has(x * level.size + y) ||
        Object.keys(level.map[x]?.[y] || {}).length > 0;
    }
    const collisions = new Map(dirty);
    for (const { x, y } of dirty.values())
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const point = {
            x: normalize(x + dx, level.size),
            y: normalize(y + dy, level.size),
          };
          collisions.set(`${point.x},${point.y}`, point);
        }
    for (const { x, y } of collisions.values())
      level.walkable[x][y] = isWalkable(world, { x, y }) ? 1 : 0;
    // Local effects update on the render clock. Only received particles
    // can acquire a new origin or destination during installation.
    for (const [id, components] of frame.snapshot.entities) {
      if (!components[PARTICLE]) continue;
      const entity = world.getEntityById(id);
      if (entity) updateParticleMotion(world, entity);
    }
    if (reset && !frame.removed) world.metadata.visibleCells.clear();
    if (frame.visibleCells) {
      world.metadata.visibleCells = new Set(frame.visibleCells);
      // XP bursts and fishing lines still follow the viewer's sight.
      if (world.metadata.network && !world.metadata.network.local) {
        for (const spell of world.getEntities(["CASTABLE", "SEQUENCABLE", RENDERABLE]))
          if (spell.SEQUENCABLE.states.xp) refresh(spell);
        for (const player of world.getEntities(["PLAYER", "CONDITIONABLE", RENDERABLE]))
          if (player.CONDITIONABLE.hook) refresh(player);
      }
    }
    invalidateForecast(world);
    afterRestore?.();
    const camera = getCameraMotion(world);
    const oldX = camera?.x, oldY = camera?.y;
    remote.installed(frame.sequence);
    turns.receive(frame.serverTime, reset);
    // Adopt a pet's hit before replaying a simultaneous player attack.
    pets.receive(frame.serverTime, reset);
    discs.receive(frame.serverTime, reset);
    prediction.receive(frame, reset);
    incoming.receive(frame.serverTime, reset);
    xp.receive(frame.serverTime, reset);
    growth(reset ? -1 : world.metadata.gameEntity.RENDERABLE.generation, true);
    displayXp(world);
    const target = updateCameraMotion(world, true);
    // The previous scene stays mounted until the renderer commits the repair.
    // Place the new camera on the same wrapped copy of the map.
    if (target && detachedCamera?.level === level.name) {
      target.x = target.fromX = detachedCamera.x + signedDistance(detachedCamera.x, target.x, level.size);
      target.y = target.fromY = detachedCamera.y + signedDistance(detachedCamera.y, target.y, level.size);
    }
    detachedCamera = undefined;
    if (reset || target !== camera) retargetedAt = undefined;
    else if (target && (target.x !== oldX || target.y !== oldY))
      retargetedAt = ownerMoved ? now?.() : undefined;
    world.metadata.elapsed = frame.serverTime;
    world.metadata.initial = false;
    if (rebuild || changedOcclusion) world.metadata.occlusionGeneration += 1;
    sequence = frame.sequence;
    if (reset || frame.serverTime > serverTime) {
      receivedAt = presentationTime;
      lastProgressAt = now?.() ?? 0;
      // A partial confirmation can be behind an already displayed turn.
      // Only restart the fallback clock after exhausting its prediction budget.
      if (reset || stalled) projectedTime = frame.serverTime;
      stalled = false;
    }
    serverTime = frame.serverTime;
    localPlayerId = world.metadata.localPlayerId;
    for (const listener of Object.values(world.metadata.listeners))
      listener(reset);
    return true;
  };
  return {
    world,
    receive,
    prediction,
    hint(tick: number, rows: Signal[]) {
      if (tick > sequence) remote.hint(tick, rows, turns.owns);
    },
    detach(discard = false) {
      world.metadata.localPlayerId = undefined;
      world.metadata.initial = true;
      incoming.receive(0, true);
      pets.receive(0, true);
      discs.receive(0, true);
      xp.receive(0, true);
      growth(-1);
      turns.receive(0, true);
      prediction.clear();
      sequence = -1;
      serverTime = -1;
      retargetedAt = undefined;
      world.metadata.renderTime = 0;
      projectedTurns.delete(world);
      remote.clear();
      const camera = getCameraMotion(world);
      if (camera) detachedCamera = { x: camera.x, y: camera.y, level: world.metadata.gameEntity.LEVEL.name };
      resetMotions(world);
      if (discard) {
        for (const entity of [...world.getEntities([])]) world.removeEntity(entity, false);
        presentations.delete(world);
        world.cleanup();
        createLevel(world, "LEVEL_MENU", 1);
      }
    },
    render(delta: number, roundTrip = 0, timing?: ServerTiming) {
      if (serverTime < 0) return;
      const step = Math.max(0, delta);
      if (!now) drawElapsed += step;
      const budget = Math.max(1000, 2 * actorTick(world) + 300);
      const limit = serverTime + budget;
      // Simulation can lag wall time during a stall. A fresh packet must
      // still allow a complete stride on the independent spring clock.
      const motionLimit = Math.max(serverTime, receivedAt) + budget;
      // A missed paint can span a stride. Only animate the latest target
      // for the part of the gap after it arrived.
      const motionStep = step > 2 * systemsFrame && retargetedAt !== undefined && now
        ? Math.min(step, Math.max(0, now() - retargetedAt))
        : step;
      world.metadata.renderTime = Math.min(
        motionLimit,
        world.metadata.renderTime + motionStep
      );
      // Spring time can lose part of a missed paint. Gameplay turns must
      // still use the server's phase, independent of camera corrections.
      const through = timing ? Math.min(limit, Math.max(serverTime, timing.time))
        : Math.min(limit, Math.max(serverTime, projectedTime + step));
      projectedTime = through;
      // A late paint can hit the animation cap even with a recent host update.
      stalled = world.metadata.renderTime === motionLimit && (!now || now() - lastProgressAt >= budget);
      prediction.render(stalled, step, timing);
      retargetedAt = undefined;
      remote.render(timing);
      incoming.render(serverTime, through, step);
      xp.render(serverTime, through, step);
      const { REFERENCE: clock, RENDERABLE } = world.metadata.gameEntity;
      const ahead = through - serverTime;
      let generation = RENDERABLE.generation;
      turnTimes.length = 0;
      for (let time = turnDelay(clock); time <= ahead + 0.0005; time += clock.tick) {
        generation++;
        turnTimes.push(serverTime + time);
      }
      if (timing) projectedTurns.set(world, generation);
      else projectedTurns.delete(world);
      pets.render(serverTime, through, step);
      discs.render(through, turnTimes);
      growth(generation);
      turns.render(through, generation, prediction.owns(world.metadata.localPlayerId ?? -1), turnTimes.at(-1) ?? serverTime, !!timing);
      previewInteraction();
      renderPresentations(world, limit, step, roundTrip, timing, through);
      return through;
    },
    get sequence() {
      return sequence;
    },
  };
};
