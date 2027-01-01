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

const play = (rtt: number) => {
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
  let rev = 0, lastOutgoing = 0, holdStall = false;
  const ref = hero.MOVABLE.reference;
  const reference = world.assertByIdAndComponents(ref, ["REFERENCE"]);
  let applied = 0;
  const steps = [{ ...hero.POSITION }];
  const targets = [{ ...hero.POSITION }];
  const outbound: string[] = [];
  const sampled: [number, ...Orientation[]][] = [];
  let frame = 0;
  const socket = {
    readyState: 1,
    bufferedAmount: 0,
    onopen: undefined as (() => void) | undefined,
    onmessage: undefined as ((message: { data: string }) => void) | undefined,
    close() {},
    send(data: string) {
      const message = parseClientMessage(JSON.parse(data));
      if (message) outbound.push(message.type);
      if (message?.type === "cmd" && message.verb.kind === "axes")
        sampled.push([frame, ...message.verb.dirs]);
      if (message?.type === "cmd") setTimeout(() => session.receive(message, performance.now()), rtt / 2);
      if (message?.type === "applied") applied++;
    },
  };
  const deliver = (message: object) => {
    const now = performance.now();
    const at = Math.max(lastOutgoing, now + rtt / 2 + (holdStall ? 2 * reference.REFERENCE.tick : 0));
    lastOutgoing = at;
    setTimeout(() => socket.onmessage?.({ data: JSON.stringify(message) }), at - now);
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
    const { sequence: tick, realm, snapshot, cells, visibleCells } = host.frame("motion");
    const reset = { view: 1, scope: session.scope, actor: actorId, realm, tick };
    deliver({ type: "reset", ...reset, reason: "join" });
    const body = { time: host.serverTime, next: host.nextEvent(), snapshot, removed: [], removedComponents: [], cells: cells ?? [], visibleCells, motion: null, events: [] };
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
    expect(outbound).toEqual(["join", "ping", "applied"]);
    expect(connection.world.metadata.localPlayerId).toBe(actorId);
    const directions: Orientation[] = ["right", "left", "right", "up"];
    const step = (frame: number) => {
      jest.advanceTimersByTime(34);
      host.step(performance.now());
      const last = steps.at(-1)!;
      if (last.x !== hero.POSITION.x || last.y !== hero.POSITION.y)
        steps.push({ ...hero.POSITION });
      if (frame % 3 === 0) {
        // Supply the owner's actual movement result and clock with each pose.
        const changed = { ...body, time: host.serverTime, next: host.nextEvent(), motion: host.motion("motion"), cells: null, visibleCells: null, snapshot: {
          ...snapshot, entities: [
            [actorId, { POSITION: hero.POSITION, MOVABLE: hero.MOVABLE }],
            [ref, { REFERENCE: reference.REFERENCE }],
          ],
        }};
        deliver({ type: "delta", view: 1, base: rev, rev: ++rev, tick: host.tick, data: encodeWireState(changed) });
      }
      connection.render(34);
      const owner = assertHero(connection.world);
      const { x, y } = getRenderedPosition(owner);
      const previous = targets.at(-1)!;
      if (previous.x !== x || previous.y !== y) targets.push({ x, y });
      const motion = getMotion(owner);
      if (motion) {
        const point = sampleMotion(motion, connection.world.metadata.renderTime);
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw Error("Non-finite visual pose");
      }
    };
    // Short swipes, including two presses in one cooldown, followed by
    // turns without lifting. Every displayed cell must be a real step.
    const swipes: [Orientation, number][] = [
      ["right", 7], ["down", 8], ["left", 6], ["up", 7],
      ["down", 4], ["down", 8], ["up", 9], ["left", 7],
    ];
    for (const [direction, gap] of swipes) {
      connection.move([direction]);
      for (let i = 0; i < gap; i++) {
        if (i === 2) connection.move([]);
        step(frame++);
      }
    }
    for (let i = 0; i < 45; i++) {
      if (i % 3 === 0) connection.move([directions[(i / 3) % directions.length]]);
      step(frame++);
    }
    connection.move([]);
    for (let i = 0; i < 30; i++) step(frame++);
    expect(steps.length).toBeGreaterThan(6);
    expect(targets).toEqual(steps);
    const path = sampled.slice();
    const before = steps.length;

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
    expect(steps.length - before).toBeGreaterThan(5);
    expect(getRenderedPosition(assertHero(connection.world))).toEqual(hero.POSITION);
    return path;
  } finally {
    connection.close();
    jest.clearAllTimers();
    jest.useRealTimers();
  }
};

it("samples the same steps at 0–400 ms RTT and converges after a downstream stall", () => {
  const local = play(0);
  expect(local.length).toBeGreaterThan(6);
  for (const rtt of [50, 150, 240, 400]) expect(play(rtt)).toEqual(local);
});
