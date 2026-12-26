import { assertHero } from "../../testing/harness";
import { encodeWireState } from "./codec";
import { connectServer } from "./client";
import { createCommandLedger } from "./commandLedger";
import { createHost } from "./host";
import { parseClientMessage } from "../protocol";
import { getRenderedPosition, getMotion, sampleMotion } from "../motion";
import type { Orientation } from "../components/orientable";
import { isWalkable } from "../systems/movement";
import { moveEntity } from "../systems/map";

it.each([0, 50, 150, 240, 400])("converges after direction changes at %i ms RTT and a downstream FIFO stall", (rtt) => {
  jest.useFakeTimers();
  const host = createHost();
  const actorId = host.join("motion");
  const world = host.world;
  const hero = world.assertByIdAndComponents(actorId, ["POSITION", "MOVABLE"]);
  for (let frame = 0; frame < 10; frame++) host.step(performance.now());
  const size = world.metadata.gameEntity.LEVEL.size;
  const tile = Array.from({ length: size * size }, (_, i) => ({ x: Math.floor(i / size), y: i % size }))
    .find(({ x, y }) => isWalkable(world, { x, y }, hero) && isWalkable(world, { x: x + 1, y }, hero));
  expect(tile).toBeDefined();
  moveEntity(world, hero, tile!);
  let ordinal = 0, rev = 0, lastOutgoing = 0, holdStall = false;
  const ref = hero.MOVABLE.reference;
  const reference = world.assertByIdAndComponents(ref, ["REFERENCE"]);
  let applied = 0, moves = 0, lastPose = { ...hero.POSITION };
  const outbound: string[] = [];
  const socket = {
    readyState: 1,
    bufferedAmount: 0,
    onopen: undefined as (() => void) | undefined,
    onmessage: undefined as ((message: { data: string }) => void) | undefined,
    close() {},
    send(data: string) {
      const message = parseClientMessage(JSON.parse(data));
      if (message) outbound.push(message.type);
      if (message?.type === "cmd") setTimeout(() => session.receive(message, ++ordinal, performance.now()), rtt / 2);
      if (message?.type === "hold") setTimeout(() => session.renew(message, performance.now()), rtt / 2);
      if (message?.type === "applied") applied++;
    },
  };
  const deliver = (message: object) => {
    const now = performance.now();
    const at = Math.max(lastOutgoing, now + rtt / 2 + (holdStall ? 2 * reference.REFERENCE.tick : 0));
    lastOutgoing = at;
    setTimeout(() => socket.onmessage?.({ data: JSON.stringify({ v: 2, ...message }) }), at - now);
  };
  const session = host.openCommands("motion", 1, createCommandLedger(), deliver);
  session.setReady(true);
  const connection = connectServer("127.0.0.1:3001", {
    storage: { getItem: () => null, setItem: () => {} },
    socket: () => socket as unknown as WebSocket,
  });
  try {
    socket.onopen?.();
    deliver({ type: "welcome", id: "local-seat", conn: 1, resumed: false, token: "a".repeat(43) });
    const { sequence: tick, realm, snapshot, cells, visibleCells } = host.frame("motion", true, true);
    const reset = { view: 1, scope: session.scope, axesEpoch: session.axesEpoch, actor: actorId, realm, tick };
    deliver({ type: "reset", ...reset, reason: "join" });
    const body = { snapshot, removed: [], removedComponents: [], cells: cells ?? [], visibleCells, motion: null, events: [] };
    const text = Buffer.from(JSON.stringify(encodeWireState(body)));
    const parts: string[] = [];
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + 32 * 1024 - 128, text.length);
      while (end < text.length && (text[end] & 0xC0) === 0x80) end--;
      parts.push(text.toString("utf8", start, end));
      start = end;
    }
    expect(parts.length).toBeLessThanOrEqual(64);
    expect(text.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    parts.forEach((data, part) => deliver({ type: "fullPart", view: 1, rev: 0, tick, part, parts: parts.length, bytes: text.length, data }));
    jest.advanceTimersByTime(rtt / 2 + 1);
    expect(outbound).toEqual(["join", "applied"]);
    expect(connection.world.metadata.localPlayerId).toBe(actorId);
    const directions: Orientation[] = ["right", "left", "right", "up"];
    const step = (frame: number) => {
      jest.advanceTimersByTime(34);
      host.step(performance.now());
      if (lastPose.x !== hero.POSITION.x || lastPose.y !== hero.POSITION.y) {
        lastPose = { ...hero.POSITION };
        moves++;
      }
      if (frame % 3 === 0) {
        // Supply the owner's actual movement result and clock with each pose.
        const changed = { ...body, motion: host.motion("motion"), cells: null, visibleCells: null, snapshot: {
          ...snapshot, entities: [
            [actorId, { POSITION: hero.POSITION, MOVABLE: hero.MOVABLE }],
            [ref, { REFERENCE: reference.REFERENCE }],
          ],
        }};
        deliver({ type: "delta", view: 1, base: rev, rev: ++rev, tick: host.tick, data: encodeWireState(changed) });
      }
      connection.render(34);
      const motion = getMotion(assertHero(connection.world));
      if (motion) {
        const point = sampleMotion(motion, connection.world.metadata.renderTime);
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw Error("Non-finite visual pose");
      }
    };
    for (let frame = 0; frame < 110; frame++) {
      holdStall = frame >= 45 && frame < 55;
      connection.move([directions[Math.floor(frame / 10) % directions.length]]);
      step(frame);
    }
    connection.move([]);
    holdStall = false;
    for (let frame = 0; frame < 45; frame++) step(frame);
    expect(outbound).not.toContain("resync");
    expect(applied).toBeGreaterThan(30);
    expect(moves).toBeGreaterThan(5);
    expect(getRenderedPosition(assertHero(connection.world))).toEqual(hero.POSITION);
  } finally {
    connection.close();
    jest.clearAllTimers();
    jest.useRealTimers();
  }
});
