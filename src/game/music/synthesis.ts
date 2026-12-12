import score from "./alive.json";
import { bossLayers, heartbeatLayers, isSceneBacking } from "./groups";

const { boss, buildings, heartbeat, houses, igloos, ...parts } = score;
export const beatMs = 350;
const loopBeats = 64;
const loopRows = loopBeats * 4;
export const loopSeconds = (loopBeats * beatMs) / 1000;
const sampleRate = 44100;

type Voice = (typeof score.kick)[number];

const buildingPiano = (melody: Voice["notes"]): Voice[] =>
  buildings.map((voice, index) => {
    // Reuse the dry piano, eight alternating stereo echoes, and bright tines.
    const delay = index < 9 ? index * 4 : index === 11 ? 4 : 0;
    const notes = index === 9 ? melody.filter((_, i) => i % 2) : melody;
    return {
      ...voice,
      notes: notes
        .map(([row, pitch, velocity]) => [
          (row + delay) % loopRows,
          pitch,
          index >= 10 ? velocity ** 2 : velocity,
        ])
        .sort(([a], [b]) => a - b),
    };
  });
const heartbeatEvery = (bars: number) =>
  heartbeat.map((voice) => ({
    ...voice,
    notes: voice.notes.filter(([row]) => Math.floor(row / 16) % bars === 0),
  }));
const [lowHealth, veryLowHealth, criticalHealth] = heartbeatLayers;
const layers = {
  ...parts,
  buildings,
  houses: buildingPiano(houses),
  igloos: buildingPiano(igloos),
  [lowHealth]: heartbeatEvery(4),
  [veryLowHealth]: heartbeatEvery(2),
  [criticalHealth]: heartbeat,
};
type BossLayer = (typeof bossLayers)[number];
export type MusicLayer = keyof typeof layers | BossLayer;
export const musicLayers = [
  ...(Object.keys(layers) as (keyof typeof layers)[]),
  ...bossLayers,
];

/*! Oscillator adapted from ZzFX. MIT License.
 * Copyright (c) 2019 Frank Force.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
function note(tone: number[], key: number) {
  const [
    volume,
    hz,
    attack,
    sustain,
    release,
    shape,
    curve,
    slide,
    noise,
    crush,
    level,
    decay,
  ] = tone;
  const tau = 2 * Math.PI;
  let frequency = (hz * 2 ** ((key - 12) / 12) * tau) / sampleRate;
  let phase = 0;
  const rise = 99 + attack * sampleRate;
  const fall = rise + decay * sampleRate;
  const tail = fall + sustain * sampleRate;
  const samples = new Float32Array(tail + release * sampleRate);
  const hold = Math.max(1, Math.floor(100 * crush));
  const slope = (slide * 500 * tau) / sampleRate ** 2;
  let value = 0;
  for (let i = 0; i < samples.length; i++) {
    if ((i + 1) % hold === 0) {
      const wave =
        shape === 0
          ? Math.sin(phase)
          : shape === 1
          ? 1 - 4 * Math.abs(Math.round(phase / tau) - phase / tau)
          : shape === 2
          ? 1 - (((((2 * phase) / tau) % 2) + 2) % 2)
          : Math.sin((phase % tau) ** 3);
      const envelope =
        i < rise
          ? i / rise
          : i < fall
          ? 1 - ((i - rise) / (fall - rise)) * (1 - level)
          : i < tail
          ? level
          : ((samples.length - i) / (release * sampleRate)) * level;
      value =
        Math.sign(wave) * Math.abs(wave) ** curve * volume * 0.525 * envelope;
    }
    samples[i] = value;
    frequency += slope;
    phase += noise
      ? frequency * (1 - noise * (1 - ((1e9 * (Math.sin(i) + 1)) % 2)))
      : frequency;
  }
  return samples;
}

export function renderLayer(name: MusicLayer) {
  const voices: Voice[] =
    name in layers
      ? layers[name as keyof typeof layers]
      : boss.map((voice) => ({
          ...voice,
          notes: voice.notes.map(([row, pitch, velocity]) => [
            row,
            pitch + 12 * (bossLayers.indexOf(name as BossLayer) - 1),
            velocity,
          ]),
        }));
  // Store an exact repeat only once. The full score still has 256 rows.
  const rows =
    [32, 64, 128].find((period) =>
      voices.every(({ notes }) =>
        notes.every(([row, pitch, velocity], index) => {
          const next =
            notes[(index + notes.length / (loopRows / period)) % notes.length];
          return (
            next?.[0] === (row + period) % loopRows &&
            next[1] === pitch &&
            next[2] === velocity
          );
        })
      )
    ) ?? loopRows;
  const pan = voices.every((v) => v.pan === voices[0].pan)
    ? voices[0].pan
    : undefined;
  // Long backing mixes use the smaller rate to limit their audio buffers.
  const stride = !isSceneBacking(name) && voices.some((v) => v.tone[8] || v.tone[9]) ? 1 : 2;
  const rate = sampleRate / stride;
  const channels = Array.from(
    { length: pan === undefined ? 2 : 1 },
    () => new Float32Array(Math.round((rate * rows * beatMs) / 4000))
  );
  for (const voice of voices) {
    const cache = new Map<number, Float32Array>();
    const notes = voice.notes.filter(([row]) => row < rows);
    notes.forEach(([row, key, velocity], index) => {
      let wave = cache.get(key);
      if (!wave) {
        wave = note(voice.tone, key);
        cache.set(key, wave);
      }
      const start = Math.round(((row * beatMs) / 4000) * rate);
      const nextRow = notes[index + 1]?.[0] ?? notes[0][0] + rows;
      const length = Math.min(
        Math.floor(wave.length / stride),
        Math.round(((nextRow * beatMs) / 4000) * rate) - start
      );
      for (let i = 0; i < length; i++) {
        const pos = (start + i) % channels[0].length;
        const offset = i * stride;
        const amp = Math.max(
          0,
          velocity - Math.max(0, (offset - wave.length + 99) / 99)
        );
        const value =
          (stride === 2
            ? (wave[offset] + wave[offset + 1]) * 0.5
            : wave[offset]) * amp;
        const fade = Math.min(1, (length - i) / (rate * 0.01));
        channels[0][pos] +=
          value * fade * (pan === undefined ? 1 - voice.pan : 1);
        if (pan === undefined)
          channels[1][pos] += value * fade * (1 + voice.pan);
      }
    });
  }
  return { name, rate, channels, pan };
}
export type MusicSamples = ReturnType<typeof renderLayer>;
