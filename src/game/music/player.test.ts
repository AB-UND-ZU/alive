import { createSoundWorker } from "../sound/createWorker";
import {
  getMusicOutput,
  setAudioContext,
  muteAudio,
  unmuteAudio,
} from "../sound/resumable";
import { getMusicRoom } from "../sound/spatial";
import {
  loadMusic,
  musicTime,
  applyMusicMix,
  fadeBackingForWarp,
  recoverBackingAfterFailedWarp,
  setMusicEnabled,
  stopMusic,
} from "./player";
import { musicLayers, renderLayer } from "./synthesis";
import type { MusicLayer } from "./synthesis";

jest.mock("./synthesis", () => ({
  musicLayers: [
    "bass",
    "bossD4",
    "bossD5",
    "heartbeat",
    "heartbeatCritical",
    "hats",
    "pet",
    "water",
    "ice",
    "sand",
    "buildings",
    "houses",
    "igloos",
    "tutorial",
    "oakBoss",
    "wormBoss",
    "glacier",
    "giant",
  ],
  beatMs: 350,
  renderLayer: jest.fn(),
}));

beforeEach(() => {
  (renderLayer as jest.Mock).mockImplementation((name) => ({
    name,
    rate: 22050,
    channels: [new Float32Array(16)],
    pan: 0,
  }));
});

afterEach(() => {
  stopMusic();
  setMusicEnabled(true);
  setAudioContext();
});

it("reads the device preference only when playback or settings need it", () => {
  localStorage.setItem("alive.bgMusic", "off");
  const read = jest.spyOn(Storage.prototype, "getItem");
  try {
    jest.isolateModules(() => {
      const player: typeof import("./player") = jest.requireActual("./player");
      expect(read).not.toHaveBeenCalledWith("alive.bgMusic");
      expect(player.isMusicEnabled()).toBe(false);
      player.setMusicEnabled(true);
      expect(player.isMusicEnabled()).toBe(true);
      expect(localStorage.getItem("alive.bgMusic")).toBe("on");
    });
  } finally {
    read.mockRestore();
  }
});

const setTime = (context: AudioContext, time: number) =>
  Object.defineProperty(context, "currentTime", {
    value: time,
    configurable: true,
  });

async function startPlayback() {
  const context = new AudioContext();
  setAudioContext(context);
  await loadMusic();
  await context.resume();
  const createGain = context.createGain.bind(context);
  const gain = jest.spyOn(context, "createGain").mockImplementation(() => {
    const node = createGain();
    jest.spyOn(node, "connect");
    return node;
  });
  const sources = jest.spyOn(context, "createBufferSource");
  musicTime();
  setTime(context, 1);
  const normal: GainNode = gain.mock.results[1].value;
  const nodes = new Map<MusicLayer, GainNode>(
    musicLayers.map((name, index) => [name, gain.mock.results[index + 2].value])
  );
  const gains = new Map(
    Array.from(nodes, ([name, node]) => [name, node.gain])
  );
  return { context, gains, nodes, normal, sources };
}

it("finishes a partial worker result, reuses buffers and keeps FX mute independent", async () => {
  const context = new AudioContext();
  setAudioContext(context);
  const buffers = jest.spyOn(context, "createBuffer");
  const sources = jest.spyOn(context, "createBufferSource");
  const worker = {
    onmessage: jest.fn(),
    onerror: jest.fn(),
    postMessage: jest.fn(),
    terminate: jest.fn(),
  };
  (createSoundWorker as jest.Mock).mockReturnValueOnce(worker);
  const loaded = loadMusic();
  expect(loadMusic()).toBe(loaded);
  worker.onmessage({
    data: {
      name: "bass",
      rate: 22050,
      channels: [new Float32Array(16)],
      pan: 0,
    },
  });
  worker.onerror({ preventDefault() {} });
  await loaded;
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(renderLayer).toHaveBeenCalledTimes(musicLayers.length - 1);
  expect(renderLayer).toHaveBeenCalledWith("bossD4");
  expect(buffers).toHaveBeenCalledTimes(musicLayers.length);
  expect(sources).not.toHaveBeenCalled();
  await context.resume();
  muteAudio();
  expect(musicTime()).toBeCloseTo(-0.1);
  applyMusicMix({ bass: 1 });
  applyMusicMix({ bass: 0.5 });
  expect(sources).toHaveBeenCalledTimes(musicLayers.length);
  const bass = sources.mock.results[0].value;
  const stop = jest.spyOn(bass, "stop");
  applyMusicMix({ bass: 0.5, bossD4: 1 });
  expect(sources).toHaveBeenCalledTimes(musicLayers.length);
  setMusicEnabled(false);
  expect(stop).toHaveBeenCalledWith(0.2);
  expect(musicTime()).toBeUndefined();
  setMusicEnabled(true);
  await loadMusic();
  expect(buffers).toHaveBeenCalledTimes(musicLayers.length);
  expect(musicTime()).toBeCloseTo(-0.2);
  expect(sources).toHaveBeenCalledTimes(2 * musicLayers.length);
  unmuteAudio();
});

it("finishes layers lost in the same window together with a 15 ms fade", async () => {
  const { context, gains, sources } = await startPlayback();
  const hats = gains.get("hats")!;
  const pet = gains.get("pet")!;
  const fadeHats = jest.spyOn(hats, "linearRampToValueAtTime");
  const fadePet = jest.spyOn(pet, "linearRampToValueAtTime");
  const holdHats = jest.spyOn(hats, "setValueAtTime");
  const holdPet = jest.spyOn(pet, "setValueAtTime");
  applyMusicMix({ hats: 1, pet: 1 });

  setTime(context, 1.1);
  applyMusicMix({ hats: 1 });
  setTime(context, 1.5);
  applyMusicMix({});
  expect(holdHats.mock.calls).toEqual(holdPet.mock.calls);
  expect(fadeHats.mock.calls).toEqual(fadePet.mock.calls);
  const [volume, fadeStart] = holdHats.mock.calls[0];
  expect(volume).toBe(0.5);
  expect(fadeStart).toBeCloseTo(5.685, 4);
  const [endVolume, fadeEnd] = fadeHats.mock.calls[0];
  expect(endVolume).toBe(0);
  expect(fadeEnd).toBeCloseTo(5.7);

  setTime(context, 5.8);
  applyMusicMix({});
  expect(fadeHats).toHaveBeenCalledTimes(1);
  expect(fadePet).toHaveBeenCalledTimes(1);
  applyMusicMix({ hats: 1, pet: 1 });
  expect(hats.value).toBe(0.5);
  expect(pet.value).toBe(0.5);
  expect(sources).toHaveBeenCalledTimes(musicLayers.length);
});

it.each([false, true])(
  "ends hats, building piano, and boss on the same grid (new world: %s)",
  async (newWorld) => {
    const { context, gains } = await startPlayback();
    const mix = { hats: 1, buildings: 1, bossD4: 1 };
    const automation = (Object.keys(mix) as (keyof typeof mix)[]).map((layer) => {
      const gain = gains.get(layer)!;
      return {
        hold: jest.spyOn(gain, "setValueAtTime"),
        fade: jest.spyOn(gain, "linearRampToValueAtTime"),
      };
    });

    applyMusicMix(mix);
    setTime(context, 1.5);
    applyMusicMix({}, newWorld);
    setTime(context, 3);
    applyMusicMix({}, true);
    for (const { hold, fade } of automation) {
      expect(hold).toHaveBeenCalledTimes(1);
      expect(hold.mock.calls[0][0]).toBe(0.5);
      expect(hold.mock.calls[0][1]).toBeCloseTo(5.685, 4);
      expect(fade).toHaveBeenCalledTimes(1);
      expect(fade.mock.calls[0][0]).toBe(0);
      expect(fade.mock.calls[0][1]).toBeCloseTo(5.7, 4);
    }
  }
);

it.each(["houses", "igloos"] as const)(
  "crossfades from the fort melody to %s on the shared clock",
  async (layer) => {
    const { context, gains, nodes } = await startPlayback();
    const fort = gains.get("buildings")!;
    expect(nodes.get(layer)!.connect).toHaveBeenCalledWith(getMusicOutput());
    const fade = jest.spyOn(fort, "setTargetAtTime");
    const ramp = jest.spyOn(fort, "linearRampToValueAtTime");
    applyMusicMix({ buildings: 1 });
    setTime(context, 1.5);
    applyMusicMix({ [layer]: 1 });
    expect(fade).toHaveBeenLastCalledWith(0, 1.5, 0.075);
    expect(ramp).not.toHaveBeenCalled();
    expect(gains.get(layer)!.value).toBe(0.5);
  }
);

it("uses the following phrase after the cutoff and cancels a fade when the layer returns", async () => {
  const { context, gains } = await startPlayback();
  const pet = gains.get("pet")!;
  const fade = jest.spyOn(pet, "linearRampToValueAtTime");
  const cancel = jest.spyOn(pet, "cancelScheduledValues");
  const hold = jest.spyOn(pet, "setValueAtTime");
  const target = jest.spyOn(pet, "setTargetAtTime");
  applyMusicMix({ pet: 1 });

  setTime(context, 1.55);
  applyMusicMix({});
  expect(hold.mock.calls[0][1]).toBeCloseTo(8.485, 4);
  expect(fade.mock.calls[0][1]).toBeCloseTo(8.5);
  setTime(context, 8.49);
  pet.value = 0.2;
  applyMusicMix({ pet: 1 });
  expect(cancel).toHaveBeenCalledWith(8.49);
  expect(hold).toHaveBeenLastCalledWith(0.2, 8.49);
  expect(target).toHaveBeenLastCalledWith(0.5, 8.49, 0.075);
});

it("cancels the previous world's ending while keeping a layer shared by both worlds", async () => {
  const { context, gains, sources } = await startPlayback();
  const pet = gains.get("pet")!;
  const cancel = jest.spyOn(pet, "cancelScheduledValues");
  const fade = jest.spyOn(pet, "linearRampToValueAtTime");
  applyMusicMix({ bass: 1, pet: 1 });
  setTime(context, 1.2);
  applyMusicMix({ bass: 1 });
  setTime(context, 2);
  applyMusicMix({ bass: 1 }, true);
  expect(cancel).toHaveBeenCalledWith(2);
  expect(fade).toHaveBeenLastCalledWith(0, 2.15);
  expect(gains.get("bass")!.value).toBe(0.6);
  expect(sources).toHaveBeenCalledTimes(musicLayers.length);
});

it("holds a weighted slot through its ending while exempt layers play", async () => {
  const { context, gains } = await startPlayback();
  const exempt = { hats: 1, buildings: 1, bossD4: 1, heartbeat: 1 };
  const target = jest.spyOn(gains.get("sand")!, "setTargetAtTime");
  applyMusicMix({ ...exempt, water: 1, ice: 1 });
  setTime(context, 1.2);
  applyMusicMix({ ...exempt, water: 1, sand: 1 });
  setTime(context, 5.65);
  applyMusicMix({ ...exempt, water: 1, sand: 1 });
  expect(target).not.toHaveBeenCalled();
  for (const layer of Object.keys(exempt) as (keyof typeof exempt)[])
    expect(gains.get(layer)!.value).toBe(0.5);

  setTime(context, 5.71);
  applyMusicMix({ ...exempt, water: 1, sand: 1 });
  expect(target).toHaveBeenCalledWith(0.5, 5.71, 0.075);
});

it("fades the backing with the music filter and keeps the building piano clear", async () => {
  const { context, gains, nodes, normal, sources } = await startPlayback();
  const output = getMusicOutput()!;
  const { backing, filter } = getMusicRoom(output);
  const backingFade = jest.spyOn(backing.gain, "setTargetAtTime");
  const filterFade = jest.spyOn(filter.frequency, "setTargetAtTime");
  const stop = jest.spyOn(sources.mock.results[0].value, "stop");
  const mix = { bass: 1, buildings: 1, water: 0.4, hats: 1, pet: 1 };

  expect(nodes.get("bass")!.connect).toHaveBeenCalledWith(normal);
  expect(normal.connect).toHaveBeenCalledWith(backing);
  expect(nodes.get("tutorial")!.connect).toHaveBeenCalledWith(filter);
  expect(nodes.get("buildings")!.connect).toHaveBeenCalledWith(output);
  for (const layer of ["water", "hats", "pet", "bossD4"] as const)
    expect(nodes.get(layer)!.connect).toHaveBeenCalledWith(filter);

  applyMusicMix(mix);
  applyMusicMix({ ...mix, indoors: true });
  expect(backingFade).toHaveBeenLastCalledWith(0.4, context.currentTime, 0.28);
  expect(filterFade).toHaveBeenLastCalledWith(1350, context.currentTime, 0.28);
  expect(filter.Q.value).toBe(-6);
  expect(gains.get("bass")!.value).toBe(0.6);
  expect(gains.get("buildings")!.value).toBe(0.5);
  applyMusicMix({ ...mix, indoors: true });
  expect(backingFade).toHaveBeenCalledTimes(1);

  setTime(context, 1.35);
  applyMusicMix(mix);
  expect(backingFade).toHaveBeenLastCalledWith(1, context.currentTime, 0.28);
  expect(filterFade).toHaveBeenLastCalledWith(
    context.sampleRate / 2,
    context.currentTime,
    0.28
  );
  expect(sources).toHaveBeenCalledTimes(musicLayers.length);
  expect(stop).not.toHaveBeenCalled();
});

it("crossfades backings on four-bar boundaries and holds a phrase before returning to normal", async () => {
  const { context, gains, normal } = await startPlayback();
  const oak = gains.get("oakBoss")!;
  const fadeOak = jest.spyOn(oak, "linearRampToValueAtTime");
  const fadeNormal = jest.spyOn(normal.gain, "linearRampToValueAtTime");
  const atOak = jest.spyOn(oak, "setValueAtTime");
  const unused = jest.spyOn(gains.get("wormBoss")!, "linearRampToValueAtTime");

  applyMusicMix({ bass: 1 });
  setTime(context, 2);
  applyMusicMix({ backing: "oakBoss", bass: 1 });
  expect(atOak.mock.calls[0][0]).toBe(0);
  expect(atOak.mock.calls[0][1]).toBeCloseTo(5.64);
  expect(fadeOak.mock.calls[0][0]).toBe(0.6);
  expect(fadeOak.mock.calls[0][1]).toBeCloseTo(5.7);
  expect(fadeNormal.mock.calls[0][0]).toBe(0);
  expect(fadeNormal.mock.calls[0][1]).toBeCloseTo(5.7);
  expect(unused).not.toHaveBeenCalled();

  setTime(context, 6.4);
  applyMusicMix({ bass: 1 }, true);
  expect(fadeOak.mock.calls[1][0]).toBe(0);
  expect(fadeOak.mock.calls[1][1]).toBeCloseTo(16.9);
  expect(fadeNormal.mock.calls[1][0]).toBe(1);
  expect(fadeNormal.mock.calls[1][1]).toBeCloseTo(16.9);
});

it("cancels an aligned backing change on re-entry and can fade to silence", async () => {
  const { context, gains, normal } = await startPlayback();
  const giant = gains.get("giant")!;
  const cancelGiant = jest.spyOn(giant, "cancelScheduledValues");
  const cancelNormal = jest.spyOn(normal.gain, "cancelScheduledValues");
  const fadeGiant = jest.spyOn(giant, "linearRampToValueAtTime");
  const fadeNormal = jest.spyOn(normal.gain, "linearRampToValueAtTime");

  const fadeHats = jest.spyOn(gains.get("hats")!, "setTargetAtTime");
  applyMusicMix({ backing: "giant", hats: 1 });
  setTime(context, 2);
  applyMusicMix({});
  expect(fadeNormal.mock.calls[0][1]).toBeCloseTo(11.3);
  setTime(context, 3);
  applyMusicMix({ backing: "giant", hats: 1 });
  expect(cancelGiant.mock.calls[0][0]).toBeCloseTo(11.24);
  expect(cancelNormal.mock.calls[0][0]).toBeCloseTo(11.24);

  setTime(context, 4);
  applyMusicMix({ backing: "silent", houses: 1 });
  expect(fadeGiant.mock.calls[1][0]).toBe(0);
  expect(fadeGiant.mock.calls[1][1]).toBeCloseTo(5.7);
  expect(fadeNormal).toHaveBeenCalledTimes(1);
  expect(fadeHats).toHaveBeenLastCalledWith(0, 4, 0.075);
  expect(gains.get("houses")!.value).toBe(0.5);
});

it("fades the backing as the portal starts and waits for the destination mix", async () => {
  const { context, gains, normal } = await startPlayback();
  const tutorial = gains.get("tutorial")!;
  const fadeTutorial = jest.spyOn(tutorial, "linearRampToValueAtTime");
  const cancelNormal = jest.spyOn(normal.gain, "cancelScheduledValues");
  const startGlacier = jest.spyOn(gains.get("glacier")!, "setValueAtTime");
  const fadeGlacier = jest.spyOn(gains.get("glacier")!, "linearRampToValueAtTime");

  applyMusicMix({ backing: "tutorial", bass: 1 });
  setTime(context, 1.2);
  applyMusicMix({ bass: 1 });
  setTime(context, 1.55);
  fadeBackingForWarp(3);
  expect(cancelNormal.mock.calls[0][0]).toBeCloseTo(11.24);
  expect(fadeTutorial.mock.calls[1][0]).toBe(0);
  expect(fadeTutorial.mock.calls[1][1]).toBeCloseTo(4.55);

  setTime(context, 4.1);
  applyMusicMix({ backing: "tutorial" });
  fadeBackingForWarp();
  expect(tutorial.value).toBe(0);
  expect(startGlacier).not.toHaveBeenCalled();
  expect(fadeTutorial).toHaveBeenCalledTimes(2);

  setTime(context, 4.62);
  applyMusicMix({ backing: "glacier" }, true);
  expect(startGlacier).toHaveBeenCalledWith(0, 4.62);
  expect(fadeGlacier.mock.calls[0][0]).toBe(0.6);
  expect(fadeGlacier.mock.calls[0][1]).toBeCloseTo(4.97);
  expect(tutorial.value).toBe(0);
});

it("restores the backing on the next mix after a failed warp", async () => {
  const { context, normal } = await startPlayback();
  const fade = jest.spyOn(normal.gain, "linearRampToValueAtTime");
  applyMusicMix({ bass: 1 });
  setTime(context, 2);
  fadeBackingForWarp();
  setTime(context, 3);
  applyMusicMix({ bass: 1 });
  expect(normal.gain.value).toBe(0);
  recoverBackingAfterFailedWarp();
  applyMusicMix({ bass: 1 });
  expect(fade).toHaveBeenCalledTimes(2);
  expect(fade.mock.calls[1][0]).toBe(1);
  expect(fade.mock.calls[1][1]).toBeCloseTo(3.35);
});

it("starts with the indoor mix when the first scene is inside", async () => {
  await startPlayback();
  const { backing, filter } = getMusicRoom(getMusicOutput()!);
  const fade = jest.spyOn(backing.gain, "setTargetAtTime");
  applyMusicMix({ bass: 1, buildings: 1, indoors: true }, true);
  expect(backing.gain.value).toBe(0.4);
  expect(filter.frequency.value).toBe(1350);
  expect(fade).not.toHaveBeenCalled();
});

it("gives terrain and piano a shared ending while swapping boss and heartbeat variants promptly", async () => {
  const { context, gains } = await startPlayback();
  const boss = gains.get("bossD4")!;
  const water = gains.get("water")!;
  const piano = gains.get("buildings")!;
  const holdWater = jest.spyOn(water, "setValueAtTime");
  const holdPiano = jest.spyOn(piano, "setValueAtTime");
  const fadeWater = jest.spyOn(water, "linearRampToValueAtTime");
  const fadePiano = jest.spyOn(piano, "linearRampToValueAtTime");

  applyMusicMix({ water: 0.4, buildings: 1, bossD4: 1, heartbeat: 1 });
  setTime(context, 3);
  applyMusicMix({ bossD5: 1, heartbeatCritical: 1 });
  expect(boss.value).toBe(0);
  expect(gains.get("bossD5")!.value).toBe(0.5);
  expect(gains.get("heartbeat")!.value).toBe(0);
  expect(gains.get("heartbeatCritical")!.value).toBe(0.5);
  expect(holdWater.mock.calls[0][0]).toBe(0.2);
  expect(holdPiano.mock.calls[0][0]).toBe(0.5);
  expect(holdWater.mock.calls[0][1]).toBeCloseTo(8.485, 4);
  expect(holdWater.mock.calls[0][1]).toBe(holdPiano.mock.calls[0][1]);
  expect(fadeWater.mock.calls).toEqual(fadePiano.mock.calls);
  expect(fadePiano.mock.calls[0][1]).toBeCloseTo(8.5);
});

it("discards a late silent batch and starts every layer at the same frame on retry", async () => {
  const context = new AudioContext();
  setAudioContext(context);
  await loadMusic();
  await context.resume();
  const gain = jest.spyOn(context, "createGain");
  const createSource = context.createBufferSource.bind(context);
  const start = jest.fn();
  const stop = jest.fn();
  jest.spyOn(context, "createBufferSource").mockImplementation(() => {
    const source = createSource();
    jest.spyOn(source, "start").mockImplementation(start);
    jest.spyOn(source, "stop").mockImplementation(stop);
    return source;
  });
  start.mockImplementationOnce((when: number) => setTime(context, when + 0.1));

  expect(musicTime()).toBeUndefined();
  expect(start.mock.calls).toHaveLength(musicLayers.length);
  expect(stop).toHaveBeenCalledTimes(musicLayers.length);
  expect(
    gain.mock.results.slice(1).every(({ value }) => value.gain.value === 0)
  ).toBe(true);
  const [failedStart] = start.mock.calls[0];

  start.mockClear();
  const time = musicTime();
  expect(time).toBeCloseTo(-0.1);
  expect(start.mock.calls).toHaveLength(musicLayers.length);
  const [sharedStart] = start.mock.calls[0];
  expect(sharedStart).toBeGreaterThan(failedStart);
  expect(
    start.mock.calls.every((args) => args.length === 1 && args[0] === sharedStart)
  ).toBe(true);

  start.mockClear();
  applyMusicMix({ bass: 1, pet: 1 });
  applyMusicMix({ bass: 1, buildings: 1 }, true);
  await context.suspend();
  expect(musicTime()).toBeUndefined();
  await context.resume();
  expect(musicTime()).toBe(time);
  expect(start).not.toHaveBeenCalled();
});
