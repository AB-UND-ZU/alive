import type { World } from "../ecs";
import { connectServer, levelClock } from "./client";
import { createHost } from "./host";
import { difference, project, serialize } from "./protocol";

it("keeps the scene on an actor change and forgets the old view's inputs", () => {
  const host = createHost();
  const first = host.join("first");
  const second = host.join("second");
  host.step();
  const socket = { readyState: 1, send: jest.fn(), close: jest.fn() } as unknown as WebSocket;
  const ready = jest.fn<void, [World]>();
  const connection = connectServer("localhost", {
    socket: () => socket,
    storage: { getItem: () => null, setItem: jest.fn() },
    onReady: ready,
  });
  const receive = (data: string) => socket.onmessage!(new MessageEvent("message", { data }));
  try {
    receive(JSON.stringify({ welcome: "first", token: "x".repeat(43) }));
    receive(serialize(difference(project(host.frame("first"), 1))));
    const world = ready.mock.calls[0][0];
    expect(world.metadata.localPlayerId).toBe(first);
    const identity = world.assertById(second);
    world.metadata.network!.move(["right"]);
    receive(serialize(difference(project(host.frame("second"), 2))));
    expect(ready).toHaveBeenCalledTimes(1);
    expect(world.metadata.localPlayerId).toBe(second);
    expect(world.assertById(second)).toBe(identity);
    expect(world.assertById(first).PLAYER?.interface).toBeUndefined();
    expect(identity.PLAYER?.interface).toBeDefined();
    expect(socket.close).not.toHaveBeenCalled();
  } finally {
    connection.close();
  }
});

it("ignores delayed samples while keeping inputs aligned to the server arrival time", () => {
  const clock = levelClock();
  clock.sample(100, 125, 900);
  expect(clock.at(200)).toBe(1000);
  clock.sample(250, 600, 1440);
  expect(clock.at(400)).toBe(1200);
});

it("uses a stable long round trip but still ignores delayed pongs", () => {
  const clock = levelClock();
  clock.sample(100, 400, 900);
  clock.sample(1100, 402, 1900);
  clock.sample(2100, 1150, 3600);
  expect(clock.at(3000)).toBe(3800);
});
