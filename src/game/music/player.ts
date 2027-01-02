import { createSoundWorker } from "../sound/createWorker";
import {
  Backing,
  bossLayers,
  buildingLayers,
  heartbeatLayers,
  isSceneBacking,
  weightedLayerGroups,
  weightedLayerLimit,
} from "./groups";
import { getMusicOutput } from "../sound/resumable";
import { getMusicRoom, setMusicRoom } from "../sound/spatial";
import {
  beatMs,
  musicLayers,
  MusicLayer,
  MusicSamples,
} from "./synthesis";
import { musicLayerLoader } from "./catalog";

export type MusicMix = Partial<Record<MusicLayer, number>> & {
  indoors?: boolean;
  backing?: Backing;
  immediateBacking?: boolean;
};
type Track = { buffer: AudioBuffer; pan?: number };
type Playing = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  volume: number;
  scale: number;
  releaseEnd?: number;
};

const preference = "alive.bgMusic";
let enabled: boolean | undefined;
export const isMusicEnabled = () => {
  if (enabled === undefined) {
    try {
      enabled = localStorage.getItem(preference) !== "off";
    } catch {
      enabled = true;
    }
  }
  return enabled;
};
let origin: number | undefined;
let restartAfter = 0;
let output: GainNode | undefined;
let loading: Promise<void> | undefined;
const tracks = new Map<MusicLayer, Track>();
const playing = new Map<MusicLayer, Playing>();
const barSeconds = (4 * beatMs) / 1000;
const phraseSeconds = 2 * barSeconds;
const phraseFadeSeconds = 0.015;
const keepEndingAcrossWorlds = new Set<MusicLayer>([
  "hats",
  ...buildingLayers,
  ...bossLayers,
]);
const musicVolume = 0.5;
const backingTrackVolume = 0.6;
const normalBackingLayers = new Set<MusicLayer>([
  "kick",
  "bass",
  "rightPad",
  "innerVoice",
  "quietPad",
]);

const backingPhrase = 4 * barSeconds;
const backingFade = 0.06;
const warpFade = beatMs / 1000;
let normalBacking: GainNode | undefined;
let activeBacking: Backing | undefined;
let backingChange: { to: Backing; at: number } | undefined;
let backingWarp: { ends: number; recover?: true } | undefined;

const layerGroup = new Map<MusicLayer, number>();
weightedLayerGroups.forEach((layers, group) => {
  for (const name of layers) layerGroup.set(name, group);
});

function cancelRelease(track: Playing, when: number) {
  const gain = track.gain.gain;
  const current = gain.value;
  gain.cancelScheduledValues(when);
  gain.setValueAtTime(current, when);
  track.releaseEnd = undefined;
}

export function stopMusic() {
  if (output && playing.size) {
    const now = output.context.currentTime;
    restartAfter = now + 0.2;
    normalBacking?.gain.cancelScheduledValues(now);
    for (const [name, track] of playing) {
      if (isSceneBacking(name)) track.gain.gain.cancelScheduledValues(now);
      if (track.releaseEnd !== undefined) cancelRelease(track, now);
      track.gain.gain.setTargetAtTime(0, now, 0.035);
      track.source.stop(restartAfter);
    }
  }
  playing.clear();
  origin = undefined;
  normalBacking = undefined;
  activeBacking = undefined;
  backingChange = undefined;
  backingWarp = undefined;
}

export function setMusicEnabled(value: boolean) {
  enabled = value;
  try {
    localStorage.setItem(preference, value ? "on" : "off");
  } catch {
    /* Keep the session preference. */
  }
  if (!value) stopMusic();
}

export function musicLayerCount() {
  return getMusicOutput() ? musicLayers.length : 0;
}

export function loadMusic(report?: (prepared: number) => void) {
  const bus = getMusicOutput();
  if (!bus) return Promise.resolve();
  if (output === bus && loading) return loading;
  stopMusic();
  tracks.clear();
  restartAfter = 0;
  output = bus;
  const install = ({ name, channels, rate, pan }: MusicSamples) => {
    if (output !== bus) return;
    const buffer = bus.context.createBuffer(
      channels.length,
      channels[0].length,
      rate
    );
    channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
    tracks.set(name, { buffer, pan });
    report?.(tracks.size);
  };
  loading = (async () => {
    let worker: Worker | undefined;
    try {
      worker = createSoundWorker("music");
      if (worker) {
        const instance = worker;
        await new Promise<void>((resolve, reject) => {
          instance.onmessage = ({
            data,
          }: MessageEvent<MusicSamples | null | false>) => {
            try {
              if (data === false) reject();
              else if (data) install(data);
              else resolve();
            } catch (error) {
              reject(error);
            }
          };
          instance.onerror = (event) => {
            event.preventDefault();
            reject();
          };
          instance.onmessageerror = reject;
          instance.postMessage(null);
        });
        return;
      }
    } catch {
      // Finish any missing layers locally when the worker is unavailable.
    } finally {
      worker?.terminate();
    }
    const load = await musicLayerLoader();
    for (const name of musicLayers) {
      if (output !== bus) break;
      if (!tracks.has(name)) install(await load(name));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  })().catch((error) => {
    // Audio allocation can fail on memory-constrained devices. Still open the level.
    if (output !== bus) return;
    tracks.clear();
    loading = undefined;
    console.warn("Music unavailable", error);
  });
  return loading;
}

function startMusic(bus: GainNode) {
  const ctx = bus.context;
  const { filter, backing } = getMusicRoom(bus);
  const normal = ctx.createGain();
  normal.gain.value = 0;
  normal.connect(backing);
  let remaining = tracks.size;
  const releaseNormal = () => {
    if (--remaining === 0) normal.disconnect();
  };
  for (const [name, { buffer, pan }] of tracks) {
    const destination =
      buildingLayers.some((layer) => layer === name)
        ? bus
        : normalBackingLayers.has(name) ? normal : filter;
    const source = ctx.createBufferSource();
    source.loop = true;
    source.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    const panner = pan ? ctx.createStereoPanner() : undefined;
    if (panner && pan !== undefined) {
      panner.pan.value = (4 / Math.PI) * Math.atan2(1 + pan, 1 - pan) - 1;
      gain.connect(panner);
      panner.connect(destination);
    } else gain.connect(destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      panner?.disconnect();
      releaseNormal();
    };
    const volume = normalBackingLayers.has(name) || isSceneBacking(name)
      ? backingTrackVolume
      : musicVolume;
    const scale = volume * (pan ? Math.hypot(1 - pan, 1 + pan) : 1);
    playing.set(name, { source, gain, volume: 0, scale });
  }

  // Queue the entire score from sample zero on the same audio frame.
  const start =
    Math.ceil(Math.max(restartAfter, ctx.currentTime + 0.1) * ctx.sampleRate) /
    ctx.sampleRate;
  for (const { source } of playing.values()) source.start(start);
  if (ctx.currentTime + 0.02 < start) {
    normalBacking = normal;
    return start;
  }

  // A stall during scheduling can make a start late. Discard the still-silent
  // batch and let the next frame try again.
  for (const { source } of playing.values()) source.stop();
  playing.clear();
}

export function musicTime() {
  if (
    !output ||
    !isMusicEnabled() ||
    output !== getMusicOutput() ||
    output.context.state !== "running" ||
    tracks.size !== musicLayers.length
  )
    return;
  origin ??= startMusic(output);
  if (origin !== undefined) return output.context.currentTime - origin;
}

function backingParam(name: Backing) {
  if (name === "normal") return normalBacking?.gain;
  if (name !== "silent") return playing.get(name)?.gain.gain;
}

function backingVolume(name: Backing) {
  return name === "normal" ? 1 : name === "silent" ? 0 : playing.get(name)?.scale ?? 0;
}

function cancelBackingChange() {
  if (!activeBacking || !backingChange) return;
  const from = backingChange.at - backingFade;
  backingParam(activeBacking)?.cancelScheduledValues(from);
  backingParam(backingChange.to)?.cancelScheduledValues(from);
  backingChange = undefined;
}

export function fadeBackingForWarp(duration = warpFade) {
  if (backingWarp) {
    delete backingWarp.recover;
    return;
  }
  if (!output || !activeBacking) return;
  const when = output.context.currentTime;
  const ends = when + duration;
  if (backingChange && when < backingChange.at - backingFade) cancelBackingChange();
  for (const name of [activeBacking, backingChange?.to]) {
    const gain = name && backingParam(name);
    if (!gain) continue;
    const current = gain.value;
    gain.cancelScheduledValues(when);
    gain.setValueAtTime(current, when);
    gain.linearRampToValueAtTime(0, ends);
  }
  activeBacking = undefined;
  backingChange = undefined;
  backingWarp = { ends };
}

export function recoverBackingAfterFailedWarp() {
  if (backingWarp) backingWarp.recover = true;
}

function applyBacking(next: Backing, when: number, start: number, newWorld: boolean, immediate?: boolean) {
  if (backingWarp) {
    if (!newWorld && !backingWarp.recover) return;
    const at = Math.max(when, backingWarp.ends);
    const gain = backingParam(next);
    gain?.setValueAtTime(0, at);
    gain?.linearRampToValueAtTime(backingVolume(next), at + warpFade);
    activeBacking = next;
    backingWarp = undefined;
    return;
  }
  if (!activeBacking) {
    activeBacking = next;
    backingParam(next)?.setValueAtTime(backingVolume(next), when);
    return;
  }
  if (backingChange && when >= backingChange.at - backingFade) {
    if (when < backingChange.at) return;
    activeBacking = backingChange.to;
    backingChange = undefined;
  }
  if (backingChange?.to === next) return;
  cancelBackingChange();
  if (activeBacking === next) return;

  // Keep the departing scene's backing for a full phrase before returning to normal.
  const hold = next === "normal" && activeBacking !== "silent" ? backingPhrase : 0;
  const phrase = Math.ceil((when + hold + backingFade - start) / backingPhrase);
  const at = immediate && (next === "silent" || activeBacking === "silent")
    ? when + backingFade : start + phrase * backingPhrase;
  const leaving = backingParam(activeBacking);
  const entering = backingParam(next);
  leaving?.setValueAtTime(backingVolume(activeBacking), at - backingFade);
  entering?.setValueAtTime(0, at - backingFade);
  leaving?.linearRampToValueAtTime(0, at);
  entering?.linearRampToValueAtTime(backingVolume(next), at);
  backingChange = { to: next, at };
}

export function applyMusicMix(mix: MusicMix, newWorld = false) {
  if (!output || origin === undefined || !isMusicEnabled()) return;
  const when = output.context.currentTime;
  setMusicRoom(!!mix.indoors, when);
  applyBacking(mix.backing ?? "normal", when, origin, newWorld, mix.immediateBacking);
  const activeVariants = [bossLayers, heartbeatLayers, buildingLayers].filter(
    (layers) => layers.some((name) => mix[name])
  );
  const occupied = weightedLayerGroups.map(() => 0);
  for (const [name, track] of playing) {
    if (track.releaseEnd !== undefined && when >= track.releaseEnd) {
      track.releaseEnd = undefined;
      track.volume = 0;
    }
    const group = layerGroup.get(name);
    if (group !== undefined && track.volume) occupied[group]++;
  }

  for (const [name, track] of playing) {
    if (isSceneBacking(name)) continue;
    const volume = mix[name] ?? 0;
    const gain = track.gain.gain;
    const group = layerGroup.get(name);
    const immediate =
      mix.backing === "silent" ||
      (newWorld && !keepEndingAcrossWorlds.has(name)) ||
      activeVariants.some((layers) => layers.some((layer) => layer === name));
    if (track.releaseEnd !== undefined) {
      if (!volume && !immediate) continue;
      cancelRelease(track, when);
    } else if (volume === track.volume) continue;

    if (!volume) {
      if (!immediate) {
        // Leave at least a bar before the next two-bar ending. Cut cleanly
        // at the end of that phrase with a short gain ramp to avoid clicks.
        const phrase = Math.ceil(
          (when - origin + barSeconds) / phraseSeconds - 1e-9
        );
        track.releaseEnd = origin + (phrase + 1) * phraseSeconds;
        gain.setValueAtTime(
          track.scale * track.volume,
          track.releaseEnd - phraseFadeSeconds
        );
        gain.linearRampToValueAtTime(0, track.releaseEnd);
        continue;
      }
      if (group !== undefined) {
        track.releaseEnd = when + 0.15;
        gain.setValueAtTime(gain.value, when);
        gain.linearRampToValueAtTime(0, track.releaseEnd);
        continue;
      }
    } else if (group !== undefined && !track.volume) {
      // An ending still occupies its slot until its ramp reaches silence.
      if (occupied[group] >= weightedLayerLimit) continue;
      occupied[group]++;
    }
    track.volume = volume;
    gain.setTargetAtTime(track.scale * volume, when, when < origin ? 0.04 : 0.075);
  }
}
