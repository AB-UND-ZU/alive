import { assignBuilding } from "../../bindings/creation";
import { createViewpoint } from "../../engine/entities";
import {
  advanceUntil,
  assertHero,
  createAreaWorld,
  holdMove,
  step,
  trigger,
} from "../../testing/harness";
import { defaultLight } from "../../engine/systems/consume";
import { moveEntity } from "../../engine/systems/map";
import { createGameClock } from "../music/clock";
import { musicLayerCount } from "../music/player";
import * as synthesis from "./synthesis";
import { createSoundPlayer } from "../../engine/network/sound";
import { createSnapshot } from "../../engine/snapshot";
import { ensureAudio, getMusicOutput, muteAudio, unmuteAudio } from "./resumable";
import { getMusicRoom, setMusicRoom, updateSoundPositions } from "./spatial";

jest.mock("./createWorker", () => ({ createSoundWorker: () => undefined }));
jest.mock("../music/synthesis", () => ({
  ...jest.requireActual("../music/synthesis"),
  renderLayer: (name: string) => ({
    name,
    rate: 22050,
    channels: [Float32Array.of(0.25)],
    pan: 0,
  }),
}));

// Exercise playback and preset selection with one sample per synthesized sound.
const { play, loadSounds } = jest.requireActual<typeof import(".")>(".");

const AudioContext = (window as any).AudioContext;

describe("sound", () => {
  let synthesized: jest.SpyInstance;
  let buffers: jest.SpyInstance;
  let starts: number[];
  let offsets: number[];
  let sources: AudioBufferSourceNode[];
  let gains: { gain: { value: number } }[];

  beforeAll(() => ensureAudio());

  beforeEach(() => {
    synthesized = jest.spyOn(synthesis, "synthesizeSound");
    buffers = jest.spyOn(AudioContext.prototype, "createBuffer");
    starts = [];
    offsets = [];
    sources = [];
    const createBufferSource = AudioContext.prototype.createBufferSource;
    jest
      .spyOn(AudioContext.prototype, "createBufferSource")
      .mockImplementation(function (this: unknown) {
        const node = createBufferSource.call(this);
        sources.push(node);
        node.start = (time: number, offset: number) => {
          starts.push(time);
          offsets.push(offset);
        };
        return node;
      });
    gains = [];
    const createGain = AudioContext.prototype.createGain;
    jest
      .spyOn(AudioContext.prototype, "createGain")
      .mockImplementation(function (this: unknown) {
        const node = createGain.call(this);
        gains.push(node);
        return node;
      });
  });

  afterEach(() => jest.restoreAllMocks());

  it("plays the first and last equip notes 45 ms apart for an ace", () => {
    play(undefined, undefined, "equip", { seed: 0, notes: 4, spacing: 45 });
    play(undefined, undefined, "ace", { seed: 0 });
    expect(starts.slice(4)).toEqual(starts.slice(0, 2));
    expect(sources[4].buffer).toBe(sources[0].buffer);
    expect(sources[5].buffer).toBe(sources[3].buffer);
  });

  it.each(["rain", "sail"] as const)(
    "synthesizes %s once per seed at different positions",
    (preset) => {
      const world = createAreaWorld("|♀ |", { size: 64 });
      for (let drop = 0; drop < 20; drop += 1) {
        play(world, { POSITION: { x: drop % 8, y: 0 } }, preset, {
          delay: drop,
          seed: 1,
        });
      }
      expect(starts).toHaveLength(20);
      expect(synthesized).toHaveBeenCalledTimes(1);
    }
  );

  it("moves the outside filter and backing together across a doorway", () => {
    const world = createAreaWorld(`
|      |
| ╒╦╦╕ |
| ╠╬╬╣ |
| ╞╪╪╡ |
| └D┴┘ |
|  ♀   |
|      |
`, { legend: { D: "wood_door" } });
    assignBuilding(world, { x: 3, y: 2 });
    const hero = assertHero(world);
    const emitter = { POSITION: { ...hero.POSITION } };
    const options = { seed: 0 } as const;
    const music = getMusicRoom(getMusicOutput()!);
    setMusicRoom(false);
    const filterFade = jest.spyOn(music.filter.frequency, "setTargetAtTime");
    const backingFade = jest.spyOn(music.backing.gain, "setTargetAtTime");
    const filters = jest.spyOn(AudioContext.prototype, "createBiquadFilter");
    play(world, emitter, "bubble", { ...options, variant: 1 });
    expect(filters).toHaveBeenCalledTimes(1);
    play(world, emitter, "rain", options);
    const filter = filters.mock.results[0].value;
    const frequency = filter.frequency;
    const open = frequency.value;
    const transition = jest.spyOn(frequency, "setTargetAtTime");

    step(world, 15);
    trigger(world, "interact");
    holdMove(world, ["up"]);
    advanceUntil(world, () => !!hero.LAYER?.structure, 3000);
    expect(frequency.value).toBeLessThan(open / 4);
    expect(filter.Q.value).toBe(music.filter.Q.value);
    expect(filterFade.mock.calls).toEqual(transition.mock.calls);
    const [, entered, fade] = transition.mock.calls[0];
    expect(backingFade).toHaveBeenLastCalledWith(0.4, entered, fade);
    play(world, emitter, "beam", { ...options, variant: 3 });
    play(world, hero, "move", options);
    const room = filters.mock.results[1].value;
    expect(room.frequency.value).toBe(open);
    play(world, emitter, "rain", options);
    holdMove(world, ["down"]);
    advanceUntil(world, () => !hero.LAYER?.structure, 1000);
    expect(frequency.value).toBe(open);
    expect(transition).toHaveBeenCalledTimes(2);
    expect(filterFade.mock.calls).toEqual(transition.mock.calls);
    const [, left] = transition.mock.calls[1];
    expect(backingFade).toHaveBeenLastCalledWith(1, left, fade);
    expect(filters).toHaveBeenCalledTimes(2);
  });

  it("picks one of a few seeds when none is given", () => {
    for (let cast = 0; cast < 20; cast += 1) play(undefined, undefined, "beam", { variant: 3 });

    expect(starts).toHaveLength(20);
    expect(synthesized.mock.calls.length).toBeGreaterThan(1);
    expect(synthesized.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("culls distant deaths before synthesis and pans audible hits across the map seam", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const pan = jest.spyOn(AudioContext.prototype, "createStereoPanner");
    play(world, { POSITION: { x: 0, y: 10 } }, "die", { seed: 1 });
    expect(synthesized).not.toHaveBeenCalled();
    expect(starts).toEqual([]);

    for (const x of [0, 5, 59])
      play(world, { POSITION: { x, y: 0 } }, "hit", { seed: 1 });
    expect(synthesized).toHaveBeenCalledTimes(1);
    expect(buffers).toHaveBeenCalledTimes(1);
    expect(gains[0].gain.value).toBe(Math.SQRT2);
    expect(gains[1].gain.value).toBeLessThan(gains[0].gain.value);
    expect(gains[2].gain.value).toBe(gains[1].gain.value);
    const pans = pan.mock.results.map(({ value }) => value.pan.value);
    expect(pans[0]).toBe(0);
    expect(pans[1]).toBeGreaterThan(0);
    expect(pans[2]).toBe(-pans[1]);
  });

  it("plays a room-sized attack at the far corner while keeping normal audio distance", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const origin = { POSITION: { x: 19, y: 11 } };
    expect(play(world, origin, "blast", { seed: 1 })).toBe(false);
    expect(play(world, origin, "blast", { seed: 1, range: 18 })).toBe(true);
    expect(starts).toHaveLength(1);
    const distantGain = gains[0].gain.value;
    moveEntity(world, assertHero(world), { x: 0, y: 1 });
    expect(gains[0].gain.value).toBeGreaterThan(distantGain);
  });

  it("keeps nearby interactions and orb warnings audible and fades faster beyond the hero's sight", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const level = (
      preset: "prompt" | "danger" | "beam" | "fire",
      y: number
    ) => {
      play(world, { POSITION: { x: 0, y } }, preset, { seed: 1 });
      return gains[gains.length - 1].gain.value / Math.SQRT2;
    };
    const light = assertHero(world).LIGHT!;
    light.visibility = 6;
    expect(level("prompt", 1)).toBe(1);
    const inside = level("danger", 5);
    const boundary = level("danger", 6);
    const outside = level("danger", 7);
    expect(boundary).toBeGreaterThan(0.25);
    expect(outside / boundary).toBeLessThan(boundary / inside);

    light.visibility = defaultLight.visibility;
    expect(level("danger", 6)).toBeLessThan(boundary);
    expect(level("beam", 6)).toBeGreaterThan(0.75);
    expect(level("fire", 4)).toBeLessThan(0.07);
    expect(level("beam", 9)).toBeLessThan(level("beam", 8));
    const started = starts.length;
    play(world, { POSITION: { x: 0, y: 10 } }, "beam");
    expect(starts).toHaveLength(started);
  });

  it.each([20, 30, 50])("reduces the falloff of sounds in fixed rooms at priority %s", (priority) => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const hero = assertHero(world);
    const center = { ...hero.POSITION };
    const room = createViewpoint(world, {
      POSITION: center,
      RENDERABLE: { generation: 0 },
      VIEWABLE: { active: false, priority },
    });
    play(world, { POSITION: center }, "fire", { seed: 0 });
    play(world, { POSITION: { x: center.x, y: center.y + 6 } }, "fire", { seed: 0 });
    const relativeVolume = () => gains[1].gain.value / gains[0].gain.value;
    const ratio = relativeVolume();
    const direct = gains[0].gain.value;
    room.VIEWABLE.active = true;
    updateSoundPositions(world);
    expect(gains[0].gain.value).toBeCloseTo(direct * 0.8);
    expect(relativeVolume()).toBeGreaterThan(ratio);
    expect(play(world, { POSITION: { x: center.x, y: center.y + 10 } }, "fire")).toBe(false);
    room.VIEWABLE.active = false;
    updateSoundPositions(world);
    expect(gains[0].gain.value).toBeCloseTo(direct);
    expect(relativeVolume()).toBeCloseTo(ratio);
  });

  it("seeks into a beam that is already sounding when it becomes audible", () => {
    play(undefined, undefined, "beam", { offset: 375, variant: 3 });
    expect(offsets).toEqual([0.375]);
  });

  it("schedules the cached notes of a melody on the audio clock", () => {
    play(undefined, undefined, "talk", { notes: 3, spacing: 50, seed: 0 });
    play(undefined, undefined, "talk", {
      notes: 3,
      spacing: 50,
      pattern: [true, false, true],
      seed: 0,
    });

    expect(synthesized).toHaveBeenCalledTimes(3);
    expect(starts).toEqual([0, 0.05, 0.1, 0, 0.1]);
  });

  it("staggers positioned sounds on the same tick while preserving UI and melody timing", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const emitter = { POSITION: { x: 0, y: 0 } };
    const options = { seed: 0, delay: 100 } as const;
    const random = jest.spyOn(Math, "random").mockReturnValue(0);

    play(world, undefined, "confirm", { delay: 100, seed: 0 });
    play(world, emitter, "talk", options);
    random.mockReturnValue(0.5);
    play(world, emitter, "talk", { ...options, notes: 3, spacing: 50 });
    random.mockReturnValue(0.9);
    play(world, emitter, "talk", options);

    const hero = assertHero(world);
    play(world, hero, "move", { seed: 0 });
    play(world, hero, "hit", { ...options });
    play(world, emitter, "harvest", { ...options, actor: hero });
    expect(starts).toEqual([0.1, 0.1, 0.1125, 0.1625, 0.2125, 0.1405, 0, 0.1, 0.1]);
  });

  it("cancels just the notes that have not started when a predicted action is rejected", () => {
    const controller = new AbortController();
    play(undefined, undefined, "trap", { notes: 3, spacing: 70 }, controller.signal);
    expect(starts).toEqual([0, 0.07, 0.14]);
    const stops = sources.map(source => jest.spyOn(source, "stop"));
    controller.abort();
    expect(stops.map(stop => stop.mock.calls.length)).toEqual([0, 1, 1]);
  });

  it("cancels future animation notes on transfer and unowned notes on mute", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const sounds = createSoundPlayer();
    sounds.receive(world, { sequence: 1, serverTime: 0, snapshot: createSnapshot(world) });
    play(world, undefined, "unlock", { notes: 2, spacing: 80 });
    play(undefined, undefined, "open", { delay: 100 });
    const stops = sources.map(source => jest.spyOn(source, "stop"));
    sounds.reset();
    expect(stops.map(stop => stop.mock.calls.length)).toEqual([0, 1, 0]);
    muteAudio();
    unmuteAudio();
    expect(stops.map(stop => stop.mock.calls.length)).toEqual([0, 1, 1]);
  });

  it("detunes each cue in five-cent steps and keeps harmonic sounds in tune", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const roll = jest.spyOn(Math, "random");
    for (let step = 0; step < 7; step++) {
      roll.mockReturnValue((step + 0.5) / 7);
      play(world, undefined, "hit", { seed: 0 });
    }
    for (const preset of ["level", "fountain", "totem"] as const) {
      play(world, undefined, preset, { notes: 2, seed: 0 });
    }
    const rates = sources.map(source => source.playbackRate.value);
    expect(rates.slice(0, 7).map(rate => Math.round(1200 * Math.log2(rate)))).toEqual([-15, -10, -5, 0, 5, 10, 15]);
    expect(rates.slice(7)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(sources[6].buffer).toBe(sources[0].buffer);
  });

  it("pans a playing cue as its source moves past a stationary hero", () => {
    const world = createAreaWorld("|D ♀ |", { size: 64, legend: { D: "dummy" } });
    const dummy = world.assertComponents(world.getEntities(["NPC"]).find(entity => entity.NPC.type === "dummy")!, ["POSITION"]);
    const hero = assertHero(world);
    const panners = jest.spyOn(AudioContext.prototype, "createStereoPanner");
    play(world, dummy, "totem", { variant: 2 });
    const pan = panners.mock.results[0].value.pan;
    expect(pan.value).toBeLessThan(0);
    moveEntity(world, dummy, { x: hero.POSITION.x + 2, y: hero.POSITION.y });
    expect(pan.value).toBeGreaterThan(0);
    expect(starts).toHaveLength(1);
  });

  it("fades an active sound over the hero's movement tick and leaves UI sounds centered", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const hero = assertHero(world);
    const tick = world.assertByIdAndComponents(hero.MOVABLE.reference, [
      "REFERENCE",
    ]).REFERENCE.tick;
    const panners = jest.spyOn(AudioContext.prototype, "createStereoPanner");
    play(world, undefined, "prompt", { variant: 2, seed: 0 });
    play(world, { POSITION: { x: 2, y: 0 } }, "prompt", { variant: 2, seed: 0 });
    expect(panners).toHaveBeenCalledTimes(1);
    expect(gains[0].gain.value).toBe(1);
    const gain = gains[1].gain as AudioParam;
    const volume = jest.spyOn(gain, "linearRampToValueAtTime");
    const pan = jest.spyOn(
      panners.mock.results[0].value.pan,
      "linearRampToValueAtTime"
    );
    moveEntity(world, hero, { x: 2, y: 0 });
    expect(volume).toHaveBeenLastCalledWith(Math.SQRT2, tick / 1000);
    expect(pan).toHaveBeenLastCalledWith(0, tick / 1000);
    moveEntity(world, hero, { x: 3, y: 0 });
    expect(pan.mock.calls[1][0]).toBeLessThan(0);
    moveEntity(world, hero, { x: 2, y: 11 }, false);
    expect(volume).toHaveBeenLastCalledWith(0, 0);
    sources[1].onended!.call(sources[1], new Event("ended"));
    moveEntity(world, hero, { x: 2, y: 0 });
    expect(volume).toHaveBeenCalledTimes(3);
    expect(starts).toHaveLength(2);
    expect(synthesized).toHaveBeenCalledTimes(1);
  });

  it("pans hero footsteps and hits from the active viewpoint without delaying them", () => {
    const world = createAreaWorld("|♀ |", { size: 64 });
    const hero = assertHero(world);
    const view = createViewpoint(world, {
      POSITION: { x: 5, y: 0 },
      RENDERABLE: { generation: 0 },
      VIEWABLE: { active: false, priority: 90 },
    });
    const clock = createGameClock(world);
    const panners = jest.spyOn(AudioContext.prototype, "createStereoPanner");
    const pan = (index: number) => panners.mock.results[index].value.pan.value;
    const options = { seed: 0, delay: 100 } as const;
    jest.spyOn(Math, "random").mockReturnValue(0.9);

    play(world, hero, "move", options);
    expect(pan(0)).toBe(0);
    const centered = gains[0].gain.value;
    view.VIEWABLE.active = true;
    clock.advance(35);
    expect(pan(0)).toBeLessThan(0);
    expect(gains[0].gain.value).toBeLessThan(centered);

    const target = { POSITION: { x: 1, y: 0 } };
    play(world, hero, "move", options);
    play(world, target, "hit", { ...options, actor: hero });
    expect(pan(1)).toBe(pan(0));
    expect(pan(2)).toBeGreaterThan(pan(1));
    expect(pan(2)).toBeLessThan(0);
    expect(starts).toEqual([0.1, 0.1, 0.1]);

    moveEntity(world, hero, { x: 6, y: 0 });
    expect(pan(1)).toBeGreaterThan(0);
    expect(pan(2)).toBeLessThan(0);
    moveEntity(world, view, { x: 63, y: 0 }, false);
    expect(pan(2)).toBeGreaterThan(0);
    view.VIEWABLE.active = false;
    clock.advance(35);
    expect(pan(1)).toBe(0);
    expect(pan(2)).toBeLessThan(0);
  });

  it("starts the level-up phrase on D and uses the D Hijaz scale", () => {
    play(undefined, undefined, "level", { notes: 12, seed: 3 });
    const pitches = synthesized.mock.calls.map(([params]) => {
      const frequency = 3528 * (params.p_base_freq ** 2 + 0.001);
      return Math.round(69 + 12 * Math.log2(frequency / 440));
    });
    expect(pitches).toEqual([50, 51, 54, 55, 57, 58, 60, 62, 66, 69, 72, 74]);
  });

  it("loads every listed variant and seed once before playback", async () => {
    const progress = jest.fn();
    const loading = loadSounds({ move: [300, 266], open: [600] }, progress);
    expect(loadSounds()).toBe(loading);
    await loading;
    const total = synthesized.mock.calls.length + musicLayerCount();
    expect(musicLayerCount()).toBeGreaterThan(0);
    expect(progress).toHaveBeenNthCalledWith(1, 0, total);
    expect(progress).toHaveBeenLastCalledWith(total, total);
    const counts = progress.mock.calls.map(([count]) => count);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts).toContain(total - 1);
    synthesized.mockClear();

    for (const seed of [0, 1, 2, 3] as const) {
      play(undefined, undefined, "danger", { variant: 72, intensity: 1, seed });
      play(undefined, undefined, "level", { variant: 12, seed });
      play(undefined, undefined, "arrow", { variant: 4, seed });
      play(undefined, undefined, "sail", { seed });
      play(undefined, undefined, "open", { intensity: 600, seed });
      for (const intensity of [300, 266]) {
        for (const variant of [1, 2, 3] as const) {
          play(undefined, undefined, "move", { intensity, variant, seed });
        }
      }
    }
    expect(synthesized).not.toHaveBeenCalled();

    // sounds with other options are synthesized when first played
    play(undefined, undefined, "magic", { intensity: 3, seed: 0 });
    expect(synthesized).toHaveBeenCalledTimes(1);
  });
});
