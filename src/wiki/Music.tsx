import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { bossLayers, itemGroups, mobGroups, sceneBackings } from "../game/music/groups";
import { resumeAudioContext } from "../game/sound/resumable";
import { Button, Frame, Text } from "./visuals";

const groups = {
  Backing: ["Kick", "Bass", "Right pad", "Inner voice", "Quiet pad"],
  "Scene backing": Object.values(sceneBackings),
  Terrain: [
    "Sand",
    "Stone",
    "Rubble",
    "Water",
    "Ice",
    "Trees",
    "Plants",
    "Path",
    "Houses",
    "Buildings",
    "Igloos",
    "Snare",
    "Frame drum",
    "Rim",
    "Seed shaker",
  ],
  Mobs: ["Hats", ...Object.values(mobGroups)],
  "Boss health": bossLayers.map((layer) => "Boss " + layer.slice(4)),
  Heartbeat: ["Heartbeat", "Heartbeat frequent", "Heartbeat critical"],
  Items: Object.values(itemGroups),
};

const labels: Partial<Record<string, string>> = {
  Snare: "Wall snare",
  Hats: "Hostile hats",
  Buildings: "Forts",
  "Frame drum": "Ground drum",
  Rim: "Land rim",
  "Seed shaker": "Plant shaker",
  "Boss D3": "Above 75%",
  "Boss D4": "50-75%",
  "Boss D5": "25-50%",
  "Boss D6": "25% or less",
  Heartbeat: "Low HP",
  "Heartbeat frequent": "Very low HP",
  "Heartbeat critical": "Critical HP",
};

const slug = (name: string) =>
  name.toLowerCase().replace(/ & /g, "-and-").replace(/ /g, "-");
function loopUrl(element: string): string {
  const loops = require.context("./musicLoops", false, /\.flac$/);
  return loops("./" + slug(element) + ".flac");
}

const loopBuffers = new Map<string, Promise<AudioBuffer>>();

function loadLoop(context: AudioContext, url: string) {
  let pending = loopBuffers.get(url);
  if (!pending) {
    pending = fetch(url, { cache: "force-cache" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Music loop unavailable");
        return context.decodeAudioData(await response.arrayBuffer());
      })
      .catch((error) => {
        if (loopBuffers.get(url) === pending) loopBuffers.delete(url);
        throw error;
      });
    loopBuffers.set(url, pending);
  }
  return pending;
}

function Loop({
  context,
  url,
  onError,
}: {
  context: AudioContext;
  url: string;
  onError: (context: AudioContext) => void;
}) {
  useLayoutEffect(() => {
    let cancelled = false;
    let source: AudioBufferSourceNode | undefined;
    let gain: GainNode | undefined;

    const start = async () => {
      const buffer = await loadLoop(context, url);
      if (cancelled) return;

      source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      gain = context.createGain();
      source.connect(gain);
      gain.connect(context.destination);
      // Every loop shares the audio clock, including layers loaded mid-phrase.
      const when = context.currentTime + 0.015;
      gain.gain.setValueAtTime(0, when);
      gain.gain.linearRampToValueAtTime(1, when + 0.015);
      source.start(when, when % buffer.duration);
    };
    void start().catch(() => {
      if (!cancelled) onError(context);
    });

    return () => {
      cancelled = true;
      if (source && gain && context.state !== "closed") {
        const now = context.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0, now, 0.004);
        source.stop(now + 0.025);
      }
    };
  }, [context, url, onError]);
  return null;
}

export function Music() {
  const [enabled, setEnabled] = useState(
    () => new Set([...groups.Backing, "Sand"])
  );
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const audio = useRef<AudioContext>();

  const stop = useCallback(() => {
    const context = audio.current;
    audio.current = undefined;
    if (context) void context.close();
    setPlaying(false);
  }, []);

  const failed = useCallback(
    (context: AudioContext) => {
      if (audio.current !== context) return;
      stop();
      setError("Playback failed. Press Play to retry.");
    },
    [stop]
  );

  useLayoutEffect(() => {
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", stop);
      stop();
      loopBuffers.clear();
    };
  }, [stop]);

  function play() {
    setError("");
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) {
      setError("Audio is unavailable in this browser.");
      return;
    }
    try {
      const context = new Context();
      audio.current = context;
      setPlaying(true);
      void resumeAudioContext(context)?.catch(() => failed(context));
    } catch {
      stop();
      setError("Audio could not start. Press Play to retry.");
    }
  }

  function toggle(name: string) {
    const context = audio.current;
    if (context) void resumeAudioContext(context)?.catch(() => failed(context));
    setEnabled((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return (
    <div data-widget="music">
      <div className="ButtonRow">
        <Button
          palette={playing ? "red" : "lime"}
          onClick={playing ? stop : play}
        >
          {playing ? "Stop" : "Play"}
        </Button>
        <Button disabled={!enabled.size} onClick={() => setEnabled(new Set())}>
          Mute all
        </Button>
      </div>
      {error && (
        <p role="alert">
          <Text>{error}</Text>
        </p>
      )}
      {Object.entries(groups).map(([group, elements]) => (
        <Frame key={group} title={group}>
          <div className="ButtonRow" role="group" aria-label={group}>
            {elements.map((name) => {
              const label = labels[name] ?? name;
              const active = enabled.has(name);
              return (
                <Button
                  key={name}
                  ariaLabel={label}
                  active={active}
                  onClick={() => toggle(name)}
                >
                  {(active ? "+ " : "- ") + label}
                </Button>
              );
            })}
          </div>
        </Frame>
      ))}
      {playing &&
        audio.current &&
        Array.from(enabled, (name) => (
          <Loop
            key={name}
            context={audio.current!}
            url={loopUrl(name)}
            onError={failed}
          />
        ))}
    </div>
  );
}
