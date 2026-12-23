import { connectServer } from "./client";
import { createAreaWorld, assertHero, advance } from "../../testing/harness";
import { createSnapshot } from "../snapshot";
import { encodeWireState } from "./codec";
import { getInteraction } from "../players";

class Socket {
  readyState = 1;
  bufferedAmount = 0;
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number }) => void;
  onerror?: () => void;
  messages: Record<string, unknown>[] = [];
  send(data: string) { this.messages.push(JSON.parse(data)); }
  receive(message: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify({ v: 2, ...message }) });
  }
  close(code = 1000) { this.readyState = 3; this.onclose?.({ code }); }
}

const setup = (username?: string) => {
  const sockets: Socket[] = [];
  const store = new Map<string, string>();
  const onReady = jest.fn();
  const onStatus = jest.fn();
  const connection = connectServer("127.0.0.1:3001", {
    username,
    storage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
    socket: () => { const socket = new Socket(); sockets.push(socket); return socket as unknown as WebSocket; },
    onReady,
    onStatus,
  });
  const socket = sockets[0];
  socket.onopen?.();
  const world = createAreaWorld("|       |\n| ♀     |\n|       |");
  advance(world, 2500);
  const snapshot = createSnapshot(world, true);
  const actor = world.getEntityId(assertHero(world));
  const realm = world.metadata.gameEntity.LEVEL.name;
  const body = { snapshot, removed: [], removedComponents: [], cells: [], visibleCells: [], motion: null, events: [] };
  const json = JSON.stringify(encodeWireState(body));
  const welcome = (peer: Socket, conn = 1) => peer.receive({ type: "welcome", id: "local-seat", conn, resumed: conn > 1,
    ...(conn === 1 ? { token: "a".repeat(43) } : {}) });
  const reset = (peer: Socket, view = 1, scope = 1, reason = "join") => peer.receive({ type: "reset", view, scope,
    axesEpoch: 0, actor, realm, tick: 20, reason });
  const full = (peer: Socket, view = 1, data = json) => {
    const parts = data.match(/[\s\S]{1,20000}/g) ?? [];
    parts.forEach((value, part) => peer.receive({ type: "fullPart", view, rev: 0, tick: 20,
      part, parts: parts.length, bytes: Buffer.byteLength(data), data: value }));
  };
  const ready = () => { welcome(socket); reset(socket); full(socket); };
  return { connection, socket, sockets, onReady, onStatus, actor, body, store, ready, welcome, reset, full };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("keeps the owner's native interaction available without sending account bindings in state", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const interact = { position: { x: 2, y: 1 }, size: { x: 1, y: 1 }, origin: { x: 1, y: 1 }, active: actor };
    const member = body.snapshot.entities.find(([id]) => id === actor)![1];
    const data = encodeWireState({ ...body, cells: null, visibleCells: null, snapshot: { ...body.snapshot,
      entities: [[actor, { PLAYER: { ...member.PLAYER as object, interact } }]],
    }});
    socket.receive({ type: "delta", view: 1, base: 0, rev: 1, tick: 21, data });
    const hero = connection.world.assertByIdAndComponents(actor, ["PLAYER"]);
    expect(getInteraction(connection.world, hero)).toEqual(interact);
  } finally { connection.close(); }
});

it("uses v2, starts controls only after applying a complete full, and repairs a gap without ACKing it", () => {
  const { connection, socket, actor, ready, reset, full, body, onReady, onStatus } = setup();
  try {
    expect(socket.messages[0]).toEqual({ v: 2, type: "join" });
    connection.action({ kind: "stats" });
    expect(socket.messages).toHaveLength(1);
    ready();
    expect(connection.world.getEntityById(actor)?.PLAYER).toBeDefined();
    expect(socket.messages).toContainEqual({ v: 2, type: "applied", view: 1, rev: 0 });
    socket.receive({ type: "delta", view: 1, base: 1, rev: 2, tick: 22, data: encodeWireState(body) });
    expect(socket.messages.at(-1)).toEqual({ v: 2, type: "resync", view: 1, rev: 0 });
    expect(connection.world.metadata.localPlayerId).toBeUndefined();
    expect(onStatus.mock.calls).toEqual([["connecting"], ["connected"]]);
    connection.action({ kind: "stats" });
    expect(socket.messages.at(-1)).toEqual({ v: 2, type: "resync", view: 1, rev: 0 });
    reset(socket, 2, 1, "repair");
    full(socket, 2);
    expect(connection.world.metadata.localPlayerId).toBe(actor);
    expect(socket.messages).toContainEqual({ v: 2, type: "applied", view: 2, rev: 0 });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onStatus.mock.calls).toEqual([["connecting"], ["connected"]]);
  } finally { connection.close(); }
});

it("repeats once per input clock without renders or acknowledgments, and old grants never re-arm", () => {
  const { connection, socket, ready, actor } = setup();
  try {
    ready();
    const position = { ...connection.world.getEntityById(actor)?.POSITION };
    connection.move(["right"]);
    jest.advanceTimersByTime(340);
    const axes = () => socket.messages.filter((message) => message.type === "cmd");
    expect(axes()).toHaveLength(11);
    expect(axes()[0]).toMatchObject({ seq: 0, scope: 1, verb: { kind: "axes", mode: "edge", dirs: ["right"], axesEpoch: 0 } });
    expect(axes().slice(1).map((cmd) => cmd.verb)).toEqual(Array(10).fill({ kind: "axes", mode: "refresh", dirs: ["right"], axesEpoch: 0 }));
    expect(connection.world.getEntityById(actor)?.POSITION).toEqual(position);
    socket.receive({ type: "axesReset", scope: 1, axesEpoch: 1, tick: 40 });
    connection.move(["right"]);
    jest.advanceTimersByTime(340);
    expect(axes()).toHaveLength(11);
    connection.move([]);
    connection.move(["right"]);
    expect(axes().at(-1)).toMatchObject({ seq: 11, verb: { mode: "edge", axesEpoch: 1 } });
    connection.move([]);
    expect(axes().at(-1)).toMatchObject({ seq: 12, verb: { mode: "neutral", axesEpoch: 1 } });
    jest.advanceTimersByTime(340);
    expect(axes()).toHaveLength(13);
  } finally { connection.close(); }
});

it("queries prior reliable outcomes on a resumed connection without replaying them", () => {
  const { connection, socket, sockets, ready, welcome, reset, full } = setup();
  try {
    ready();
    connection.action({ kind: "stats" });
    connection.move(["down"]);
    socket.close(1006);
    jest.advanceTimersByTime(300);
    const next = sockets[1];
    next.onopen?.();
    expect(next.messages[0]).toMatchObject({ v: 2, type: "join", claim: { id: "local-seat" } });
    welcome(next, 2);
    reset(next, 2, 2, "resume");
    full(next, 2);
    jest.advanceTimersByTime(340);
    expect(next.messages).toContainEqual({ v: 2, type: "status", keys: [{ conn: 1, seq: 0 }] });
    expect(next.messages.filter(({ type }) => type === "cmd")).toEqual([]);
  } finally { connection.close(); }
});

it("applies only the current lineage and requests repair after an invalid native anchor", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const updated = { ...body, cells: null, visibleCells: null, snapshot: { ...body.snapshot,
      entities: [[actor, { POSITION: { x: 2, y: 1 } }]],
    }};
    socket.receive({ type: "delta", view: 0, base: 0, rev: 1, tick: 21, data: encodeWireState(updated) });
    expect(connection.world.getEntityById(actor)?.POSITION).toEqual({ x: 1, y: 1 });
    socket.receive({ type: "delta", view: 1, base: 0, rev: 1, tick: 21, data: encodeWireState(updated) });
    expect(connection.world.getEntityById(actor)?.POSITION).toEqual({ x: 2, y: 1 });
    expect(socket.messages.at(-1)).toEqual({ v: 2, type: "applied", view: 1, rev: 1 });
    const bad = { ...updated, snapshot: { ...updated.snapshot, entities: [] }, removed: [actor] };
    socket.receive({ type: "delta", view: 1, base: 1, rev: 2, tick: 22, data: encodeWireState(bad) });
    expect(socket.messages.at(-1)).toEqual({ v: 2, type: "resync", view: 1, rev: 1 });
    expect(connection.world.metadata.localPlayerId).toBeUndefined();
  } finally { connection.close(); }
});

it("explicitly reconnects the existing view without replaying armed or pending commands", () => {
  const { connection, socket, sockets, ready, welcome, reset, full, onReady, actor } = setup();
  try {
    ready();
    connection.action({ kind: "stats" });
    connection.move(["right"]);
    connection.reconnect();
    expect(socket.readyState).toBe(3);
    expect(sockets).toHaveLength(2);
    const next = sockets[1];
    next.onopen?.();
    expect(next.messages[0]).toMatchObject({ type: "join", claim: { id: "local-seat" } });
    welcome(next, 2);
    reset(next, 2, 2, "resume");
    full(next, 2);
    jest.advanceTimersByTime(350);
    expect(sockets).toHaveLength(2);
    expect(next.messages).toContainEqual({ v: 2, type: "applied", view: 2, rev: 0 });
    expect(next.messages.filter(({ type }) => type === "cmd")).toEqual([]);
    expect(connection.world.metadata.localPlayerId).toBe(actor);
    expect(onReady).toHaveBeenCalledTimes(1);
  } finally { connection.close(); }
});

it.each(["not-ready", "stale-scope", "transfer", "lease", "paused"])(
  "keeps the transport when the server has already fenced a pending release (%s)", (reason) => {
  const { connection, socket, ready, reset, full, onStatus } = setup();
  try {
    ready();
    connection.move(["right"]);
    connection.move([]);
    expect(socket.messages.at(-1)).toMatchObject({ seq: 1, verb: { kind: "axes", mode: "neutral" } });
    socket.receive({ type: "outcome", conn: 1, seq: 1, scope: 1, status: "rejected",
      reason, attemptTick: null, commitTick: null });
    expect(socket.readyState).toBe(1);
    reset(socket, 2, 1, "repair");
    full(socket, 2);
    expect(socket.messages.at(-1)).toEqual({ type: "applied", v: 2, view: 2, rev: 0 });
    expect(onStatus.mock.calls).toEqual([["connecting"], ["connected"]]);
  } finally { connection.close(); }
});

it("closes when a release was refused without a server-side fence", () => {
  const { connection, socket, ready, onStatus } = setup();
  try {
    ready();
    connection.move(["right"]);
    connection.move([]);
    socket.receive({ type: "outcome", conn: 1, seq: 1, scope: 1, status: "rejected",
      reason: "busy", attemptTick: null, commitTick: null });
    expect(socket.readyState).toBe(3);
    expect(onStatus).toHaveBeenLastCalledWith("reconnecting");
  } finally { connection.close(); }
});

it("does not expose a partial full or acknowledge a corrupt transfer", () => {
  const { connection, socket, full, reset, welcome, onReady } = setup();
  try {
    welcome(socket);
    reset(socket);
    socket.receive({ type: "fullPart", view: 1, part: 0, parts: 2, bytes: 5, rev: 0, tick: 20, data: "{" });
    expect(onReady).not.toHaveBeenCalled();
    socket.receive({ type: "fullPart", view: 1, part: 1, parts: 2, bytes: 5, rev: 0, tick: 20, data: "}" });
    expect(socket.messages.at(-1)).toEqual({ v: 2, type: "resync", view: 1, rev: null });
    expect(onReady).not.toHaveBeenCalled();
    reset(socket, 2, 1, "repair");
    full(socket, 2);
    expect(onReady).toHaveBeenCalledTimes(1);
  } finally { connection.close(); }
});

it("separates pause and liveness from state ACKs and suppresses paused controls", () => {
  const { connection, socket, ready } = setup("Alice");
  try {
    expect(socket.messages[0]).toEqual({ v: 2, type: "join", username: "Alice" });
    ready();
    connection.pause(true);
    connection.move(["down"]);
    connection.action({ kind: "interact" });
    jest.advanceTimersByTime(6000);
    expect(socket.messages.filter(({ type }) => type === "cmd")).toEqual([
      { v: 2, type: "cmd", scope: 1, seq: 0, verb: { kind: "pause", paused: true } },
    ]);
    expect(socket.messages).toContainEqual({ v: 2, type: "ping" });
    expect(socket.readyState).toBe(1);
    connection.pause(false);
    expect(socket.messages.at(-1)).toMatchObject({ type: "cmd", seq: 1, verb: { kind: "pause", paused: false } });
  } finally { connection.close(); }
});

it("retires an offline or stalled socket without waiting for a browser close event", () => {
  const { connection, socket, sockets, onStatus, welcome, reset, full } = setup();
  try {
    socket.close = () => {};
    jest.advanceTimersByTime(5500);
    expect(sockets).toHaveLength(2);
    const second = sockets[1];
    second.close = () => {};
    second.onerror?.();
    jest.advanceTimersByTime(500);
    expect(sockets).toHaveLength(3);
    const third = sockets[2];
    third.onopen?.();
    welcome(third);
    reset(third);
    full(third);
    expect(onStatus).toHaveBeenLastCalledWith("connected");
    socket.onopen?.();
    expect(socket.messages).toHaveLength(1);
  } finally { connection.close(); }
});

it("rejects an incompatible protocol without falling back or retrying", () => {
  const { connection, socket, sockets, onStatus } = setup();
  try {
    socket.receive({ v: 1, type: "welcome", id: "legacy" });
    jest.advanceTimersByTime(10000);
    expect(sockets).toHaveLength(1);
    expect(onStatus).toHaveBeenLastCalledWith("rejected");
  } finally { connection.close(); }
});
