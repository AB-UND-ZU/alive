import { createReplay } from "../replay";
import { isSignal } from "../network/signals";
import { portalDuration } from "../../game/assets/warp";
import { systemsFrame } from "../../renderers/interface/clock";
import type { LevelName } from "../components/level";
import { notifyPresentations } from "../presentation";
import { createActionPreviews } from "../actionPreviews";
import { getActiveSpell } from "../systems/magic";
import { createPopupControl } from "../systems/popupInput";
import { createSoundPlayer } from "../network/sound";
import { createServerClock } from "../network/serverClock";
import { createReplica } from "../network/replica";
import type { InputAction } from "../network/input";
import type { Orientation } from "../components/orientable";
import { appendPart, commandBytes, envelopeBytes, Incoming, utf8Bytes } from "./parts";
import { isRealm, readNetworkFrame, Reset } from "../network/networkState";
import { isClaim, isWireInteger as uint, isWireRecord as record, parseClientMessage, wireFields } from ".";
import type { Claim, ClientMessage, CommandVerb } from ".";
import { maxPendingVerbs, type CommandKey, type CommandOutcome } from "../network/commandLedger";
import type { Channel } from ".";
import type { ConnectionStatus } from "../network/client";
import { createMapReceiver } from "../network/mapReceiver";

const retryMs = 2000;
const bufferedMax = 16 * 1024;

export const createClient = (
  transport: () => Channel,
  options: {
    storage?: Pick<Storage, "getItem" | "setItem">;
    username?: string;
    key?: string;
    local?: boolean;
    onStatus?: (status: ConnectionStatus) => void;
    onReady?: (world: ReturnType<typeof createReplica>["world"]) => void;
    onOutcome?: (outcome: CommandOutcome) => void;
    onNotSent?: (kind: InputAction["kind"]) => void;
  } = {}
) => {
  const { storage, key } = options;
  const replica = createReplica(options.local ? undefined : () => performance.now(), dirs => command({ kind: "axes", dirs }));
  const replay = createReplay(replica.world);
  const previews = createActionPreviews(replica.world);
  const map = createMapReceiver(replica.world);
  const sounds = createSoundPlayer();
  let claim: Claim | undefined;
  try {
    const value: unknown = JSON.parse((key && storage?.getItem(key)) || "null");
    if (isClaim(value)) claim = value;
  } catch { /* an invalid saved claim cannot be sent */ }

  let socket: Channel | undefined;
  let stopped = false, paused = false, readyOnce = false;
  let pausePending = false;
  let nextStatus = 0, nextAck = 0;
  let status: ConnectionStatus = "connecting";
  let conn: number | undefined, seq = 0, reset: Reset | undefined;
  let rev: number | null = null, tick = 0, repairAt: number | undefined;
  let parts: (Incoming & { tick: number }) | undefined;
  let lastState = Date.now(), lastPing = -Infinity, attempts = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let needsRelease = false;
  let resumeMovement = false;
  let held: Orientation[] = [];
  const reliable = new Map<string, CommandKey>();
  const serverClock = createServerClock();
  const probes = new Map<number, number>();
  let pingId = 0;
  let roundTrip = 0;
  const pauses = new Set<number>();
  const keyOf = ({ conn: id, seq: sequence }: CommandKey) => `${id}:${sequence}`;

  const notify = (next: ConnectionStatus) => {
    status = next;
    options.onStatus?.(next);
  };
  const send = (message: ClientMessage) => {
    if (!socket?.open) return false;
    const json = JSON.stringify(message);
    const bytes = utf8Bytes(json);
    if (socket.bufferedAmount + bytes > bufferedMax || bytes > commandBytes) return false;
    socket.send(json);
    return true;
  };
  const command = (verb: CommandVerb, remember = false) => {
    if (stopped || status !== "connected" || conn === undefined || !reset || rev === null || repairAt !== undefined || seq >= Number.MAX_SAFE_INTEGER) return;
    const message = { type: "cmd" as const, scope: reset.scope, seq, verb };
    if (!parseClientMessage(message) || !send(message)) return;
    const sent = seq++;
    const time = performance.now();
    replay.record(sent, verb, time, timing()?.arrival ?? replica.world.metadata.elapsed);
    if ((remember || verb.kind === "pause") && !reliable.size && !pauses.size)
      nextStatus = Date.now() + retryMs;
    if (!options.local) {
      probes.delete(sent - 32);
      probes.set(sent, time);
    }
    if (remember) reliable.set(keyOf({ conn, seq: sent }), { conn, seq: sent });
    return sent;
  };
  const queryPending = () => {
    if (conn === undefined) return;
    const keys = [...reliable.values()];
    for (const seq of pauses) keys.push({ conn, seq });
    if (keys.length) send({ type: "status", keys: keys.slice(0, maxPendingVerbs) });
    nextStatus = Date.now() + retryMs;
  };
  const popup = createPopupControl(replica.world);
  const ping = () => {
    const at = performance.now();
    if (conn !== undefined && at - lastPing >= 1000 && send({ type: "ping", id: ++pingId }))
      lastPing = at;
  };
  const timing = () => options.local ? undefined : serverClock.read(performance.now(), replica.world.metadata.elapsed);
  const inputLead = () => {
    const sample = timing();
    return sample ? sample.arrival - replica.world.metadata.elapsed : 0;
  };
  const disarm = (keepHeld = false) => {
    popup.stop();
    resumeMovement = keepHeld;
    if (!keepHeld) {
      if (held.length) needsRelease = true;
      held = [];
    }
    replica.prediction.clear();
  };
  let departure: { level: LevelName; at: number } | undefined;
  let loading: LevelName | undefined;
  const showLoading = (level?: LevelName) => {
    if (level === loading) return;
    loading = level;
    notifyPresentations(replica.world);
  };
  const clearView = (keepHeld = false) => {
    disarm(keepHeld);
    replay.clear();
    previews.clear();
    map.clear();
    sounds.reset(keepHeld);
    parts = undefined;
  };
  const reject = () => {
    stopped = true;
    clearInterval(timer);
    notify("rejected");
  };
  const abandon = (current: Channel, code: number) => {
    if (socket !== current || stopped) return;
    socket = undefined;
    departure = undefined;
    showLoading();
    clearView();
    reset = undefined;
    rev = null;
    conn = undefined;
    pausePending = paused;
    repairAt = undefined;
    pauses.clear();
    if (code === 1008 || code === 1002) {
      reject();
    } else {
      notify("reconnecting");
      retry = setTimeout(open, Math.min(5000, 250 * ++attempts));
    }
  };
  const cut = (code = 1013) => {
    const current = socket;
    if (!current) return;
    abandon(current, code);
    current.close(code === 1013 ? 4001 : 4002);
  };
  const pauseCommand = () => {
    const sent = command({ kind: "pause", paused });
    if (sent === undefined || pauses.size >= 32) cut();
    else {
      pauses.add(sent);
      pausePending = false;
    }
  };
  const repair = (discard: boolean) => {
    if (!reset || repairAt !== undefined) return;
    if (!send({ type: "resync", view: reset.view, rev })) return cut();
    clearView(true);
    replica.detach(discard);
    repairAt = Date.now();
  };
  const apply = (data: unknown, revision: number, at: number, local = false) => {
    if (!reset) return;
    let changed = false;
    let pending: InputAction[] | undefined;
    try {
      previews.beforeFrame();
      const frame = readNetworkFrame(data, replica.world, reset, at, revision === 0 && reset.baseTick === undefined, local);
      // Only our local actor gets the account binding already known from welcome.
      const owner = frame.snapshot.entities.find(([id]) => id === reset?.actor)?.[1];
      if (!options.local && claim && owner && record(owner.PLAYER)) owner.PLAYER = { ...owner.PLAYER, accountId: claim.id };
      // Keep the last complete scene and its camera while a transfer is in flight.
      if (revision === 0) {
        // Death and revival replace the actor, but the same camera is
        // still following the flight. The replica resets actor state itself.
        const { localPlayerId, gameEntity } = replica.world.metadata;
        const previous = localPlayerId !== undefined && replica.world.getEntityById(localPlayerId)?.PLAYER;
        const replacement = previous && localPlayerId !== reset.actor && gameEntity.LEVEL.name === reset.realm &&
          frame.sequence > replica.sequence && owner && record(owner.PLAYER) && previous.ghost !== owner.PLAYER.ghost;
        if (reset.baseTick !== undefined && !replacement) throw Error("Invalid actor replacement");
        if (!replacement) replica.detach();
      }
      replica.world.metadata.localPlayerId = reset.actor;
      changed = true;
      // Restore the pending reader before the camera and listeners sample it.
      if (!replica.receive(frame, () => { pending = previews.applied(at); }))
        throw Error("Stale authoritative frame");
      replay.install(reset, at, frame.motion?.axisSeq ?? -1);
      sounds.receive(replica.world, frame, paused, !local ? serverClock.read(performance.now(), frame.serverTime)?.time : undefined, conn, reset.scope);
    } catch { repair(changed); return; }
    rev = revision;
    tick = at;
    map.applied(revision);
    const actor = replica.world.getEntityById(reset.actor);
    const portal = !options.local && actor?.SEQUENCABLE?.states.portal;
    if (portal && "level" in portal.args.destination) {
      if (!departure) disarm();
      departure = {
        level: portal.args.destination.level,
        at: replica.world.metadata.elapsed - portal.elapsed + portalDuration,
      };
    } else {
      departure = undefined;
      showLoading();
    }
    if (actor?.PLAYER && !actor.MOVABLE && getActiveSpell(replica.world, actor, "castDash")) {
      // The dash temporarily takes the movement clock off the player.
      if (!resumeMovement) disarm(true);
    } else if (resumeMovement) {
      resumeMovement = false;
      const player = actor?.PLAYER;
      // Start on the new clock. Never replay a buffered tap or a command.
      if (player && !player.popup && !player.mount && !player.ghost) replica.prediction.move(held);
      else held = [];
    }
    if (pending) for (const action of pending) connection.action(action);
    lastState = Date.now();
    if (!send({ type: "applied", view: reset.view, rev })) return cut();
    nextAck = lastState + retryMs;
    if (status !== "connected") {
      attempts = 0;
      notify("connected");
    }
    if (pausePending) pauseCommand();
    if (!readyOnce && !stopped && socket) {
      readyOnce = true;
      options.onReady?.(replica.world);
    }
  };

  function open() {
    if (stopped) return;
    let current: Channel;
    try {
      current = transport();
    } catch {
      reject();
      return;
    }
    socket = current;
    lastState = Date.now();
    lastPing = -Infinity;
    probes.clear();
    serverClock.clear();
    seq = 0;
    notify(readyOnce ? "reconnecting" : "connecting");
    const onOpen = () => {
      if (socket !== current || stopped) return;
      if (!send({ type: "join", claim, username: options.username })) cut();
    };
    const onMessage = (data: unknown) => {
      if (socket !== current || stopped) return;
      try {
        if (typeof data !== "string" || data.length > envelopeBytes || utf8Bytes(data) > envelopeBytes)
          throw Error("Oversized server response");
        const message: unknown = JSON.parse(data);
        if (!record(message)) return cut(1002);
        if (message.type === "welcome") {
          if (conn !== undefined || !uint(message.conn) || typeof message.resumed !== "boolean" ||
            !wireFields(message, "type", "conn", "id", "token", "resumed")) return cut(1002);
          const credential = { id: message.id, token: message.token };
          if (message.resumed) {
            if (!claim || claim.id !== message.id || message.token !== undefined) return cut(1002);
          } else {
            if (!isClaim(credential)) return cut(1002);
            if (key) storage?.setItem(key, JSON.stringify(credential));
            claim = credential;
            reliable.clear();
          }
          conn = message.conn;
          roundTrip = 0;
          lastState = Date.now();
          if (!options.local) ping();
          if (reliable.size) queryPending();
          return;
        }
        if (message.type === "error") {
          if (["protocol", "unavailable"].includes(String(message.code))) cut(1002);
          else cut();
          return;
        }
        // A resumed stream can lose the welcome before its first snapshot.
        // Never install that view without the connection binding.
        if (conn === undefined && claim && (message.type === "reset" || message.type === "fullPart"))
          return cut();
        if (conn === undefined) return cut(1002);
        if (message.type === "hint") {
          if (!reset || message.view !== reset.view || message.scope !== reset.scope ||
              repairAt !== undefined || rev === null || paused) return;
          if (!uint(message.tick) || message.tick <= tick || !uint(message.commit) || !uint(message.epoch) ||
              typeof message.time !== "number" || !Number.isFinite(message.time) ||
              !Array.isArray(message.rows) || message.rows.length > 64 || !message.rows.every(isSignal)) return;
          replica.hint(message.tick, message.rows);
          return;
        }
        if (message.type === "reset") {
          if (!wireFields(message, "type", "view", "scope", "actor", "realm", "tick", "reason", "baseTick") ||
            (message.baseTick !== undefined && (!uint(message.baseTick) || message.reason !== "transfer")) ||
            !uint(message.view) || !uint(message.scope) || !uint(message.actor) ||
            !isRealm(message.realm) || !uint(message.tick) ||
            !["join", "resume", "transfer", "repair"].includes(String(message.reason))) return cut(1002);
          if (reset && message.view <= reset.view) return;
          if (message.reason === "transfer" && reset && reset.realm !== message.realm)
            showLoading(message.realm);
          clearView(message.reason === "repair" && reset?.scope === message.scope &&
            reset.actor === message.actor && reset.realm === message.realm);
          // A missed final delta must be repaired before installing a replacement actor.
          const missingBase = message.baseTick !== undefined &&
            (!reset || rev === null || reset.realm !== message.realm || message.baseTick !== tick || repairAt !== undefined);
          reset = { view: message.view, scope: message.scope, actor: message.actor, realm: message.realm, tick: message.tick, baseTick: message.baseTick };
          rev = null;
          tick = message.tick;
          repairAt = undefined;
          if (missingBase) return repair(false);
          lastState = Date.now();
        } else if (message.type === "fullPart" || message.type === "deltaPart") {
          if (!reset || message.view !== reset.view || repairAt !== undefined) return;
          const initial = message.type === "fullPart";
          if (initial && rev !== null) return;
          if (!uint(message.tick) || (parts && parts.tick !== message.tick))
            return repair(false);
          const revision = (rev ?? -1) + 1;
          if (message.rev !== revision ||
              (initial ? message.tick !== reset.tick : rev === null || message.tick <= tick))
            return repair(false);
          const body = appendPart(message, parts);
          if (!body) return repair(false);
          parts = Object.assign(body, { tick: message.tick });
          lastState = Date.now();
          if (body.chunks.length === body.parts) {
            parts = undefined;
            try { apply(JSON.parse(body.chunks.join("")), revision, message.tick); }
            catch { repair(false); }
          }
        } else if (message.type === "delta") {
          if (!reset || message.view !== reset.view || repairAt !== undefined) return;
          if (uint(message.rev) && rev !== null && message.rev <= rev) return;
          if (parts || rev === null || !uint(message.rev) || message.rev !== rev + 1 || message.base !== rev ||
            !uint(message.tick) || message.tick <= tick ||
            !wireFields(message, "type", "view", "rev", "base", "tick", "data")) return repair(false);
          apply(message.data, message.rev, message.tick);
        } else if (message.type === "mapPart") {
          if (reset && message.view === reset.view && repairAt === undefined) map.receive(message, rev);
        } else if (message.type === "outcome") {
          if (!uint(message.conn) || !uint(message.seq)) return cut(1002);
          const committed = message.status === "applied" || message.status === "started";
          const matching = message.conn === conn && message.scope === reset?.scope && uint(message.scope);
          const result = committed && uint(message.commitTick) ? message.commitTick : null;
          if (matching) replay.settle(message.seq, message.scope as number, result);
          if (matching && committed && uint(message.commitTick))
            replica.prediction.applied(message.seq, message.commitTick);
          if (matching) {
            if (result === null) sounds.cancel(message.seq);
            previews.outcome(message.seq, result, uint(message.effectId) ? message.effectId : undefined);
            if (result !== null && result <= tick)
              for (const action of previews.applied(tick) ?? []) connection.action(action);
          }
          if (message.conn === conn && pauses.delete(message.seq) && !committed) return cut();
          if (message.conn === conn && message.scope === reset?.scope && !committed)
            replica.prediction.rejected(message.seq);
          if (reliable.delete(keyOf({ conn: message.conn, seq: message.seq }))) {
            options.onOutcome?.(message as CommandOutcome);
            // An unknown command on this connection may never have reached
            // the host. Resume with a fresh sequence instead of replaying it.
            if (message.conn === conn && message.status === "unknown") return cut();
          }
        } else if (message.type === "receipt") {
          if (message.conn !== conn || !uint(message.seq) || !uint(message.assignedTick)) return;
          if (uint(message.ordinal) && typeof message.time === "number" && Number.isFinite(message.time))
            replay.receipt(message.seq, message.assignedTick, message.ordinal, message.time);
          const sent = probes.get(message.seq);
          if (sent === undefined) return;
          probes.delete(message.seq);
          const now = performance.now();
          roundTrip = now - sent;
          serverClock.sample(sent, now, message.time, message.backlog);
          if (typeof message.time === "number" && Number.isFinite(message.time))
            replica.prediction.assigned(message.seq, message.time);
        } else if (message.type === "pong") {
          if (message.id !== pingId || !uint(message.tick) || !Number.isFinite(lastPing)) return;
          serverClock.sample(lastPing, performance.now(), message.time, message.backlog);
        } else cut(1002);
      } catch { cut(1002); }
    };
    current.listen({
      open: onOpen,
      message: onMessage,
      state: (view, revision, at, body) => {
        if (!options.local || stopped || socket !== current || !reset || view !== reset.view || repairAt !== undefined) return;
        if (revision !== (rev ?? -1) + 1 || (rev === null ? at !== reset.tick : at <= tick)) return repair(false);
        apply(body, revision, at, true);
      },
      close: code => abandon(current, code),
      error: () => { if (socket === current) cut(); },
    });
  }
  const timer = options.local ? undefined : setInterval(() => {
    if (!socket) return;
    const now = Date.now();
    if (conn === undefined && now - lastState >= 5000) return cut();
    if (repairAt !== undefined && now - repairAt >= 3000) return cut();
    if (reset && rev !== null && repairAt === undefined && map.retry(now))
      send({ type: "resync", view: reset.view, rev, mapOnly: true });
    ping();
    if ((reliable.size || pauses.size) && now >= nextStatus) queryPending();
    if (reset && repairAt === undefined) {
      // A multipart sender waits for the final ACK before sending more.
      if ((rev === null || parts) && now - lastState >= 2500) return repair(false);
      if (rev !== null && !parts && now >= nextAck) {
        send({ type: "applied", view: reset.view, rev });
        nextAck = now + retryMs;
      }
    }
    if (conn !== undefined && !reset && now - lastState >= 3000) return cut();
    if (conn !== undefined && !paused && now - lastState >= 15000) cut();
  }, 250);

  const connection = {
    world: replica.world,
    get loading() { return loading; },
    move(directions: Orientation[]) {
      if (!directions.length) needsRelease = false;
      if (paused || departure || needsRelease || status !== "connected" || (rev === null && !resumeMovement)) return;
      held = !resumeMovement && popup.move(directions[0]) ? [] : [...directions];
      if (!resumeMovement) replica.prediction.move(held, inputLead());
    },
    action(action: InputAction) {
      const notSent = () => options.onNotSent?.(action.kind);
      if (paused || departure || reliable.size + previews.pending >= maxPendingVerbs) return notSent();
      if (previews.defer(action)) return;
      const plain = Object.fromEntries(Object.entries(action).filter(([, value]) => value !== undefined));
      const direction = replica.prediction.direction;
      if (direction && (action.kind === "spell" || action.kind === "skill")) plain.direction = direction;
      const sent = command(plain as CommandVerb, true);
      if (sent === undefined) return notSent();
      const cast = action.kind === "spell" || action.kind === "skill";
      const sample = cast && !options.local && timing();
      if (sample && (action.kind === "spell" || !replica.world.getEntityById(reset?.actor)?.ACTIONABLE?.toolEquipped)) {
        let finish: ReturnType<typeof replica.prediction.action>;
        replica.prediction.reserve(sent, inputLead());
        const cancel = replay.queue(sent, () => {
          finish = replica.prediction.action(action.kind, sent, 0, { direction });
        });
        previews.start(action, sent, (rejected, id) => {
          cancel?.();
          finish?.(rejected, id);
        });
        return;
      }
      const animation = replica.prediction.action(action.kind, sent, inputLead());
      previews.start(action, sent, animation);
    },
    pause(next: boolean) {
      if (paused === next) return;
      paused = next;
      pausePending = true;
      disarm();
      replay.clear();
      previews.clear();
      // The local clock stops, so the first frame after resume contains fresh sounds.
      if (!options.local) sounds.reset(true);
      else if (next) sounds.cancel();
      if (status === "connected" && rev !== null && repairAt === undefined) pauseCommand();
    },
    render(delta: number) {
      if (rev === null || repairAt !== undefined) return;
      if (replay.size) replay.advance(timing()?.arrival ?? replica.world.metadata.elapsed);
      popup.render(delta);
      if (!paused) sounds.advance(delta);
      const through = replica.render(delta, roundTrip, timing());
      // Paint before generation can block the host, even if the transfer reset is late.
      if (departure && through !== undefined && through >= departure.at - systemsFrame)
        showLoading(departure.level);
    },
    reconnect() {
      if (stopped || status !== "connected") return;
      cut();
      clearTimeout(retry);
      open();
    },
    close() {
      stopped = true;
      departure = undefined;
      showLoading();
      disarm();
      replay.clear();
      previews.clear();
      map.clear();
      sounds.reset();
      clearInterval(timer);
      clearTimeout(retry);
      socket?.close();
      notify("closed");
    },
  };
  replica.world.metadata.network = connection;
  open();
  return connection;
};
