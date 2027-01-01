import { sendHostCommand } from "../../testing/hostCommands";
import { playedSounds } from "../../testing/env";
import { connectLocal } from "../protocol/memory";
import { systemsFrame } from "../../renderers/interface/clock";
import { createSoundPlayer } from "./sound";
import { createAreaWorld, assertHero } from "../../testing/harness";
import { createSnapshot } from "../snapshot";
import { StateFrame } from "./replica";
import { createHost } from "./host";
import { captureSounds, withSoundSource } from "../../game/sound/events";

it("plays fresh nearby sounds once, isolates private UI and discards stale or paused history", () => {
  const world = createAreaWorld("|        |\n| ♀      |\n|        |", {
    size: 32,
  });
  const id = world.getEntityId(assertHero(world));
  world.metadata.localPlayerId = id;
  const sounds = createSoundPlayer();
  playedSounds.length = 0;
  const frame: StateFrame = {
    sequence: 1,
    serverTime: 1000,
    snapshot: createSnapshot(world),
    sounds: [],
  };
  sounds.receive(world, frame);
  const event = {
    id: 1,
    time: 1000,
    preset: "move" as const,
    options: {},
    source: { position: { x: 2, y: 1 } },
  };
  frame.sounds = [event];
  sounds.receive(world, frame);
  sounds.receive(world, frame);
  expect(playedSounds).toEqual(["move"]);
  frame.sounds = [
    { ...event, id: 2, source: { owner: id + 1 } },
    { ...event, id: 3, time: 0 },
    { ...event, id: 4, source: { position: { x: 17, y: 17 } } },
  ];
  sounds.receive(world, frame);
  expect(playedSounds).toEqual(["move"]);
  frame.sounds = [{ ...event, id: 5 }];
  sounds.receive(world, frame, true);
  sounds.receive(world, frame);
  expect(playedSounds).toEqual(["move"]);
  frame.sounds = [{ ...event, id: 6 }];
  sounds.receive(world, frame, false, 1501);
  expect(playedSounds).toEqual(["move"]);
  sounds.reset();
  frame.sounds = [{ ...event, id: 7 }];
  sounds.receive(world, frame);
  expect(playedSounds).toEqual(["move"]);
});

it("captures native sound calls without synthesis and restores scopes after failure", () => {
  const { play } =
    jest.requireActual<typeof import("../../game/sound")>("../../game/sound");
  const events: unknown[] = [];
  expect(() =>
    captureSounds(
      (event) => events.push(event),
      () =>
        withSoundSource({ owner: 42 }, () => {
          play(undefined, undefined, "open");
          throw Error("stop");
        })
    )
  ).toThrow("stop");
  captureSounds(
    (event) => events.push(event),
    () => play(undefined, undefined, "close")
  );
  expect(events).toEqual([
    expect.objectContaining({ preset: "open", source: { owner: 42 } }),
    expect.objectContaining({ preset: "close", source: undefined }),
  ]);
});

it.each([1, 42, 123456])("transmits movement and private dialog sounds in epoch %i", epoch => {
  const host = createHost({ epoch, elapsed: 0, commit: 0, realms: [] });
  let time = 0;
  const advance = () => {
    for (let frame = 0; frame < 20; frame++) host.step(time += systemsFrame);
  };
  const id = host.join("first");
  host.join("second");
  sendHostCommand(host, "first", ["right"], time);
  advance();
  expect(host.frame("first").sounds).toContainEqual(
    expect.objectContaining({
      preset: "move",
      source: expect.objectContaining({ entity: id }),
    })
  );
  sendHostCommand(host, "first", { kind: "gear" }, time);
  advance();
  expect(host.frame("second").sounds.some((event) => event.source?.owner === id)).toBe(false);
  expect(host.frame("first").sounds).toContainEqual(
    expect.objectContaining({
      preset: "open",
      source: expect.objectContaining({ owner: id }),
    })
  );
});

it.each([false, true])("plays the first local step once (after pause %s)", pause => {
  const world = createAreaWorld("| ♀    |");
  const hero = assertHero(world);
  const local = connectLocal(world);
  try {
    for (let frame = 0; frame < 20; frame++) local.render(systemsFrame);
    if (pause) {
      local.pause(true);
      local.pause(false);
    }
    playedSounds.length = 0;
    local.move(["right"]);
    local.render(systemsFrame);
    local.move([]);
    expect(hero.POSITION.x).toBe(2);
    expect(playedSounds.filter(sound => sound === "move")).toHaveLength(1);
  } finally { local.close(); }
});
