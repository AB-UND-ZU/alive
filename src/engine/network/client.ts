import { createActionPreviews } from "../actionPreviews";
import { createPopupControl } from "../systems/popupInput";
import { createSoundPlayer } from "./sound";
import { createReplica } from "./replica";
import type { InputAction } from "./input";
import type { Orientation } from "../components/orientable";
import { actorTick, renewalMs } from "./axes";
import { isRealm, readNetworkFrame, Reset, utf8Bytes } from "./networkState";
import { isClaim, isWireInteger as uint, isWireRecord as record, parseClientMessage, protocolVersion, wireFields } from "./protocol";
import type { Claim, ClientMessage, CommandVerb } from "./protocol";
import type { CommandKey, CommandOutcome } from "./commandLedger";
import { serverUrl } from "./url";
import { createInputFeedback } from "./feedback";
import { createMapReceiver } from "./mapReceiver";

export { serverUrl } from "./url";
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";

type Outgoing = ClientMessage extends infer M ? M extends ClientMessage ? Omit<M, "v"> : never : never;
const envelopeMax = 64 * 1024;
const bufferedMax = 16 * 1024;
const keysMax = 16;
const bodyMax = 2 * 1024 * 1024;
const releaseFenced = new Set(["not-ready", "stale-scope", "transfer", "lease", "paused"]);
const same = (left: Orientation[], right: Orientation[]) =>
  left.length === right.length && left.every((dir, index) => dir === right[index]);

export const connectServer = (
  address: string,
  options: {
    storage?: Pick<Storage, "getItem" | "setItem">;
    username?: string;
    socket?: (url: string) => WebSocket;
    onStatus?: (status: ConnectionStatus) => void;
    onReady?: (world: ReturnType<typeof createReplica>["world"]) => void;
    onOutcome?: (outcome: CommandOutcome) => void;
    onNotSent?: (kind: InputAction["kind"]) => void;
  } = {}
) => {
  const url = serverUrl(address);
  const storage = options.storage || localStorage;
  const key = `alive.server:${url}`;
  const replica = createReplica(() => performance.now());
  const previews = createActionPreviews(replica.world);
  const feedback = createInputFeedback(replica.world);
  const map = createMapReceiver(replica.world);
  const sounds = createSoundPlayer();
  let claim: Claim | undefined;
  try {
    const value: unknown = JSON.parse(storage.getItem(key) || "null");
    if (isClaim(value)) claim = value;
  } catch { /* an invalid saved claim cannot be sent */ }

  let socket: WebSocket | undefined;
  let stopped = false, paused = false, readyOnce = false;
  let pausePending = false;
  let status: ConnectionStatus = "connecting";
  let conn: number | undefined, seq = 0, reset: Reset | undefined;
  let rev: number | null = null, tick = 0, repairAt: number | undefined;
  let full: { chunks: string[]; parts: number; bytes: number; received: number } | undefined;
  let lastState = Date.now(), lastSent = -Infinity, attempts = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let sample: ReturnType<typeof setTimeout> | undefined;
  let armed: Orientation[] = [], needsRelease = false;
  let edgeSeq: number | undefined;
  const reliable = new Map<string, CommandKey>();
  const critical = new Map<number, "pause" | "neutral">();
  const keyOf = ({ conn: id, seq: sequence }: CommandKey) => `${id}:${sequence}`;

  const notify = (next: ConnectionStatus) => {
    status = next;
    options.onStatus?.(next);
  };
  const send = (payload: Outgoing) => {
    if (socket?.readyState !== 1) return false;
    const message = { v: protocolVersion, ...payload };
    const json = JSON.stringify(message);
    const bytes = utf8Bytes(json);
    if (socket.bufferedAmount + bytes > bufferedMax || bytes > 4096) return false;
    socket.send(json);
    lastSent = Date.now();
    return true;
  };
  const command = (verb: CommandVerb, remember = false) => {
    if (stopped || status !== "connected" || conn === undefined || !reset || rev === null || repairAt !== undefined || seq >= Number.MAX_SAFE_INTEGER) return;
    const message = { type: "cmd" as const, scope: reset.scope, seq, verb };
    if (!parseClientMessage({ v: protocolVersion, ...message }) || !send(message)) return;
    const sent = seq++;
    if (remember) reliable.set(keyOf({ conn, seq: sent }), { conn, seq: sent });
    return sent;
  };
  const popup = createPopupControl(replica.world);
  const disarm = (fence = true, sequence?: number) => {
    popup.stop();
    if (fence && armed.length) needsRelease = true;
    armed = [];
    edgeSeq = undefined;
    clearTimeout(sample);
    sample = undefined;
    if (fence) replica.prediction.clear();
    else replica.prediction.release(sequence);
  };
  const detach = (discard = false) => {
    disarm();
    previews.clear();
    feedback.clear();
    map.clear();
    replica.detach(discard);
    sounds.reset();
    full = undefined;
  };
  const abandon = (current: WebSocket, code: number) => {
    if (socket !== current || stopped) return;
    socket = undefined;
    detach();
    reset = undefined;
    rev = null;
    conn = undefined;
    pausePending = paused;
    repairAt = undefined;
    critical.clear();
    if (code === 1008 || code === 1002) {
      stopped = true;
      clearInterval(timer);
      notify("rejected");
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
  const axesTimer = () => {
    if (!armed.length || !reset || paused || status !== "connected") return;
    if (edgeSeq !== undefined && socket && socket.bufferedAmount < 1024)
      send({ type: "hold", scope: reset.scope, axesEpoch: reset.axesEpoch, seq: edgeSeq });
    sample = setTimeout(axesTimer, renewalMs(actorTick(replica.world)));
  };
  const pauseCommand = () => {
    const sent = command({ kind: "pause", paused });
    if (sent === undefined || critical.size >= 32) cut();
    else {
      critical.set(sent, "pause");
      pausePending = false;
    }
  };
  const repair = (discard: boolean) => {
    if (!reset || repairAt !== undefined) return;
    if (!send({ type: "resync", view: reset.view, rev })) return cut();
    detach(discard);
    repairAt = Date.now();
  };
  const apply = (data: unknown, revision: number, at: number) => {
    if (!reset) return;
    let changed = false;
    try {
      previews.beforeFrame();
      const frame = readNetworkFrame(data, replica.world, reset, at, revision === 0);
      // Only our local actor gets the account binding already known from welcome.
      const owner = frame.snapshot.entities.find(([id]) => id === reset?.actor)?.[1];
      if (claim && owner && record(owner.PLAYER)) owner.PLAYER = { ...owner.PLAYER, accountId: claim.id };
      replica.world.metadata.localPlayerId = reset.actor;
      changed = true;
      if (!replica.receive(frame)) throw Error("Stale authoritative frame");
      sounds.receive(replica.world, frame, paused);
    } catch { repair(changed); return; }
    rev = revision;
    tick = at;
    map.applied(revision);
    feedback.applied(at);
    const confirm = previews.applied(at);
    if (confirm) connection.action(confirm);
    lastState = Date.now();
    if (!send({ type: "applied", view: reset.view, rev })) return cut();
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
    const current = (options.socket || ((target) => new WebSocket(target)))(url);
    socket = current;
    lastState = Date.now();
    lastSent = -Infinity;
    seq = 0;
    notify(readyOnce ? "reconnecting" : "connecting");
    current.onopen = () => {
      if (socket !== current || stopped) return;
      if (!send({ type: "join", claim, username: options.username })) cut();
    };
    current.onmessage = (event) => {
      if (socket !== current || stopped) return;
      try {
        if (typeof event.data !== "string" || event.data.length > envelopeMax || utf8Bytes(event.data) > envelopeMax)
          throw Error("Oversized server response");
        const message: unknown = JSON.parse(event.data);
        if (!record(message) || message.v !== protocolVersion) return cut(1002);
        if (message.type === "welcome") {
          if (conn !== undefined || !uint(message.conn) || typeof message.resumed !== "boolean" ||
            !wireFields(message, "v", "type", "conn", "id", "token", "resumed")) return cut(1002);
          const credential = { id: message.id, token: message.token };
          if (message.resumed) {
            if (!claim || claim.id !== message.id || message.token !== undefined) return cut(1002);
          } else {
            if (!isClaim(credential)) return cut(1002);
            storage.setItem(key, JSON.stringify(credential));
            claim = credential;
            reliable.clear();
          }
          conn = message.conn;
          lastState = Date.now();
          if (reliable.size) send({ type: "status", keys: [...reliable.values()] });
          return;
        }
        if (message.type === "error") {
          if (["version", "protocol", "unavailable"].includes(String(message.code))) cut(1002);
          else cut();
          return;
        }
        if (conn === undefined) return cut(1002);
        if (message.type === "reset") {
          if (!wireFields(message, "v", "type", "view", "scope", "axesEpoch", "actor", "realm", "tick", "reason") ||
            !uint(message.view) || !uint(message.scope) || !uint(message.axesEpoch) || !uint(message.actor) ||
            !isRealm(message.realm) || !uint(message.tick) ||
            !["join", "resume", "transfer", "repair"].includes(String(message.reason))) return cut(1002);
          if (reset && message.view <= reset.view) return;
          detach();
          reset = { view: message.view, scope: message.scope, axesEpoch: message.axesEpoch, actor: message.actor, realm: message.realm, tick: message.tick };
          rev = null;
          tick = message.tick;
          repairAt = undefined;
          lastState = Date.now();
        } else if (message.type === "axesReset") {
          if (reset && message.scope === reset.scope && uint(message.axesEpoch) && message.axesEpoch > reset.axesEpoch) {
            reset.axesEpoch = message.axesEpoch;
            disarm();
          }
        } else if (message.type === "fullPart") {
          if (!reset || message.view !== reset.view || repairAt !== undefined || rev !== null) return;
          if (message.rev !== 0 || message.tick !== reset.tick || !uint(message.parts, 64) || message.parts < 1 ||
            !uint(message.part, message.parts - 1) || !uint(message.bytes, bodyMax) || typeof message.data !== "string" ||
            !wireFields(message, "v", "type", "view", "rev", "tick", "part", "parts", "bytes", "data")) return repair(false);
          full ??= { chunks: [], parts: message.parts, bytes: message.bytes, received: 0 };
          if (full.parts !== message.parts || full.bytes !== message.bytes || message.part !== full.chunks.length) return repair(false);
          full.received += utf8Bytes(message.data);
          if (full.received > full.bytes) return repair(false);
          full.chunks.push(message.data);
          if (full.chunks.length === full.parts) {
            if (full.received !== full.bytes) return repair(false);
            const json = full.chunks.join("");
            full = undefined;
            try { apply(JSON.parse(json), 0, reset.tick); }
            catch { repair(false); }
          }
        } else if (message.type === "delta") {
          if (!reset || message.view !== reset.view || repairAt !== undefined) return;
          if (uint(message.rev) && rev !== null && message.rev <= rev) return;
          if (rev === null || !uint(message.rev) || message.rev !== rev + 1 || message.base !== rev ||
            !uint(message.tick) || message.tick <= tick ||
            !wireFields(message, "v", "type", "view", "rev", "base", "tick", "data")) return repair(false);
          apply(message.data, message.rev, message.tick);
        } else if (message.type === "mapPart") {
          if (reset && message.view === reset.view && repairAt === undefined) map.receive(message, rev);
        } else if (message.type === "outcome") {
          if (!uint(message.conn) || !uint(message.seq)) return cut(1002);
          const committed = message.status === "applied" || message.status === "started";
          if (message.conn === conn && committed && uint(message.commitTick))
            replica.prediction.applied(message.seq, message.commitTick);
          if (message.conn === conn && message.scope === reset?.scope)
            previews.outcome(message.seq, committed && uint(message.commitTick) ? message.commitTick : null);
          const control = message.conn === conn ? critical.get(message.seq) : undefined;
          if (control) {
            critical.delete(message.seq);
            // These neutral denials already stop the old hold at the host.
            // Other denials may leave it live, so close rather than assume.
            if (!committed && (control !== "neutral" || !releaseFenced.has(String(message.reason)))) return cut();
          }
          if (message.conn === conn && message.scope === reset?.scope && !committed) {
            replica.prediction.rejected(message.seq);
            if (message.seq === edgeSeq) {
              // A refused turn may leave the previous direction live.
              connection.move([]);
              disarm();
            }
          }
          if (reliable.delete(keyOf({ conn: message.conn, seq: message.seq }))) {
            if (message.conn === conn && message.scope === reset?.scope)
              feedback.outcome(message as CommandOutcome, tick);
            options.onOutcome?.(message as CommandOutcome);
          }
        } else if (message.type !== "pong" && message.type !== "receipt") cut(1002);
      } catch { cut(1002); }
    };
    current.onclose = ({ code }) => abandon(current, code);
    current.onerror = () => {
      if (socket !== current) return;
      cut();
    };
  }
  const timer = setInterval(() => {
    if (!socket) return;
    map.expire();
    const now = Date.now();
    if (conn === undefined && now - lastState >= 5000) return cut();
    if (repairAt !== undefined && now - repairAt >= 3000) return cut();
    if (conn !== undefined && rev === null && now - lastState >= 3000) return cut();
    if (conn !== undefined && now - lastSent >= 2000) send({ type: "ping" });
    if (conn !== undefined && !paused && now - lastState >= 15000) cut();
  }, 250);
  open();

  const connection = {
    world: replica.world,
    move(directions: Orientation[]) {
      if (!paused && popup.move(directions[0])) {
        if (!armed.length) return;
        directions = [];
      }
      if (!directions.length) {
        needsRelease = false;
        if (!armed.length || !reset) return;
        const sent = command({ kind: "axes", axesEpoch: reset.axesEpoch, mode: "neutral", dirs: [] });
        if (sent === undefined || critical.size >= 32) cut();
        else {
          critical.set(sent, "neutral");
          disarm(false, sent);
        }
        return;
      }
      if (!reset || rev === null || repairAt !== undefined || paused || status !== "connected" || needsRelease || same(armed, directions)) return;
      const sent = command({ kind: "axes", axesEpoch: reset.axesEpoch, mode: "edge", dirs: directions });
      if (sent === undefined) return cut();
      armed = [...directions];
      edgeSeq = sent;
      replica.prediction.move(armed, sent);
      clearTimeout(sample);
      sample = setTimeout(axesTimer, renewalMs(actorTick(replica.world)));
    },
    action(action: InputAction) {
      const notSent = () => {
        if (!paused && status === "connected") feedback.start(action.kind);
        options.onNotSent?.(action.kind);
      };
      if (paused || reliable.size >= keysMax) return notSent();
      if (previews.defer(action)) return;
      const plain = Object.fromEntries(Object.entries(action).filter(([, value]) => value !== undefined));
      const sent = command(plain as CommandVerb, true);
      if (sent === undefined) return notSent();
      const animation = replica.prediction.action(action.kind);
      if (!previews.start(action, sent, animation)) feedback.start(action.kind, sent);
    },
    pause(next: boolean) {
      if (paused === next) return;
      paused = next;
      pausePending = true;
      disarm();
      previews.clear();
      feedback.clear();
      sounds.reset();
      if (status === "connected" && rev !== null && repairAt === undefined) pauseCommand();
    },
    render(delta: number) { popup.render(delta); replica.render(delta); },
    reconnect() {
      if (stopped || status !== "connected") return;
      cut();
      clearTimeout(retry);
      open();
    },
    close() {
      stopped = true;
      disarm();
      previews.clear();
      feedback.clear();
      map.clear();
      clearInterval(timer);
      clearTimeout(retry);
      socket?.close();
      notify("closed");
    },
  };
  replica.world.metadata.network = connection;
  return connection;
};
