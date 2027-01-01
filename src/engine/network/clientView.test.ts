import { connectServer } from "./client";
import { createAreaWorld, assertHero, advance } from "../../testing/harness";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { encodeWireState } from "./codec";
import { displayTurn } from "../presentation";
import { systemsFrame } from "../../renderers/interface/clock";
import { getInteraction } from "../players";
import { getRenderedPosition, getMotion, sampleMotion } from "../motion";
import { mapView } from "../mapPresentation";
import { none } from "../../game/assets/sprites";
import { getSceneFrame } from "../../renderers/interface/frame";
import { getTerminalFrame } from "../../renderers/terminal/screen";
import { frameToText } from "../../renderers/terminal/frame";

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
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  close(code = 1000) { this.readyState = 3; this.onclose?.({ code }); }
}

const setup = (username?: string, areaSize?: number) => {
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
  const world = createAreaWorld("|       |\n| ♀     |\n|       |", { size: areaSize });
  advance(world, 2500);
  const actor = world.getEntityId(assertHero(world));
  const snapshot = createSnapshot(world, selectNetworkView(world, actor));
  const realm = world.metadata.gameEntity.LEVEL.name;
  const { size, initialized } = world.metadata.gameEntity.LEVEL;
  const cells = initialized.flatMap((column, x) => column.flatMap((known, y) => known ? [x * size + y] : []));
  const body = { time: 20 * systemsFrame, next: 1050, snapshot, removed: [], removedComponents: [], cells, visibleCells: [], motion: null, events: [] };
  const json = JSON.stringify(encodeWireState(body));
  const welcome = (peer: Socket, conn = 1) => peer.receive({ type: "welcome", id: "local-seat", conn, resumed: conn > 1,
    ...(conn === 1 ? { token: "a".repeat(43) } : {}) });
  const reset = (peer: Socket, view = 1, scope = 1, reason = "join") => peer.receive({ type: "reset", view, scope,
    actor, realm, tick: 20, reason });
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

it("ignores movement before the first world and accepts the first press after joining", () => {
  const { connection, socket, ready } = setup();
  try {
    connection.move(["right"]);
    connection.move([]);
    expect(socket.messages.map(message => message.type)).toEqual(["join"]);
    ready();
    connection.move(["right"]);
    connection.render(34);
    expect(socket.messages.at(-1)).toMatchObject({
      type: "cmd", seq: 0, verb: { kind: "axes", dirs: ["right"] },
    });
  } finally { connection.close(); }
});

it("requests repair before installing a future movement sample", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    socket.receive({ type: "delta", view: 1, base: 0, rev: 1, tick: 21,
      data: encodeWireState({ ...body, waypoints: [[22, actor, 0]] }) });
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 0 });
  } finally { connection.close(); }
});

it("updates sight relative to the installed mask and leaves it intact on an invalid removal", () => {
  const { connection, socket, ready, body } = setup();
  try {
    ready();
    const [first, second, third] = body.cells;
    const delta = { ...body, cells: null, snapshot: { ...body.snapshot, entities: [] } };
    const apply = (rev: number, patch: object) => socket.receive({ type: "delta", view: 1,
      base: rev - 1, rev, tick: 20 + rev, data: encodeWireState({ ...delta, ...patch }) });
    apply(1, { visibleCells: [first, second] });
    apply(2, { visibleCells: null, sight: [[first], [third]] });
    expect(connection.world.metadata.visibleCells).toEqual(new Set([second, third]));
    expect(socket.messages.at(-1)).toEqual({ type: "applied", view: 1, rev: 2 });
    apply(3, { visibleCells: null, sight: [[first], []] });
    expect(connection.world.metadata.visibleCells).toEqual(new Set([second, third]));
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 2 });
  } finally { connection.close(); }
});

it("applies an exact sequence clock only to a validated retained state", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const pointer = connection.world.assertById(actor).SEQUENCABLE!.states.pointer!;
    const delta = { ...body, cells: null, visibleCells: null, snapshot: { ...body.snapshot, entities: [] } };
    const at = pointer.elapsed + 100.125;
    socket.receive({ type: "delta", view: 1, base: 0, rev: 1, tick: 21,
      data: encodeWireState({ ...delta, clocks: [[actor, "pointer", at]] }) });
    expect(pointer.elapsed).toBe(at);
    expect(connection.world.assertById(actor).SEQUENCABLE?.states.pointer).toBe(pointer);
    expect(socket.messages.at(-1)).toEqual({ type: "applied", view: 1, rev: 1 });

    socket.receive({ type: "delta", view: 1, base: 1, rev: 2, tick: 22,
      data: encodeWireState({ ...delta, clocks: [[actor, "pointer", 42], [actor, "pointer", 43]] }) });
    expect(pointer.elapsed).toBe(at);
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 1 });
  } finally { connection.close(); }
});

it("updates retained dialog timing without accepting a change to its text", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const args = { text: [none], timestamp: 0, active: true, lengthOffset: 0,
      isDialog: true, isIdle: false, isEnemy: false, overridden: false };
    const dialog = { name: "dialogText" as const, args: { ...args }, initialArgs: args,
      particles: {}, elapsed: 9.5, started: 0, reference: 1 };
    const apply = (rev: number, patch: object) => socket.receive({ type: "delta", view: 1,
      base: rev - 1, rev, tick: 20 + rev, data: encodeWireState({ ...body, cells: null, visibleCells: null,
        snapshot: { ...body.snapshot, entities: [] }, ...patch }) });
    apply(1, { snapshot: { ...body.snapshot, entities: [[actor, { SEQUENCABLE: { states: { dialog } } }]] } });
    const retained = connection.world.assertById(actor).SEQUENCABLE!.states.dialog!;
    apply(2, { clocks: [[actor, "dialog", 101.25, { timestamp: 99.25, active: false }]] });
    expect(retained.elapsed).toBe(101.25);
    expect(retained.args).toEqual({ ...args, timestamp: 99.25, active: false });
    expect(retained.args.text).toBe(retained.initialArgs!.text);
    expect(socket.messages.at(-1)).toEqual({ type: "applied", view: 1, rev: 2 });
    apply(3, { clocks: [[actor, "dialog", 150, { text: [] }]] });
    expect(retained.elapsed).toBe(101.25);
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 2 });
  } finally { connection.close(); }
});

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

it("requests a full repair when the last update before a halo transfer is missing", () => {
  const { connection, socket, ready, actor, reset, full } = setup();
  try {
    ready();
    const realm = connection.world.metadata.gameEntity.LEVEL.name;
    // The replica has tick 20. The replacement depends on the lost tick 21.
    socket.receive({ type: "reset", view: 2, scope: 2, actor: actor + 1, realm,
      tick: 22, baseTick: 21, reason: "transfer" });
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 2, rev: null });
    full(socket, 2);
    connection.action({ kind: "stats" });
    expect(connection.world.metadata.localPlayerId).toBeUndefined();
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 2, rev: null });
    reset(socket, 3, 2, "repair");
    full(socket, 3);
    expect(connection.world.metadata.localPlayerId).toBe(actor);
    expect(socket.messages.at(-1)).toEqual({ type: "applied", view: 3, rev: 0 });
  } finally { connection.close(); }
});

it("starts controls only after applying a complete full, and repairs a gap without ACKing it", () => {
  const { connection, socket, actor, ready, reset, full, body, onReady, onStatus } = setup();
  try {
    expect(socket.messages[0]).toEqual({ type: "join" });
    connection.action({ kind: "stats" });
    expect(socket.messages).toHaveLength(1);
    ready();
    expect(connection.world.getEntityById(actor)?.PLAYER).toBeDefined();
    expect(socket.messages).toContainEqual({ type: "applied", view: 1, rev: 0 });
    socket.receive({ type: "delta", view: 1, base: 1, rev: 2, tick: 22, data: encodeWireState(body) });
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 0 });
    expect(connection.world.metadata.localPlayerId).toBeUndefined();
    expect(onStatus.mock.calls).toEqual([["connecting"], ["connected"]]);
    connection.action({ kind: "stats" });
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 0 });
    reset(socket, 2, 1, "repair");
    full(socket, 2);
    expect(connection.world.metadata.localPlayerId).toBe(actor);
    expect(socket.messages).toContainEqual({ type: "applied", view: 2, rev: 0 });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onStatus.mock.calls).toEqual([["connecting"], ["connected"]]);
  } finally { connection.close(); }
});

it.each([
  ["held", "right"],
  ["expired", "right"],
  ["tap during repair", undefined],
  ["changed", "up"],
  ["released", undefined],
  ["paused", undefined],
  ["transfer", undefined],
  ["different scope", undefined],
] as const)("samples only current directions after repairing a gap with input %s", (input, expected) => {
  const { connection, socket, ready, reset, full, body } = setup();
  try {
    ready();
    connection.move(["right"]);
    connection.render(34);
    const commands = () => socket.messages.filter(m => m.type === "cmd");
    expect(commands()).toHaveLength(1);
    if (input === "expired") {
      jest.advanceTimersByTime(1800);
      connection.render(100);
    }
    socket.receive({ type: "delta", view: 1, base: 1, rev: 2, tick: 22, data: encodeWireState(body) });
    expect(socket.messages.at(-1)).toMatchObject({ type: "resync" });
    if (input === "changed") connection.move(["up"]);
    if (input === "tap during repair") {
      connection.move(["left"]);
      connection.move([]);
    }
    if (input === "paused") connection.pause(true);
    reset(socket, 2, input === "different scope" ? 2 : 1, input === "transfer" ? "transfer" : "repair");
    if (input === "released") connection.move([]);
    connection.render(400);
    expect(commands()).toHaveLength(1);
    full(socket, 2);
    connection.render(34);
    const sent = commands().slice(1);
    expect(sent).toMatchObject(input === "paused"
      ? [{ verb: { kind: "pause", paused: true } }]
      : expected ? [{ seq: 1, verb: { dirs: [expected] } }] : []);
  } finally { connection.close(); }
});

it("sends one sampled step for a burst and repeats only on the player clock", () => {
  const { connection, socket, ready, actor } = setup();
  try {
    ready();
    const position = { ...connection.world.getEntityById(actor)?.POSITION };
    const commands = () => socket.messages.filter(m => m.type === "cmd");
    for (let i = 0; i < 501; i++) connection.move([i % 2 ? "left" : "right"]);
    jest.advanceTimersByTime(340);
    expect(commands()).toHaveLength(0);
    connection.render(34);
    expect(commands()).toHaveLength(1);
    expect(commands()[0]).toMatchObject({ seq: 0, scope: 1, verb: { kind: "axes", dirs: ["right"] } });
    for (let i = 0; i < 500; i++) connection.move([i % 2 ? "left" : "right"]);
    for (let i = 0; i < 10; i++) connection.render(34);
    expect(commands()).toHaveLength(2);
    expect(commands()[1]).toMatchObject({ seq: 1, verb: { dirs: ["left"] } });
    expect(connection.world.getEntityById(actor)?.POSITION).toEqual(position);
    connection.move([]);
    connection.render(400);
    expect(commands()).toHaveLength(2);
  } finally { connection.close(); }
});

it("aims a spell from local input without sending a separate movement", () => {
  const { connection, socket, ready } = setup();
  try {
    ready();
    connection.move(["right"]);
    connection.move(["up"]);
    connection.action({ kind: "spell" });
    connection.render(34);
    expect(socket.messages.filter(m => m.type === "cmd").map(m => m.verb))
      .toEqual([{ kind: "spell", direction: "up" }]);
  } finally { connection.close(); }
});

it("paces prediction by native strides, not receipts or repeated anchors", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const hero = connection.world.assertByIdAndComponents(actor, ["POSITION", "MOVABLE"]);
    const stride = connection.world.assertByIdAndComponents(hero.MOVABLE.reference, ["REFERENCE"]).REFERENCE.tick;
    const pose = (rev: number, x: number, motion: unknown) => socket.receive({
      type: "delta", view: 1, base: rev - 1, rev, tick: 20 + rev,
      data: encodeWireState({ ...body, cells: null, visibleCells: null, motion,
        snapshot: { ...body.snapshot, entities: [[actor, { POSITION: { x, y: 1 } }]] },
      }),
    });
    connection.move(["right"]);
    connection.render(34);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    socket.receive({ type: "receipt", conn: 1, seq: 0, assignedTick: 21, ordinal: 1 });
    jest.advanceTimersByTime(180);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    const moved = { axisSeq: 0, nativeRef: 4, tick: 21, result: "moved" };
    pose(1, 2, moved);
    expect(hero.POSITION).toEqual({ x: 2, y: 1 });
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    connection.render(stride);
    expect(getRenderedPosition(hero)).toEqual({ x: 3, y: 1 });
    pose(2, 2, moved);
    expect(getRenderedPosition(hero)).toEqual({ x: 3, y: 1 });
    pose(3, 2, { ...moved, axisSeq: 1, nativeRef: 5, tick: 23, result: "blocked" });
    expect(getRenderedPosition(hero)).toEqual(hero.POSITION);
    expect(getMotion(hero)?.x).toBe(2);
    pose(4, 3, { ...moved, nativeRef: 6, tick: 24 });
    expect(getRenderedPosition(hero)).toEqual({ x: 3, y: 1 });
    connection.render(stride);
    expect(getRenderedPosition(hero)).toEqual({ x: 4, y: 1 });
    connection.move([]);
    pose(5, 4, { ...moved, axisSeq: 2, nativeRef: 7, tick: 25 });
    expect(getRenderedPosition(hero)).toEqual(hero.POSITION);
  } finally { connection.close(); }
});

it("expires the last visual step if releasing a hold does not yield a confirmed move", () => {
  const { connection, socket, ready, actor } = setup();
  let now = 0;
  const clock = jest.spyOn(performance, "now").mockImplementation(() => now);
  try {
    ready();
    const hero = connection.world.assertByIdAndComponents(actor, ["POSITION"]);
    connection.move(["right"]);
    now = 60;
    connection.render(60);
    connection.move([]);
    expect(socket.messages.at(-1)).toMatchObject({ verb: { kind: "axes", dirs: ["right"] } });
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    now = 409;
    connection.render(349);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    now = 1300;
    connection.render(1);
    expect(getRenderedPosition(hero)).toEqual(hero.POSITION);
    expect(getMotion(hero)?.x).toBe(hero.POSITION.x);
  } finally { clock.mockRestore(); connection.close(); }
});

it("clears a released visual step when the animation clock is already stalled", () => {
  const { connection, ready, actor } = setup();
  let now = 0;
  const clock = jest.spyOn(performance, "now").mockImplementation(() => now);
  try {
    ready();
    const hero = connection.world.assertByIdAndComponents(actor, ["POSITION"]);
    connection.move(["right"]);
    connection.render(34);
    now = 900;
    connection.move([]);
    connection.render(900);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    now = 2300;
    connection.render(350);
    expect(getRenderedPosition(hero)).toEqual(hero.POSITION);
    expect(getMotion(hero)).toBeUndefined();
  } finally { clock.mockRestore(); connection.close(); }
});

it("settles a blocked first preview without committing position, inventory or progression", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const world = connection.world;
    const hero = world.assertByIdAndComponents(actor, ["POSITION", "INVENTORY", "STATS", "PLAYER"]);
    const confirmed = () => createSnapshot(world).entities.find(([id]) => id === actor);
    const before = confirmed();
    const sample = () => sampleMotion(getMotion(hero)!, world.metadata.renderTime);

    connection.move(["right"]);
    connection.render(34);
    expect(socket.messages.at(-1)).toMatchObject({ type: "cmd", seq: 0, verb: { kind: "axes" } });
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    expect(confirmed()).toEqual(before);

    socket.receive({ type: "receipt", conn: 1, seq: 0, assignedTick: 21, ordinal: 1 });
    jest.advanceTimersByTime(100);
    connection.render(100);
    const preview = sample();
    expect(preview.x).toBeGreaterThan(1);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    expect(confirmed()).toEqual(before);

    socket.receive({ type: "delta", view: 1, base: 0, rev: 1, tick: 21,
      data: encodeWireState({ ...body, cells: null, visibleCells: null,
        motion: { axisSeq: 0, nativeRef: 4, tick: 21, result: "blocked" },
        snapshot: { ...body.snapshot, entities: [] },
      }),
    });
    expect(socket.messages.at(-1)).toEqual({ type: "applied", view: 1, rev: 1 });
    expect(getRenderedPosition(hero)).toEqual(hero.POSITION);
    expect(sample().x).toBeCloseTo(preview.x);
    jest.advanceTimersByTime(1000);
    connection.render(1000);
    expect(sample()).toMatchObject({ x: 1, y: 1 });
    expect(confirmed()).toEqual(before);
  } finally { connection.close(); }
});

it("snaps a pending pose to an unpredicted large authoritative displacement", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const hero = connection.world.assertByIdAndComponents(actor, ["POSITION"]);
    connection.move(["right"]);
    connection.render(34);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    socket.receive({ type: "delta", view: 1, base: 0, rev: 1, tick: 21,
      data: encodeWireState({ ...body, cells: null, visibleCells: null,
        snapshot: { ...body.snapshot, entities: [[actor, { POSITION: { x: 5, y: 1 } }]] },
      }),
    });
    expect(getRenderedPosition(hero)).toEqual({ x: 5, y: 1 });
    expect(getMotion(hero)).toBeUndefined();
  } finally { connection.close(); }
});

it("does not treat a receipt as a decision about a changed direction", () => {
  const { connection, socket, ready, actor } = setup();
  try {
    ready();
    const hero = connection.world.assertByIdAndComponents(actor, ["POSITION"]);
    connection.move(["right"]);
    connection.render(34);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });

    connection.move(["down"]);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    expect(hero.POSITION).toEqual({ x: 1, y: 1 });
    socket.receive({ type: "receipt", conn: 1, seq: 0, assignedTick: 21, ordinal: 1 });
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 1 });
    connection.render(350);
    expect(getRenderedPosition(hero)).toEqual({ x: 2, y: 2 });
    expect(socket.messages.filter(m => m.type === "cmd").at(-1)).toMatchObject({
      seq: 1, verb: { dirs: ["down"] },
    });
  } finally { connection.close(); }
});

it("keeps transport status out of animated and terminal frames", () => {
  const { connection, socket, ready, actor } = setup(undefined, 48);
  try {
    ready();
    const world = connection.world;
    const hero = world.assertByIdAndComponents(actor, ["PLAYER"]);
    const frame = () => ({
      animated: getSceneFrame(world, 21, 13).map(({ layers }) => layers.at(-1)?.char),
      terminal: frameToText(getTerminalFrame(world, 21, 21)),
    });
    const before = frame();
    connection.action({ kind: "map" });
    expect(socket.messages.at(-1)).toMatchObject({ type: "cmd", verb: { kind: "map" } });
    expect(frame()).toEqual(before);
    socket.receive({ type: "receipt", conn: 1, seq: 0, assignedTick: 21, ordinal: 1 });
    expect(frame()).toEqual(before);
    socket.receive({ type: "outcome", conn: 1, seq: 0, scope: 1, status: "rejected",
      reason: "invalid-target", attemptTick: null, commitTick: null });
    expect(frame()).toEqual(before);
    expect(hero.PLAYER.popup).toBeUndefined();
  } finally { connection.close(); }
});

it("stages Map until the matching confirmed revision, and drops late terrain after unequipping", () => {
  const { connection, socket, ready, body, actor } = setup();
  try {
    ready();
    const popup = body.snapshot.nextId + 1;
    const record = body.snapshot.entities.find(([id]) => id === actor)![1];
    const state = (rev: number, active: boolean) => socket.receive({
      type: "delta", view: 1, base: rev - 1, rev, tick: 20 + rev,
      data: encodeWireState({ ...body, cells: null, visibleCells: null, snapshot: {
        ...body.snapshot, nextId: popup + 1, entities: [
          [actor, { PLAYER: { ...record.PLAYER as object, interface: { use: popup }, popup: active ? popup : undefined }, EQUIPPABLE: { map: active ? popup : undefined } }],
          [popup, { POPUP: { active, owner: actor, tabs: ["map"], horizontalIndex: 0, verticalIndezes: [0] } }],
        ],
      }}),
    });
    const terrain = Array(connection.world.metadata.gameEntity.LEVEL.size).fill("A");
    const packed = JSON.stringify({ popup, terrain, points: { 0: none } });
    const part = (atRev: number, mapRev: number, index: number, data: string) => socket.receive({
      type: "mapPart", view: 1, atRev, mapRev, part: index, parts: 2, bytes: Buffer.byteLength(packed), data,
    });
    part(1, 1, 0, packed.slice(0, 40));
    part(1, 1, 1, packed.slice(40));
    expect(mapView.has(connection.world)).toBe(false);
    state(1, true);
    expect(socket.readyState).toBe(1);
    expect(mapView.get(connection.world)?.terrain).toEqual(terrain);
    part(1, 2, 0, packed.slice(0, 40));
    state(2, false);
    part(1, 2, 1, packed.slice(40));
    state(3, true);
    expect(socket.readyState).toBe(1);
    expect(mapView.has(connection.world)).toBe(false);
    jest.advanceTimersByTime(3000);
    expect(socket.messages).toContainEqual({ type: "resync", view: 1, rev: 3, mapOnly: true });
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
    expect(next.messages[0]).toMatchObject({ type: "join", claim: { id: "local-seat" } });
    welcome(next, 2);
    reset(next, 2, 2, "resume");
    full(next, 2);
    jest.advanceTimersByTime(340);
    expect(next.messages).toContainEqual({ type: "status", keys: [{ conn: 1, seq: 0 }] });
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
    expect(socket.messages.at(-1)).toEqual({ type: "applied", view: 1, rev: 1 });
    const bad = { ...updated, snapshot: { ...updated.snapshot, entities: [] }, removed: [actor] };
    socket.receive({ type: "delta", view: 1, base: 1, rev: 2, tick: 22, data: encodeWireState(bad) });
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 1 });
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
    expect(connection.world.metadata.localPlayerId).toBe(actor);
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
    expect(next.messages).toContainEqual({ type: "applied", view: 2, rev: 0 });
    expect(next.messages.filter(({ type }) => type === "cmd")).toEqual([]);
    expect(connection.world.metadata.localPlayerId).toBe(actor);
    expect(onReady).toHaveBeenCalledTimes(1);
  } finally { connection.close(); }
});

it("shows loading before the portal finishes and waits for a complete replacement view", () => {
  const { connection, socket, actor, body, welcome, reset, full } = setup();
  try {
    welcome(socket);
    socket.receive({ type: "reset", view: 1, scope: 1, actor, realm: "LEVEL_MENU", tick: 20, reason: "join" });
    const game = body.snapshot.entities.find(([id]) => id === body.snapshot.game)![1];
    game.LEVEL = { ...game.LEVEL as object, name: "LEVEL_MENU" };
    const owner = body.snapshot.entities.find(([id]) => id === actor)![1];
    owner.SEQUENCABLE = { states: { portal: {
      name: "enterPortal", elapsed: 2600, reference: actor, particles: {},
      args: { traveler: actor, movable: owner.MOVABLE, destination: { level: "LEVEL_TUTORIAL" } },
    } } };
    delete owner.MOVABLE;
    full(socket, 1, JSON.stringify(encodeWireState(body)));
    connection.render(100);
    expect(connection.loading).toBeUndefined();
    connection.move(["right"]);
    expect(socket.messages.at(-1)).toMatchObject({ type: "applied", view: 1 });
    connection.render(300);
    expect(connection.loading).toBe("LEVEL_TUTORIAL");
    reset(socket, 2, 2, "transfer");
    connection.render(2000);
    expect(connection.loading).toBe("LEVEL_TUTORIAL");
    reset(socket, 3, 2, "repair");
    expect(connection.loading).toBe("LEVEL_TUTORIAL");
    full(socket, 3);
    expect(connection.world.metadata.gameEntity.LEVEL.name).toBe("LEVEL_TUTORIAL");
    expect(connection.loading).toBeUndefined();
  } finally { connection.close(); }
});

it("holds the last complete player view until the transfer snapshot is ready", () => {
  const { connection, socket, ready, actor, reset, full } = setup();
  try {
    ready();
    connection.render(40);
    const { metadata } = connection.world;
    const { renderTime } = metadata;
    reset(socket, 2, 2, "transfer");
    connection.render(400);
    expect(connection.loading).toBeUndefined();
    expect(metadata.localPlayerId).toBe(actor);
    expect(metadata.renderTime).toBe(renderTime);
    connection.move(["right"]);
    expect(socket.messages.at(-1)).toMatchObject({ type: "applied", view: 1 });
    full(socket, 2);
    expect(socket.messages.at(-1)).toMatchObject({ type: "applied", view: 2 });
    expect(metadata.localPlayerId).toBe(actor);
  } finally { connection.close(); }
});

it("requests a fresh view when the last part of a delta never arrives", () => {
  const { connection, socket, ready, actor } = setup();
  try {
    ready();
    const before = connection.world.assertById(actor);
    socket.receive({ type: "deltaPart", view: 1, rev: 1, tick: 21,
      part: 0, parts: 2, bytes: 2, data: "{" });
    jest.advanceTimersByTime(2700);
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: 0 });
    expect(connection.world.assertById(actor)).toBe(before);
    expect(socket.readyState).toBe(1);
  } finally { connection.close(); }
});

it("does not expose a partial full or acknowledge a corrupt transfer", () => {
  const { connection, socket, full, reset, welcome, onReady } = setup();
  try {
    welcome(socket);
    reset(socket);
    jest.advanceTimersByTime(2000);
    socket.receive({ type: "fullPart", view: 1, part: 0, parts: 2, bytes: 5, rev: 0, tick: 20, data: "{" });
    jest.advanceTimersByTime(2000);
    expect(onReady).not.toHaveBeenCalled();
    socket.receive({ type: "fullPart", view: 1, part: 1, parts: 2, bytes: 5, rev: 0, tick: 20, data: "}" });
    expect(socket.messages.at(-1)).toEqual({ type: "resync", view: 1, rev: null });
    expect(onReady).not.toHaveBeenCalled();
    reset(socket, 2, 1, "repair");
    full(socket, 2);
    expect(onReady).toHaveBeenCalledTimes(1);
  } finally { connection.close(); }
});

it("separates pause and liveness from state ACKs and suppresses paused controls", () => {
  const { connection, socket, ready } = setup("Alice");
  try {
    expect(socket.messages[0]).toEqual({ type: "join", username: "Alice" });
    ready();
    connection.pause(true);
    connection.move(["down"]);
    connection.action({ kind: "interact" });
    jest.advanceTimersByTime(6000);
    expect(socket.messages.filter(({ type }) => type === "cmd")).toEqual([
      { type: "cmd", scope: 1, seq: 0, verb: { kind: "pause", paused: true } },
    ]);
    expect(socket.messages).toContainEqual({ type: "ping", id: expect.any(Number) });
    expect(socket.readyState).toBe(1);
    connection.pause(false);
    expect(socket.messages.at(-1)).toMatchObject({ type: "cmd", seq: 1, verb: { kind: "pause", paused: false } });
  } finally { connection.close(); }
});

it("does not leave a heartbeat running when opening a socket throws", () => {
  const before = jest.getTimerCount();
  const onStatus = jest.fn();
  connectServer("localhost:3001", {
    onStatus,
    storage: { getItem: () => null, setItem: jest.fn() },
    socket: () => { throw Error("Unavailable"); },
  });
  expect(onStatus).toHaveBeenLastCalledWith("rejected");
  expect(jest.getTimerCount()).toBe(before);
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

it("rejects a malformed welcome without retrying", () => {
  const { connection, socket, sockets, onStatus } = setup();
  try {
    socket.receive({ type: "welcome", id: "other" });
    jest.advanceTimersByTime(10000);
    expect(sockets).toHaveLength(1);
    expect(onStatus).toHaveBeenLastCalledWith("rejected");
  } finally { connection.close(); }
});

it("keeps the transport open for five taps awaiting a 400 ms round trip", () => {
  const { connection, socket, ready } = setup();
  try {
    ready();
    for (let i = 0; i < 5; i++) {
      connection.move(["right"]);
      connection.move([]);
      jest.advanceTimersByTime(75);
      connection.render(75);
    }
    expect(socket.messages.filter(m => m.type === "cmd")).toHaveLength(2);
    expect(socket.readyState).toBe(1);
  } finally { connection.close(); }
});

it("aligns a delayed view only to the matching ping and keeps the installed world clock intact", () => {
  const { connection, socket, ready } = setup();
  try {
    ready();
    const world = connection.world;
    const { REFERENCE: clock, RENDERABLE } = world.metadata.gameEntity;
    const before = { ...clock };
    const generation = RENDERABLE.generation;
    jest.advanceTimersByTime(250);
    const probe = socket.messages.find(m => m.type === "ping")!;
    const tick = 20 + Math.ceil((clock.tick - clock.delta) / systemsFrame);
    const pong = { type: "pong", tick, time: tick * systemsFrame + 15, backlog: 0 };
    socket.receive({ ...pong, id: -1 });
    connection.render(1);
    expect(displayTurn(world)).toBe(generation);
    socket.receive({ ...pong, id: probe.id });
    connection.render(1);
    expect(displayTurn(world)).toBe(generation + 1);
    expect(RENDERABLE.generation).toBe(generation);
    expect(clock).toEqual(before);
  } finally { connection.close(); }
});
