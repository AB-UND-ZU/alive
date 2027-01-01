import { sendHostCommand } from "../../testing/hostCommands";
import { playedSounds } from "../../testing/env";
import { connectLocal } from "../protocol/memory";
import { systemsFrame } from "../../renderers/interface/clock";
import { atImpact, createSoundPlayer, previewUnit, soundBatch } from "./sound";
import { createCell } from "../../bindings/creation";
import { moveEntity, registerEntity } from "../systems/map";
import { createAreaWorld, assertHero, giveItems } from "../../testing/harness";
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

it("binds impact and death to the attacking command, while the sound originates at the victim", () => {
  const host = createHost({ epoch: 42, elapsed: 0, commit: 0, realms: [] });
  const id = host.join("first");
  host.join("second");
  const { world } = host;
  const player = world.assertByIdAndComponents(id, ["POSITION", "INVENTORY", "MELEE"]);
  giveItems(world, player, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const at = { ...player.POSITION, x: player.POSITION.x + 1 };
  const bush = createCell(world, at, "hedge", "visible", false).all.find(unit => unit.STATS)!;
  registerEntity(world, bush);
  Object.assign(bush.STATS!, { hp: 1, armor: 0 });
  const victim = world.getEntityId(bush);
  let time = 0;
  for (let i = 0; i < 15; i++) host.step(time += systemsFrame);
  expect(sendHostCommand(host, "first", ["right"], time)).toBe(true);
  for (let i = 0; i < 12; i++) host.step(time += systemsFrame);
  const sounds = host.frame("first").sounds.filter(s => s.source?.entity === victim);
  expect(sounds.map(s => s.preset)).toEqual(["hit", "die"]);
  expect(sounds.map(s => s.cue?.phase)).toEqual(["contact", "die"]);
  for (const { cue } of sounds) {
    expect(cue?.action.actor[2]).toBe(id);
    expect(cue?.action.command?.seq).toBe(0);
    expect(cue?.occurrence).toBe(0);
  }
  expect(host.frame("second").sounds.every(s => !s.cue?.action.command)).toBe(true);
  expect(player.MELEE.hits).toBe(1);
});

it("adopts predicted contact across redirected, shifted and repeated confirmations in either order", () => {
  const world = createAreaWorld("|      |\n| ♀    |", { size: 32 });
  const id = world.getEntityId(assertHero(world));
  world.metadata.localPlayerId = id;
  const sounds = createSoundPlayer();
  const frame: StateFrame = { sequence: 1, serverTime: 1, snapshot: createSnapshot(world) };
  const receive = () => sounds.receive(world, frame, false, 1, 4, 5);
  receive();
  const local = (seq: number) => {
    const batch = soundBatch();
    batch.collect({ preset: "hit", options: {} }, undefined, "contact");
    batch.flush(world, seq);
  };
  const host = (seq: number, turn: number, phase = "contact", occurrence = 0) => {
    const action = { actor: [1, world.metadata.gameEntity.LEVEL.name, id] as const,
      turn, command: { seq, conn: 4, scope: 5, openedAt: 0 } };
    const event = { id: turn, time: 1, preset: "block" as const, options: {},
      cue: { action, commit: turn, phase, occurrence }, source: { position: { x: 3, y: 1 } } };
    frame.sounds = [event, event];
    receive();
  };
  playedSounds.length = 0;
  local(0);
  host(0, 9);
  host(0, 12, "contact", 1);
  host(1, 13);
  local(1);
  expect(playedSounds).toEqual(["hit", "block"]);
  host(1, 14, "impact");
  host(1, 15, "impact", 1);
  expect(playedSounds).toEqual(["hit", "block", "block", "block"]);
  // The same actor ID can be reused after a transfer.
  sounds.receive(world, { ...frame, sounds: [] }, false, 1, 4, 6);
  const previous = frame.sounds![0];
  sounds.receive(world, { ...frame, sounds: [{ ...previous, id: 16 }] }, false, 1, 4, 6);
  expect(playedSounds).toHaveLength(4);
  sounds.reset(true);
  local(2);
  receive();
  local(0);
  expect(playedSounds).toHaveLength(4);
  for (let seq = 2; seq < 300; seq++) local(seq);
  local(0);
  expect(playedSounds).toHaveLength(302);
});

it("keeps two autonomous attackers and later world turns distinct through confirmation and repair", () => {
  const world = createAreaWorld("|      |\n| ♀    |", { size: 32 });
  world.metadata.localPlayerId = world.getEntityId(assertHero(world));
  const sounds = createSoundPlayer();
  const frame: StateFrame = { sequence: 1, serverTime: 1, snapshot: createSnapshot(world) };
  sounds.receive(world, frame);
  playedSounds.length = 0;
  const sound = { preset: "hit" as const, options: {} };
  const cues = [{ sound, phase: "contact", occurrence: 0 }];
  for (const id of [8, 9, 8]) previewUnit(world, id, 40, cues);
  const action = { actor: [1, world.metadata.gameEntity.LEVEL.name, 8] as const, turn: 102 };
  frame.sounds = [{ id: 1, time: 1, ...sound,
    cue: { action, commit: 100, worldTurn: 40, phase: "contact", occurrence: 0 } }];
  sounds.receive(world, frame);
  sounds.reset(true);
  sounds.receive(world, frame);
  previewUnit(world, 8, 40, cues);
  previewUnit(world, 8, 41, cues);
  expect(playedSounds).toEqual(["hit", "hit", "hit"]);
});

it("drops rejected, stale and disconnected flight deadlines and adopts early impacts", () => {
  const world = createAreaWorld("|      |\n| ♀    |", { size: 32 });
  const id = world.getEntityId(assertHero(world));
  world.metadata.localPlayerId = id;
  const sounds = createSoundPlayer();
  const frame: StateFrame = { sequence: 1, serverTime: 1, snapshot: createSnapshot(world) };
  const receive = () => sounds.receive(world, frame, false, 1, 2, 3);
  receive();
  playedSounds.length = 0;
  const arrow = { preset: "arrow" as const, options: {} };
  const travel = (seq: number) => atImpact(world, seq, 150, () => {
    const batch = soundBatch();
    batch.collect(arrow, undefined, "arrowImpact");
    batch.flush(world, seq);
  });
  travel(0);
  travel(1);
  travel(2);
  sounds.advance(149);
  expect(playedSounds).toEqual([]);
  sounds.cancel(0);
  frame.sounds = [{ ...arrow, id: 1, time: 1, cue: { phase: "arrowImpact", occurrence: 0,
    commit: 5, action: { actor: [1, world.metadata.gameEntity.LEVEL.name, id], turn: 8,
      command: { conn: 2, scope: 3, openedAt: 0, seq: 1 } } } }];
  receive();
  expect(playedSounds).toEqual(["arrow"]);
  sounds.advance(1);
  expect(playedSounds).toEqual(["arrow", "arrow"]);
  travel(3);
  sounds.advance(1000);
  travel(4);
  sounds.reset();
  sounds.advance(150);
  expect(playedSounds).toEqual(["arrow", "arrow"]);
});

it("preserves both attackers on one target even when their command numbers coincide", () => {
  const host = createHost();
  const { world } = host;
  const seats = ["first", "second"];
  const heroes = seats.map(seat => world.assertByIdAndComponents(host.join(seat), ["POSITION", "INVENTORY", "MELEE"]));
  moveEntity(world, heroes[1], { ...heroes[0].POSITION });
  for (const hero of heroes) giveItems(world, hero, [{ weapon: "sword", material: "wood", amount: 1 }]);
  const { x, y } = heroes[0].POSITION;
  const target = createCell(world, { x: x + 1, y }, "hedge", "visible", false).all.find(unit => unit.STATS)!;
  registerEntity(world, target);
  Object.assign(target.STATS!, { hp: 100, armor: 0 });
  let time = 0;
  for (let i = 0; i < 15; i++) host.step(time += systemsFrame);
  for (const seat of seats) expect(sendHostCommand(host, seat, ["right"], time)).toBe(true);
  for (let i = 0; i < 12; i++) host.step(time += systemsFrame);
  expect(heroes.map(hero => hero.MELEE.hits)).toEqual([1, 1]);
  for (const seat of seats) {
    const hits = host.frame(seat).sounds.filter(sound => sound.preset === "hit");
    expect(hits).toHaveLength(2);
    expect(new Set(hits.map(hit => hit.cue?.action.actor[2]))).toEqual(new Set(heroes.map(hero => world.getEntityId(hero))));
    const owner = hits.filter(hit => hit.cue?.action.command);
    expect(owner).toHaveLength(1);
    expect(owner[0].cue?.action.actor[2]).toBe(host.actorId(seat));
  }
});
