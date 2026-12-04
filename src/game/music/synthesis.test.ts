import score from "./alive.json";
import { bossLayers, heartbeatLayers, mobGroups } from "./groups";
import { beatMs, loopSeconds, musicLayers, renderLayer } from "./synthesis";

it.each(bossLayers)(
  "fits 128 eighths and rests on every fifth eighth for %s",
  (layer) => {
    expect(loopSeconds * 1000).toBe(64 * beatMs);
    const rows = Array.from({ length: 128 }, (_, i) => i)
      .filter((i) => i % 5 !== 4)
      .map((i) => 2 * i);
    for (const voice of score.boss)
      expect(voice.notes.map(([row, key]) => [row, key])).toEqual(
        rows.map((row) => [row, 27])
      );
    const { rate, channels } = renderLayer(layer);
    expect(channels[0].length / rate).toBe(loopSeconds);
    // The dry piano decays fully before the end of the first rest.
    expect(
      channels.every((channel) =>
        channel
          .slice(Math.round(0.867 * rate), Math.round(0.875 * rate))
          .every((x) => x === 0)
      )
    ).toBe(true);
    expect(channels[0].some((x) => x > 0.01)).toBe(true);
  }
);

it("renders the closing half of the backing and the menu melody in full", () => {
  const { rate, channels } = renderLayer("bass");
  const half = Math.round((rate * loopSeconds) / 2);
  expect(channels[0].length).toBe(half * 2);
  expect(channels[0].slice(half)).not.toEqual(channels[0].slice(0, half));
  expect(
    score.buildings.some((voice) => voice.notes.some(([row]) => row >= 128))
  ).toBe(true);
  expect(
    score.innerVoice[0].notes.some(([row, key]) => row >= 128 && key === 16)
  ).toBe(true);
});

it("plays every note of the opening menu phrase on the middle-register piano", () => {
  const phrase = score.buildings[0].notes.slice(0, 8);
  expect(phrase.map(([row, pitch]) => [row, pitch])).toEqual([
    [0, 27],
    [6, 28],
    [10, 31],
    [16, 32],
    [20, 34],
    [24, 35],
    [28, 37],
    [30, 39],
  ]);
});

it.each(["houses", "igloos"] as const)(
  "renders %s on the same clock with stereo piano echoes",
  (layer) => {
    const { rate, channels } = renderLayer(layer);
    expect(channels).toHaveLength(2);
    expect(channels[0].length / rate).toBe(loopSeconds);
    expect(channels[0]).not.toEqual(channels[1]);
    expect(channels[0]).not.toEqual(renderLayer("buildings").channels[0]);
  }
);

it("uses fixed drum hits for the percussion groups", () => {
  const rhythms = new Set<string>();
  const { fairy, pet, chests, ...drums } = mobGroups;
  for (const name of Object.keys(drums) as (keyof typeof drums)[]) {
    const voices = score[name];
    expect(
      voices.every(({ notes }) => notes.every(([, pitch]) => pitch === 12))
    ).toBe(true);
    const rows = voices.flatMap(({ notes }) =>
      notes.map(([row]) => row).filter((row) => row < 32)
    );
    rhythms.add([...new Set(rows)].sort((a, b) => a - b).join(","));
  }
  expect(rhythms.size).toBe(Object.keys(drums).length);
});

it("gives the path steady eighths and leaves the kick room for the ground drum", () => {
  expect(score.path[0].notes.map(([row]) => row)).toEqual(
    Array.from({ length: 128 }, (_, i) => i * 2)
  );
  const kickRows = new Set(score.kick[0].notes.map(([row]) => row));
  expect(score.frameDrum[0].notes.every(([row]) => !kickRows.has(row))).toBe(true);
});

it("places the water accent on beat three between softer offbeats", () => {
  const { notes } = score.water[0];
  for (let phrase = 0; phrase < 8; phrase++) {
    const [first, accent, last] = notes.slice(phrase * 3, phrase * 3 + 3);
    expect([first, accent, last].map(([row]) => row - phrase * 32)).toEqual([
      2, 8, 18,
    ]);
    expect(accent[2]).toBeGreaterThan(Math.max(first[2], last[2]));
  }
});

it("lets ice answer each water phrase an octave above its final note", () => {
  const resolutions = score.water[0].notes.filter(([row]) => row % 32 === 18);
  expect(score.ice.map((voice) => voice.notes.map(([row, pitch]) => [row, pitch]))).toEqual(
    [12, 16, 22].map((offset) =>
      resolutions.map(([row, pitch]) => [row - 18 + offset, pitch + 12])
    )
  );
});

it("places snare hits and the rest on the eighth-note grid", () => {
  for (const { notes } of score.snare) {
    const ghosts = notes.filter(([, , velocity]) => velocity < 0.2);
    const accents = notes.filter(([, , velocity]) => velocity >= 0.2);
    expect(ghosts.map(([row]) => row)).toEqual(
      Array.from({ length: 8 }, (_, i) => [i * 32 + 22, i * 32 + 26]).flat()
    );
    expect(accents.map(([row]) => row)).toEqual(
      Array.from({ length: 32 }, (_, i) => i * 8 + 4)
    );
  }
});

it("gives the villagers a repeated answer and chests alternating notes", () => {
  expect(score.villagers[0].notes.map(([row]) => row)).toEqual(
    Array.from({ length: 8 }, (_, i) => [6, 8, 10].map((row) => i * 32 + row)).flat()
  );
  expect(score.chests[0].notes.map(([, pitch]) => pitch)).toEqual(
    Array.from({ length: 32 }, (_, i) => (i % 2 ? 31 : 24))
  );
});

it("gives items repeated notes, simultaneous chords and melodic lines", () => {
  const phrase = (notes: number[][]) => notes.filter(([row]) => row < 32);
  expect(
    new Set(phrase(score.plantItems[0].notes).map(([, pitch]) => pitch)).size
  ).toBe(1);
  const chord = score.gems.flatMap(({ notes }) => phrase(notes));
  expect(new Set(chord.map(([row]) => row)).size).toBe(1);
  expect(new Set(chord.map(([, pitch]) => pitch)).size).toBe(3);
  expect(phrase(score.fishing[0].notes)).toHaveLength(4);
  expect(phrase(score.fruit[0].notes).map(([, pitch]) => pitch)).toEqual([
    27, 31, 34,
  ]);
});

it("keeps the fairy rhythm and puts the pet cadence at the end of each half", () => {
  expect(score.fairy[0].notes.map(([row]) => row)).toEqual(
    score.boss[0].notes.map(([row]) => row)
  );
  expect(score.pet[0].notes.map(([row]) => row)).toEqual([
    120, 124, 126, 248, 252, 254,
  ]);
  expect(score.pet[0].notes.map(([, pitch]) => pitch)).toEqual([
    35, 39, 44, 34, 39, 43,
  ]);
});

it.each(heartbeatLayers.map((layer, index) => [layer, [4, 2, 1][index]] as const))(
  "places %s on the offbeat after 3 and on beat 4 every %i bars",
  (layer, barInterval) => {
    const { rate, channels: [wave] } = renderLayer(layer);
    const rowFrames = (rate * beatMs) / 4000;
    const soundsAt = (row: number) =>
      Array.from(
        { length: Math.floor(rowFrames / 2) },
        (_, offset) =>
          Math.abs(wave[(Math.round(row * rowFrames) + offset) % wave.length])
      ).some((sample) => sample > 0.035);

    for (let bar = 0; bar < 16; bar++) {
      expect(soundsAt(16 * bar)).toBe(false);
      for (const beat of [10, 12])
        expect(soundsAt(16 * bar + beat)).toBe(bar % barInterval === 0);
    }
    const peak = wave.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
    expect(peak).toBeGreaterThan(0.14);
    expect(peak).toBeLessThan(0.2);
    const firstPulse = Math.round(10 * rowFrames);
    expect(
      wave
        .subarray(firstPulse + Math.round(0.115 * rate), Math.round(12 * rowFrames))
        .every((sample) => sample === 0)
    ).toBe(true);
  }
);

it("makes every layer a whole-sample repeat of the shared score", () => {
  for (const name of musicLayers) {
    const { rate, channels } = renderLayer(name);
    const scoreFrames = (64 * beatMs * rate) / 1000;
    expect(Number.isInteger(scoreFrames)).toBe(true);
    expect(scoreFrames % channels[0].length).toBe(0);
    expect(
      channels.every((channel) => channel.length === channels[0].length)
    ).toBe(true);
  }
});
