import { advanceWorld, wakeInput } from "../localHost";
import { createSignals } from "./signals";
import { createJournal, freezeBatch } from "../journal";
import { createRng } from "../../game/math/rng";
import { writing } from "../changes";
import { Action, lifetime, advanceSimulation, SimulationPoint, startSimulation } from "../simulation";
import { forgetTarget } from "../systems/ai";
import { resumePresentations } from "../systems/sequence";
import { prepareEntry } from "../systems/initialize";
import { nextDelay } from "../deadlines";
import { systemsFrame } from "../../renderers/interface/clock";
import { checkUnlocks } from "../../game/unlocks";
import { createViews } from "./views";
import { MOUNTABLE } from "../components/mountable";
import { MOVABLE } from "../components/movable";
import { POPUP } from "../components/popup";
import { FOG } from "../components/fog";
import { SPRITE } from "../components/sprite";
import { TAMEABLE } from "../components/tameable";
import { createText } from "../../game/assets/ui";
import { chunked, combine } from "../../game/math/std";
import { frameWidth, frameHeight, questSequence } from "../../game/assets/utils";
import { isTestMode } from "../mode";
import {
  captureSounds,
  withSoundSource,
  soundSource,
  SoundEvent,
} from "../../game/sound/events";
import { getIdentifier } from "../utils";
import { createWorld } from "..";
import { createLevel, createSystems, preloadLevel, World } from "../ecs";
import { createSnapshot, restoreSnapshot, WorldSnapshot } from "../snapshot";
import { emptyReceivedStats, PLAYER } from "../components/player";
import { SPAWNABLE, Spawnable } from "../components/spawnable";
import { POSITION, Position } from "../components/position";
import { BELONGABLE, Belongable } from "../components/belongable";
import { LEVEL, LevelName } from "../components/level";
import { INVENTORY } from "../components/inventory";
import { ITEM } from "../components/item";
import { EQUIPPABLE } from "../components/equippable";
import { STATS } from "../components/stats";
import { VIEWABLE } from "../components/viewable";
import { portalLight } from "../../game/assets/warp";
import { LIGHT } from "../components/light";
import { unmountVessel } from "../systems/vessel";
import { createHero } from "../systems/fate";
import {
  disposeEntity,
  disposeSequence,
  registerEntity,
  updateWalkable,
  moveEntity,
} from "../systems/map";
import { rerenderEntity } from "../systems/renderer";
import { findNearbyDroppable } from "../systems/drop";
import {
  petKnockout,
  refreshOwnedPetStats,
  refreshPetClock,
} from "../systems/petCare";
import { closePopup, createPopup, createPopupView, openPopup } from "../systems/popup";
import { restorePlayerConsumption } from "../systems/consume";
import { calculateVision, getEntityVision } from "../systems/visibility";
import { levelConfig } from "../../game/levels";
import { createPlayerInput } from "../actorInput";
import { withNativeOrder } from "../nativeOrder";
import { grantNativePermits } from "../nativePermits";
import { createCommandSession } from "./commandSession";
import { ensurePlayerInterface } from "../../bindings/interface";
import { createCell, populateItems } from "../../bindings/creation";
import { ClassKey } from "../../game/balancing/classes";
import { TypedEntity } from "../entities";
import { type Effect, observeEffects } from "../effectEvents";
import type { EffectEvent, Waypoint } from "./networkState";

type Spawn = {
  POSITION: Position;
  SPAWNABLE: Spawnable;
  BELONGABLE: Belongable;
};
type Realm = { world: World; spawn: Spawn; dormant?: boolean; entering?: boolean; journal?: ReturnType<typeof createJournal> };
export type HostedWorld = SimulationPoint & {
  realms: { snapshot: WorldSnapshot; spawn: Spawn; dormant?: boolean }[];
};
type Transfer = {
  accountId: string;
  level: LevelName;
  classKey: ClassKey;
  hairColor: string;
  resetClass: boolean;
};

const transferInventory = (
  source: World,
  donor: TypedEntity<"INVENTORY" | "EQUIPPABLE">,
  destination: World,
  recipient: TypedEntity<"POSITION" | "INVENTORY" | "EQUIPPABLE">
) => {
  const oldItems = donor[INVENTORY].items;
  const items = oldItems.map(
    (id) => source.assertByIdAndComponents(id, [ITEM])[ITEM]
  );
  const created = populateItems(destination, recipient, items, false);
  const remap = new Map(
    oldItems.map((id, index) => [id, destination.getEntityId(created[index])])
  );
  for (const [slot, id] of Object.entries(donor[EQUIPPABLE])) {
    const next = remap.get(id);
    if (next)
      writing(recipient[EQUIPPABLE])[slot as keyof typeof recipient.EQUIPPABLE] = next;
  }
};

const transferPets = (
  source: World,
  ownerId: number,
  destination: World,
  player: TypedEntity<"POSITION" | "SPAWNABLE">
) => {
  const size = destination.metadata.gameEntity[LEVEL].size;
  for (const pet of source.getEntities([
    TAMEABLE, STATS, SPRITE, FOG, BELONGABLE, INVENTORY, EQUIPPABLE,
  ])) {
    if (pet[TAMEABLE].owner !== ownerId) continue;
    const position = findNearbyDroppable(
      destination,
      combine(size, player[POSITION], { x: 0, y: 1 })
    );
    const next = destination.assertComponents(
      createCell(destination, position, "pet", "visible", false).cell,
      [TAMEABLE, STATS, SPRITE, FOG, BELONGABLE, POSITION, INVENTORY, EQUIPPABLE]
    );
    const progress = pet[TAMEABLE];
    writing(next)[TAMEABLE] = {
      ...progress,
      owner: destination.getEntityId(player),
      expressionUntil: undefined,
      ghost: undefined,
    };
    const ghost = progress.ghost;
    writing(next)[STATS] = { ...pet[STATS] };
    writing(next)[SPRITE] = ghost ?? pet[SPRITE];
    writing(next[FOG]).type = pet[FOG].type;
    writing(next[BELONGABLE]).faction = pet[BELONGABLE].faction;
    if (ghost) {
      petKnockout(destination, next);
      writing(next[TAMEABLE]).requestedFood = progress.requestedFood;
    }
    refreshPetClock(destination, next, next[STATS], next[TAMEABLE]);
    transferInventory(source, pet, destination, next);
    registerEntity(destination, next);
  }
  refreshOwnedPetStats(destination, player);
};

/** Simulation owner. Transport callbacks enqueue intent; only step runs systems. */
export const createHost = (saved?: HostedWorld, local?: World) => {
  let serverCommand: World["metadata"]["serverCommand"];
  let chooseUsername: World["metadata"]["chooseUsername"];
  let roster: NonNullable<
    World["metadata"]["gameEntity"]["LEVEL"]["serverPlayers"]
  > = [];
  let progress = startSimulation(local?.metadata ?? saved);
  let elapsed = progress.elapsed;
  let sequence = progress.commit;
  let eventTime = elapsed;
  const order = { scope: 0, ordinal: 0 };
  let seatCounter = 0;
  const seats = new Map<string, number>();
  let wallNow = 0;
  const commandSessions = new Map<string, ReturnType<typeof createCommandSession>>();
  const realms = new Map<LevelName, Realm>();
  const signals = createSignals();
  let publishing = false;
  const publication = new WeakMap<World, ReturnType<typeof createJournal>>();
  const transfers = new Map<string, Transfer>();
  let eventId = 0;
  // Resolve the command after native systems finish. A sound may precede
  // the callback that commits the turn, or be emitted by a child spell.
  const births = new WeakMap<TypedEntity, Action>();
  const commands = new Map<TypedEntity, Action>();
  // Tool impacts occur on a later update, often after the next input.
  const tools = new WeakMap<TypedEntity, Action>();
  const occurrences = new WeakMap<Action, Map<string, number>>();
  const pendingCues: { world: World; origin?: Action; source?: number; phase: string; event: SoundEvent | EffectEvent }[] = [];
  const stamp = () => {
    for (const { world, source, phase, event, origin } of pendingCues) {
      const entity = world.getEntityById(source) ?? world.getEntityById(origin?.actor[2]);
      if (!entity) continue;
      const actor = world.getEntityById(entity.CASTABLE?.caster) ?? entity;
      const id = world.getEntityId(actor);
      const tool = phase === "harvest" || phase === "dig";
      const action = origin ?? births.get(entity) ?? (tool ? tools.get(actor) : undefined) ?? commands.get(actor) ?? {
        actor: lifetime(progress, world.metadata.gameEntity.LEVEL.name, id), turn: sequence + 1,
      };
      // Contact spells start from a movement command, without a verb outcome.
      if (entity.CASTABLE && action.command && (phase === "spear" || phase === "bolt"))
        births.set(entity, action);
      if (!origin && !births.has(entity) && !tool) commands.set(actor, action);
      let counts = occurrences.get(action);
      if (!counts) occurrences.set(action, counts = new Map());
      const slot = "preset" in event ? "sound." + phase : phase;
      const occurrence = counts.get(slot) ?? 0;
      counts.set(slot, occurrence + 1);
      event.cue = { action, phase, occurrence, commit: progress.commit + 1 };
      if ("preset" in event && !action.command && actor.NPC &&
          actor.MOVABLE?.reference === world.getEntityId(world.metadata.gameEntity))
        event.cue.worldTurn = world.metadata.gameEntity.RENDERABLE.generation;
    }
    pendingCues.length = 0;
    commands.clear();
  };
  const effects = new WeakMap<World, EffectEvent[]>();
  // Keep movement separate so a crowded room cannot evict impacts and sounds.
  const paths = new WeakMap<World, Waypoint[]>();
  let lastUrgent = -1;
  const recordEffect = (world: World, tick: number, effect: Effect) => {
    if (effect.effect === "move") {
      if (effect.source === null) return;
      let path = paths.get(world);
      if (!path) paths.set(world, path = []);
      path.push([tick, effect.source, effect.cells[0], eventTime]);
      if (path.length > 256) path.shift();
      lastUrgent = tick;
      return;
    }
    if (effect.effect === "presentation" ||
        (effect.effect === "impact" && effect.targets.some(id => world.getEntityById(id)?.PLAYER)))
      lastUrgent = tick;
    let events = effects.get(world);
    if (!events) effects.set(world, events = []);
    const event: EffectEvent = { kind: "effect", id: ++eventId, tick, time: eventTime, ...effect };
    events.push(event);
    if (effect.effect !== "presentation") pendingCues.push({ event, world, source: effect.source ?? undefined, phase: effect.effect });
    if (events.length > 256) events.shift();
  };
  const sounds = new WeakMap<
    World,
    (SoundEvent & { id: number; tick: number; time: number })[]
  >();
  const capture = <T>(world: World, run: () => T) =>
    captureSounds((event, cause, phase) => {
      let events = sounds.get(world);
      if (!events) {
        events = [];
        sounds.set(world, events);
      }
      const sound = { ...event, id: ++eventId, time: eventTime, tick: sequence + 1 };
      events.push(sound);
      const source = cause ? world.getEntityId(cause) : event.source?.entity ?? event.source?.owner;
      // A projectile may have been disposed by the time the command is stamped.
      const origin = cause && births.get(cause);
      pendingCues.push({ event: sound, world, source, origin, phase: phase ?? event.preset });
      if (events.length > 512) events.shift();
    }, run);
  const deadPlayers = new WeakSet<object>();
  const inputs = new Map<
    string,
    { world: World; id: number; seat: number; input: ReturnType<typeof createPlayerInput> }
  >();
  const actor = (accountId: string) => {
    const slot = inputs.get(accountId);
    if (slot) {
      const player = slot.world.getEntityByIdAndComponents(slot.id, [PLAYER, POSITION]);
      if (player && (local || player[PLAYER].accountId === accountId))
        return { world: slot.world, player };
    }
    // Joining, respawning or transferring may have replaced the actor.
    for (const realm of realms.values()) {
      const player = realm.world
        .getEntities([PLAYER, POSITION])
        .find((player) => local || player[PLAYER].accountId === accountId);
      if (player) return { world: realm.world, player };
    }
  };
  // The Water Chief is on the Island and the giant is in the Glacier.
  const defeatedBosses: NonNullable<World["metadata"]["gameEntity"]["LEVEL"]["defeatedBosses"]> = {};
  const startRealm = (realm: Realm) => {
    const { world } = realm;
    world.metadata.role = local ? "solo" : "authority";
    world.metadata.epoch = progress.epoch;
    // A new destination can be created during transfer, after the existing
    // realms have advanced but before the host publishes the completed cut.
    world.metadata.commit = progress.commit + (elapsed > progress.elapsed ? 1 : 0);
    world.metadata.serverCommand = (...args) => serverCommand?.(...args);
    world.metadata.chooseUsername = (...args) => chooseUsername?.(...args);
    const level = world.metadata.gameEntity[LEVEL];
    writing(level).defeatedBosses = Object.assign(writing(defeatedBosses), level.defeatedBosses);
    writing(level).serverPlayers = roster;
    world.metadata.warpPlayer = (
      id,
      level,
      classKey,
      hairColor,
      resetClass
    ) => {
      const player = world.getEntityByIdAndComponents(id, [PLAYER]);
      const accountId = player?.[PLAYER].accountId;
      if (
        accountId &&
        (isTestMode(world, player) ||
          levelConfig[world.metadata.gameEntity[LEVEL].name].warps.includes(
            level
          ))
      )
        transfers.set(accountId, {
          accountId,
          level,
          classKey,
          hairColor,
          resetClass,
        });
    };
    realms.set(world.metadata.gameEntity[LEVEL].name, realm);
    if (realm.dormant) {
      for (const entity of world.getEntities([POSITION])) registerEntity(world, entity);
    } else preloadLevel(world);
    if (publishing) publication.set(world, createJournal(world, true));
    return realm;
  };
  for (const data of saved?.realms || []) {
    const world = restoreSnapshot(data.snapshot);
    world.metadata.headless = true;
    // Private readers are disposed before preload and need their cells.
    for (const entity of world.getEntities([POSITION])) registerEntity(world, entity);
    for (const view of [...world.getEntities([POPUP])])
      if (view[POPUP].source) disposeEntity(world, view, false, false);
    world.metadata.elapsed = elapsed;
    for (const source of world.getEntities([POPUP]))
      if (source[POPUP].viewers) {
        writing(source[POPUP]).viewers = {};
        writing(source[POPUP]).active = false;
        writing(source[POPUP]).owner = undefined;
      }
    for (const player of world.getEntities([PLAYER]))
      if (player[PLAYER].accountId) {
        writing(player[PLAYER]).connected = false;
        delete writing(player[PLAYER]).sight;
        writing(player[PLAYER]).admin = false;
        const popup = world.getEntityById(player[PLAYER].popup);
        if (popup) closePopup(world, player, popup);
        writing(player[PLAYER]).popup = undefined;
      }
    createSystems(world);
    world.metadata.initial = false;
    startRealm({ world, spawn: data.spawn, dormant: data.dormant });
  }
  const getRealm = (name: LevelName, prepare = false) => {
    const existing = realms.get(name);
    if (existing) {
      if (existing.dormant && !prepare) {
        existing.dormant = false;
        existing.world.metadata.elapsed = elapsed;
        resumePresentations(existing.world, true);
        existing.world.metadata.commit = progress.commit + 1;
        existing.entering = true;
      }
      return existing;
    }
    const world = local ?? createWorld();
    world.metadata.headless = true;
    if (!local) {
      world.metadata.elapsed = elapsed;
      world.metadata.epoch = progress.epoch;
      createLevel(world, name, levelConfig[name].size);
      createSystems(world);
      const generation = levelConfig[name].generator(world);
      while (!generation.next().done) { /* fully generate the hosted realm */ }
      world.metadata.initial = false;
    }
    const template = world.getEntity([PLAYER, POSITION, SPAWNABLE, BELONGABLE]);
    if (!template) throw new Error("The server world has no player spawn");
    const spawn: Spawn = {
      POSITION: { ...template[POSITION] },
      SPAWNABLE: {
        ...template[SPAWNABLE],
        position: { ...template[SPAWNABLE].position },
        viewable: { ...template[SPAWNABLE].viewable },
        quest: undefined,
      },
      BELONGABLE: { ...template[BELONGABLE] },
    };
    if (local) {
      const realm = { world, spawn };
      realms.set(name, realm);
      return realm;
    }
    disposeEntity(world, template);
    world.cleanup();
    return startRealm({ world, spawn, dormant: prepare });
  };
  const menu = getRealm(local?.metadata.gameEntity.LEVEL.name ?? "LEVEL_MENU");
  const getInput = (accountId: string, current = actor(accountId)) => {
    const previous = inputs.get(accountId);
    if (!current) {
      previous?.input.release();
      return;
    }
    const { world, player } = current;
    const id = world.getEntityId(player);
    if (previous?.id === id && previous.world === world) return previous.input;
    if (previous && commandSessions.has(accountId))
      commandSessions.get(accountId)!.invalidate(previous.input, "transfer", wallNow);
    else previous?.input.release();
    if (!local) ensurePlayerInterface(world, player);
    const input = createPlayerInput(world, id);
    const seat = seats.get(accountId) ?? ++seatCounter;
    seats.set(accountId, seat);
    inputs.set(accountId, { world, id, seat, input });
    return input;
  };
  const createActor = (
    realm: Realm,
    accountId: string,
    donor?: TypedEntity<"PLAYER" | "POSITION" | "STATS">,
    transfer?: Transfer
  ) => {
    const { world, spawn } = realm;
    const level = world.metadata.gameEntity[LEVEL].name;
    const light = calculateVision(levelConfig[level].vision);
    const enteringIsland = level === "LEVEL_ISLAND" && !donor?.PLAYER.visitedLevels?.includes(level);
    const position = {
      ...(enteringIsland ? spawn[POSITION] : getIdentifier(world, "spawn")?.POSITION || spawn[POSITION]),
    };
    const player = createHero(world, {
      ...spawn,
      POSITION: position,
      SPAWNABLE: {
        ...spawn[SPAWNABLE],
        light,
        classKey: transfer?.classKey || spawn[SPAWNABLE].classKey,
        hairColor: transfer?.hairColor || spawn[SPAWNABLE].hairColor,
        position: { ...position },
        viewable: { ...spawn[SPAWNABLE].viewable },
      },
    });
    if (donor) {
      const {
        popup,
        mount,
        interface: ui,
        interact,
        actionTriggered,
        tabTriggered,
        contentTriggered,
        offsetTriggered,
        sight,
        ...persistent
      } = donor[PLAYER];
      writing(player);
      player[PLAYER] = {
        ...persistent,
        receivedStats: { ...emptyReceivedStats },
      };
      if (!transfer?.resetClass) player[STATS] = { ...donor[STATS] };
    }
    writing(player[PLAYER]).accountId = accountId;
    writing(player[PLAYER]).connected = donor?.[PLAYER].connected !== false;
    writing(player[VIEWABLE]).active = true;
    writing(player[VIEWABLE]).owner = world.getEntityId(player);
    if (!donor) writing(player[PLAYER]).visitedLevels = [level];
    registerEntity(world, player);
    ensurePlayerInterface(world, player);
    if (enteringIsland) questSequence(world, player, "spawnQuest", {});
    return player;
  };
  const closeCommands = (accountId: string, now = wallNow) => {
    const input = inputs.get(accountId)?.input;
    const session = commandSessions.get(accountId);
    if (session) session.invalidate(input, "disconnect", now);
    else input?.release();
    commandSessions.delete(accountId);
    inputs.delete(accountId);
  };
  const join = (accountId: string) => {
    const current = actor(accountId) ?? { ...menu, player: createActor(menu, accountId) };
    if (!local) {
      closeCommands(accountId);
      writing(current.player[PLAYER]).connected = true;
      updateWalkable(current.world, current.player[POSITION]);
      rerenderEntity(current.world, current.player);
    }
    getInput(accountId, current);
    return current.world.getEntityId(current.player);
  };
  const removeActor = (
    world: World,
    player: TypedEntity<"PLAYER" | "POSITION">
  ) => {
    const owner = world.getEntityId(player);
    forgetTarget(world, owner);
    const vessel = world.getEntityByIdAndComponents(player[PLAYER].mount, [
      MOUNTABLE,
      POSITION,
      MOVABLE,
    ]);
    if (vessel && vessel[MOUNTABLE].passenger === owner)
      unmountVessel(world, world.assertComponents(player, [PLAYER, MOVABLE]), vessel);
    for (const pet of world.getEntities([TAMEABLE]))
      if (pet[TAMEABLE].owner === owner) disposeEntity(world, pet);
    const popup = world.getEntityById(player[PLAYER].popup);
    if (popup) closePopup(world, player, popup);
    for (const view of [...world.getEntities([POPUP])])
      if (view[POPUP].source && view[POPUP].owner === owner)
        disposeEntity(world, view, false, false);
    const ui = player[PLAYER].interface;
    if (ui)
      for (const id of [
        ui.use,
        ui.inspect,
        ui.server,
        ui.camera,
        ui.focus,
        ...Object.values(ui.prompts || {}),
      ]) {
        const entity = world.getEntityById(id);
        if (entity) disposeEntity(world, entity);
      }
    disposeEntity(world, player);
    world.cleanup();
  };
  const transferPlayer = (transfer: Transfer) => {
    const current = actor(transfer.accountId);
    if (
      !current ||
      current.world.metadata.gameEntity[LEVEL].name === transfer.level
    )
      return;
    const donor = current.world.getEntityComponents(current.player, [
      PLAYER,
      POSITION,
      STATS,
      INVENTORY,
      EQUIPPABLE,
    ]);
    if (!donor || donor[PLAYER].ghost || donor[STATS].hp <= 0) return;
    checkUnlocks(current.world, undefined, donor);
    const commands = commandSessions.get(transfer.accountId);
    if (commands) commands.invalidate(inputs.get(transfer.accountId)?.input, "transfer", wallNow);
    else inputs.get(transfer.accountId)?.input.release();
    const destination = getRealm(transfer.level);
    const player = createActor(
      destination,
      transfer.accountId,
      donor,
      transfer
    );
    transferInventory(current.world, donor, destination.world, player);
    // Resolve sight after transferring equipment, including any equipped torch.
    const light = getEntityVision(destination.world, player);
    const visited = player[PLAYER].visitedLevels ?? [];
    if (visited.includes(transfer.level)) {
      disposeSequence(destination.world, player, "vision");
      writing(player);
      player[LIGHT] = light;
    } else {
      writing(player[PLAYER]).visitedLevels = [...visited, transfer.level];
      writing(player);
      player[LIGHT] = { ...portalLight };
      const opening = player.SEQUENCABLE.states.vision;
      if (opening) writing(opening.args).light = light;
    }
    transferPets(
      current.world,
      current.world.getEntityId(donor),
      destination.world,
      player
    );
    restorePlayerConsumption(destination.world, player);
    removeActor(current.world, current.player);
    inputs.delete(transfer.accountId);
    if (player[PLAYER].connected) getInput(transfer.accountId);
  };
  const step = (now = performance.now(), at?: number) => {
    eventTime = at ?? elapsed + systemsFrame;
    if (!Number.isFinite(eventTime) || eventTime < elapsed) throw Error("Invalid event time");
    const delta = at === undefined ? systemsFrame : eventTime - elapsed;
    for (const realm of realms.values()) {
      const { world, dormant } = realm;
      if (dormant) continue;
      realm.entering = false;
      world.metadata.scheduled = at !== undefined;
      world.metadata.commit = progress.commit;
    }
    const tick = sequence + 1;
    // Nothing received after this cutoff can precede this tick's native attempts.
    const cutoff = order.ordinal;
    wallNow = now;
    for (const accountId of inputs.keys()) {
      const current = actor(accountId);
      if (current) {
        const { world, player } = current;
        const input = getInput(accountId, current);
        if (!input) continue;
        const reference = world.getEntityById(player.MOVABLE?.reference)?.REFERENCE;
        const apply = () => {
          commandSessions.get(accountId)?.drain(input, tick, now, cutoff);
          capture(world, () => withSoundSource(soundSource(world, player, true), input.onUpdate));
        };
        if (at === undefined) apply();
        else wakeInput(reference, delta, apply);
      }
    }
    for (const { world, dormant } of realms.values()) {
      if (dormant) continue;
      withNativeOrder(
        world,
        () => {
          const actors = [...inputs.values()].flatMap((slot) => {
            if (slot.world !== world) return [];
            const actor = world.getEntityByIdAndComponents(slot.id, [
              POSITION,
              PLAYER,
              "ACTIONABLE",
            ]);
            if (!actor) return [];
            const intents = slot.input.nativeIntents(tick, cutoff + slot.seat);
            return intents.length ? [{ actor, intents }] : [];
          });
          return grantNativePermits(world, actors);
        },
        () => observeEffects(world, (effect) => recordEffect(world, tick, effect),
          () => capture(world, () => at === undefined ? world.update(delta) : advanceWorld(world, at)))
      );
    }
    for (const { input, world, id } of inputs.values()) {
      const player = world.getEntityById(id);
      if (player?.STATS && player.STATS.hp <= 0) {
        if (!deadPlayers.has(player)) forgetTarget(world, id);
        deadPlayers.add(player);
      } else if (player) deadPlayers.delete(player);
      input.finishNative();
      if (input.motion?.tick === tick && input.motion.result === "moved") lastUrgent = tick;
    }
    stamp();
    elapsed = eventTime;
    for (const transfer of transfers.values()) transferPlayer(transfer);
    transfers.clear();
    for (const accountId of inputs.keys()) getInput(accountId);
    sequence = tick;
    progress = advanceSimulation(progress, elapsed);
    for (const { world, dormant } of realms.values())
      if (!dormant) world.metadata.commit = progress.commit;
  };
  const unlock = () => {
    for (const { world, dormant } of realms.values()) {
      if (dormant) continue;
      for (const player of world.getEntities([PLAYER])) {
        if (!player[PLAYER].accountId) continue;
        checkUnlocks(world, undefined, player);
      }
    }
  };

  return {
    prepare(names = Object.keys(levelConfig) as LevelName[]) {
      if (local) return;
      const random = Math.random;
      try {
        for (const name of names) {
          // An untouched realm has its own generation stream, independent of
          // which other realms survived the previous checkpoint.
          Math.random = createRng(progress.epoch + Object.keys(levelConfig).indexOf(name));
          const { world, spawn } = getRealm(name, true);
          const returning = getIdentifier(world, "spawn")?.POSITION;
          prepareEntry(world, [
            spawn.POSITION,
            ...(returning ? [returning] : []),
            ...world.getEntities([PLAYER, POSITION]).map(player => player.POSITION),
          ]);
          world.cleanup();
        }
      } finally {
        Math.random = random;
      }
      for (const realm of realms.values()) realm.journal ??= createJournal(realm.world);
    },
    signals: () => signals(sequence, progress, inputs, commandSessions, paths, effects),
    preparePublication() {
      publishing = true;
      for (const { world } of realms.values())
        if (!publication.has(world)) publication.set(world, createJournal(world, true));
    },
    capturePublication(base: boolean, since: number) {
      const active = [...realms.values()].filter(realm => base || !realm.dormant);
      const batch = freezeBatch(active.length);
      const cuts = active.map(({ world }) => {
        let journal = publication.get(world);
        const fresh = !journal || !journal.initialized;
        if (!journal) {
          journal = createJournal(world, true);
          publication.set(world, journal);
        }
        return journal.seal(base || fresh, batch);
      });
      const data = {
        sequence, elapsed, commit: progress.commit,
        realms: active.map(({ world }, i) => ({
          name: world.metadata.gameEntity.LEVEL.name, header: cuts[i].header,
          paths: paths.get(world)?.filter(event => event[0] > since),
          sounds: sounds.get(world)?.filter(event => event.tick > since),
          effects: effects.get(world)?.filter(event => event.tick > since),
        })),
        seats: Array.from(inputs, ([id, slot]) => ({
          id, realm: slot.world.metadata.gameEntity.LEVEL.name,
          actor: slot.id, motion: slot.input.motion, scope: commandSessions.get(id)?.scope,
        })),
      };
      return { data, cuts };
    },
    captureSave(clean: boolean) {
      unlock();
      const records = [...realms.values()];
      const batch = freezeBatch(records.length);
      const cuts = records.map(realm => {
        const journal = realm.journal ??= createJournal(realm.world);
        // Administrative edits can adjust progress outside a gameplay system.
        if (!clean && !realm.dormant) for (const player of realm.world.getEntities([PLAYER])) {
          if (player[STATS]) journal.mark(player[STATS]);
          journal.mark(player[PLAYER].defeatedUnits);
        }
        return journal.seal(clean, batch);
      });
      return {
        cuts,
        progress,
        realms: records.map(({ spawn, dormant }) => ({ spawn, dormant })),
      };
    },
    configure(
      command: World["metadata"]["serverCommand"],
      name: World["metadata"]["chooseUsername"]
    ) {
      serverCommand = command;
      chooseUsername = name;
    },
    identify(accountId: string, username: string | undefined, admin: boolean) {
      const current = actor(accountId);
      if (!current) return;
      if (current.player[PLAYER].username === username && current.player[PLAYER].admin === admin)
        return;
      Object.assign(writing(current.player[PLAYER]), { username, admin });
      rerenderEntity(current.world, current.player);
    },
    roster(players: typeof roster) {
      roster = players;
      for (const { world } of realms.values())
        writing(world.metadata.gameEntity[LEVEL]).serverPlayers = roster;
    },
    requestUsername(accountId: string, error?: string) {
      const current = actor(accountId);
      if (!current) return;
      const { world, player } = current;
      writing(player[PLAYER]).naming = true;
      writing(player[PLAYER]).nameError = error;
      const ui = ensurePlayerInterface(world, player);
      const popup = world.assertByIdAndComponents(ui.use, [POPUP]);
      writing(popup[POPUP]).horizontalIndex = popup[POPUP].tabs.indexOf("chat");
      moveEntity(world, popup, {
        x: player[POSITION].x,
        y: player[POSITION].y + (frameHeight + 1) / 2,
      });
      moveEntity(
        world,
        world.assertByIdAndComponents(ui.inspect, [POSITION]),
        player[POSITION]
      );
      openPopup(world, player, popup, true);
      rerenderEntity(world, player);
    },
    named(accountId: string) {
      const current = actor(accountId);
      if (!current) return;
      const { world, player } = current;
      writing(player[PLAYER]).naming = false;
      writing(player[PLAYER]).nameError = undefined;
      const popup = world.getEntityById(player[PLAYER].popup);
      if (popup) closePopup(world, player, popup);
      rerenderEntity(world, player);
    },
    reply(accountId: string, lines: string[]) {
      const current = actor(accountId);
      if (!current) return;
      const { world, player } = current;
      const ui = ensurePlayerInterface(world, player);
      const owner = world.getEntityId(player);
      const output = world.getEntityByIdAndComponents(ui.server, [POSITION]) ??
        createPopupView(world, player[POSITION], owner);
      writing(ui).server = world.getEntityId(output);
      const popup = world.getEntityById(player[PLAYER].popup);
      if (popup) closePopup(world, player, popup);
      moveEntity(world, output, {
        x: player[POSITION].x,
        y: player[POSITION].y + (frameHeight + 1) / 2,
      });
      createPopup(world, output, {
        owner,
        tabs: ["info"],
        lines: [
          lines.flatMap((line) => chunked(createText(line), frameWidth - 2)),
        ],
      });
      openPopup(world, player, output, true);
    },
    local: !!local,
    world: menu.world,
    get serverTime() {
      return elapsed;
    },
    nextEvent(now = elapsed) {
      let delay = Infinity;
      for (const { world, dormant, entering } of realms.values()) {
        if (!dormant) delay = Math.min(delay, entering ? 0.001 : nextDelay(world));
      }
      for (const { input } of inputs.values()) {
        if (input.expiry > now) delay = Math.min(delay, input.expiry - now);
      }
      return now + delay;
    },
    get tick() { return sequence; },
    get progress() { return progress; },
    motion: (accountId: string) => inputs.get(accountId)?.input.motion,
    openCommands(
      accountId: string,
      conn: number,
      ledger: Parameters<typeof createCommandSession>[2],
      send: Parameters<typeof createCommandSession>[3],
      onTransfer?: (scope: number) => void
    ) {
      commandSessions.get(accountId)?.invalidate(inputs.get(accountId)?.input, "disconnect", wallNow);
      const openedAt = progress.commit;
      const session = createCommandSession(conn, order, ledger, send, () => sequence + 1, onTransfer,
        (scope, seq, result) => {
          const slot = inputs.get(accountId);
          const hero = slot?.world.getEntityById(slot.id);
          if (!slot || !hero) return;
          const { world, id } = slot;
          result.commit = progress.commit + 1;
          result.time = eventTime;
          const action: Action = { actor: lifetime(progress, world.metadata.gameEntity.LEVEL.name, id),
            turn: result.commitTick, command: { conn, seq, scope, openedAt } };
          result.action = action;
          commands.set(hero, action);
          const condition = hero.SEQUENCABLE?.states.condition;
          if (condition?.name === "shovelCondition" || condition?.name === "toolCondition")
            tools.set(hero, action);
          const child = world.getEntityById(result.effectId);
          if (child && child !== hero) births.set(child, action);
        });
      commandSessions.set(accountId, session);
      return session;
    },
    // A paused local clock still has to acknowledge pause and release the controls.
    drainControls(accountId: string, now: number) {
      const input = inputs.get(accountId)?.input;
      if (input) commandSessions.get(accountId)?.drain(input, sequence + 1, now, order.ordinal);
    },
    closeCommands,
    join,
    forget(accountId: string) {
      closeCommands(accountId);
      const current = actor(accountId);
      if (current) removeActor(current.world, current.player);
      seats.delete(accountId);
    },
    step,
    disconnect(accountId: string, now = wallNow) {
      closeCommands(accountId, now);
      const current = actor(accountId);
      if (!current) return;
      forgetTarget(current.world, current.world.getEntityId(current.player));
      writing(current.player[PLAYER]).connected = false;
      delete writing(current.player[PLAYER]).sight;
      const popup = current.world.getEntityById(current.player[PLAYER].popup);
      if (popup) closePopup(current.world, current.player, popup);
      if (current.player[PLAYER].interact)
        writing(current.player[PLAYER].interact!).active = undefined;
      updateWalkable(current.world, current.player[POSITION]);
      rerenderEntity(current.world, current.player);
    },
    actorId: (accountId: string) => {
      const current = actor(accountId);
      return current && current.world.getEntityId(current.player);
    },
    worldFor: (accountId: string) => actor(accountId)?.world,
    get urgentThisTick() { return lastUrgent === sequence; },
    ...createViews({ actor, inputs, local, time: () => ({ sequence, elapsed }), paths, effects, sounds }),
    save(serializing = false): HostedWorld {
      unlock();
      return {
        ...progress,
        realms: [...realms.values()].map(({ world, spawn, dormant }) => {
          const snapshot = createSnapshot(world, undefined, undefined, serializing);
          for (const [, components] of snapshot.entities) {
            if (components[PLAYER]) {
              const { admin, ...player } = components[PLAYER] as { admin?: boolean };
              components[PLAYER] = player;
            }
            if (components[LEVEL])
              delete (components[LEVEL] as { serverPlayers?: unknown }).serverPlayers;
          }
          return { snapshot, spawn, ...(dormant && { dormant }) };
        }),
      };
    },
  };
};
