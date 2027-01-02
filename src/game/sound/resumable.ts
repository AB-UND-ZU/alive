import { clearSoundSources, SoundSource, trackSound } from "./spatial";

export type AudioChannels = 1 | 2;

const inactive = new Set<"activity" | "overlay">();
let muted = false;
let restoreClock = false;
let audioContext: AudioContext | undefined;
let masterGain: GainNode | undefined;
let activityGain: GainNode | undefined;

// Music has its own clock. Only future SFX notes have a cancellation owner.
const pending = new Set<() => void>();
function cancelNotes() {
  for (const cancel of pending) cancel();
}

export const setAudioContext = (context?: AudioContext) => {
  cancelNotes();
  clearSoundSources();
  masterGain?.disconnect();
  activityGain?.disconnect();
  audioContext = context;
  restoreClock = false;
  masterGain = context?.createGain();
  activityGain = context?.createGain();
  if (context && masterGain && activityGain) {
    masterGain.gain.value = muted ? 0 : 1;
    activityGain.gain.value = inactive.size ? 0 : 1;
    masterGain.connect(activityGain);
    activityGain.connect(context.destination);
  }
};

const AudioContext =
  typeof window !== "undefined"
    ? window.AudioContext || window.webkitAudioContext
    : undefined;
if (AudioContext) setAudioContext(new AudioContext());

if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) restoreClock = true;
  });
  window.addEventListener("pagehide", () => {
    restoreClock = true;
  });
}

export const getMusicOutput = () => activityGain;

export const setAudioActive = (
  enabled: boolean,
  reason: "activity" | "overlay" = "activity"
) => {
  if (enabled) inactive.delete(reason);
  else inactive.add(reason);
  if (!enabled) cancelNotes();
  if (activityGain) activityGain.gain.value = inactive.size ? 0 : 1;
};

export const muteAudio = () => {
  muted = true;
  cancelNotes();
  if (masterGain) masterGain.gain.value = 0;
};

export const unmuteAudio = () => {
  muted = false;
  if (masterGain) masterGain.gain.value = 1;
};

export const suspendAudio = () => {
  cancelNotes();
  return audioContext?.suspend().catch(() => {});
};

export const resumeAudioContext = (context: AudioContext, resetClock = false) => {
  if (context.state === "closed") return;
  if (context.state === "running") {
    if (!resetClock) return;
    // WebKit can report running after app switching while its audio clock is stalled.
    void context.suspend().catch(() => {});
  }
  // An interrupted WebKit context may never settle suspend(). Resume inside the gesture.
  return context.resume();
};

export const ensureAudio = () => {
  const context = audioContext;
  if (!context) return;
  const resetClock = restoreClock;
  restoreClock = false;
  return resumeAudioContext(context, resetClock)?.catch(() => {});
};

export const isPlaying = () =>
  !!audioContext &&
  audioContext.state === "running" &&
  (masterGain?.gain.value || 0) > 0 &&
  (activityGain?.gain.value || 0) > 0;

export type SoundBuffer = {
  play: (
    time: number,
    volume?: number,
    origin?: SoundSource,
    playbackRate?: number,
    offset?: number,
    signal?: AbortSignal
  ) => void;
};

// audio clock time after a delay in milliseconds
export const getAudioTime = (delay = 0) =>
  (audioContext?.currentTime ?? 0) + delay / 1000;

export const createSoundBuffer = (
  samples: ArrayLike<number>,
  sampleRate: number,
  channels: AudioChannels = 1
): SoundBuffer => {
  if (!audioContext || !masterGain) return { play: () => {} };
  const context = audioContext;
  const master = masterGain;
  const buffer = context.createBuffer(
    channels,
    Math.max(Math.floor(samples.length / channels), 1),
    sampleRate
  );
  if (channels === 1)
    buffer.copyToChannel(
      samples instanceof Float32Array ? samples : Float32Array.from(samples),
      0
    );
  else {
    const data = new Float32Array(Math.floor(samples.length / channels));
    for (let channel = 0; channel < channels; channel++) {
      for (let frame = 0; frame < data.length; frame++)
        data[frame] = samples[frame * channels + channel];
      buffer.copyToChannel(data, channel);
    }
  }

  return {
    play: (time, volume = 1, origin, playbackRate = 1, offset = 0, signal) => {
      if (context !== audioContext || signal?.aborted) return;
      if (offset > 0 && offset >= buffer.duration) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      const gainNode = context.createGain();
      if (origin) {
        const panner = context.createStereoPanner();
        source.onended = trackSound(origin, gainNode, panner, master, volume);
        gainNode.connect(panner);
      } else {
        gainNode.gain.value = volume;
        gainNode.connect(master);
      }
      source.connect(gainNode);
      const start = Math.max(time, context.currentTime);
      if (offset > 0) {
        const volume = gainNode.gain.value;
        gainNode.gain.setValueAtTime(0, start);
        gainNode.gain.linearRampToValueAtTime(volume, start + 0.01);
      }
      source.start(start, offset);
      if (start > context.currentTime) {
        const ended = source.onended;
        const cancel = () => {
          pending.delete(cancel);
          signal?.removeEventListener("abort", cancel);
          if (start > context.currentTime) source.stop();
        };
        pending.add(cancel);
        signal?.addEventListener("abort", cancel);
        source.onended = event => {
          pending.delete(cancel);
          signal?.removeEventListener("abort", cancel);
          ended?.call(source, event);
        };
      }
    },
  };
};
