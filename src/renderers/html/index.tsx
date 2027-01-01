import { isRemote } from "../../engine/mode";
import { getLocalPlayer } from "../../engine/players";
import { CSSProperties, useEffect, useReducer, useMemo, useRef } from "react";
import { RendererProps } from "../interface/types";
import { Cell } from "../../components/Row";
import { getSceneFrame, SceneSprite } from "../interface/frame";
import "./style.css";
import { createGameClock } from "../../game/music/clock";
import {
  updateCameraMotion,
  releaseCameraMotion,
  getCameraMotion,
  sampleMotion,
} from "../../engine/motion";
import { getActiveViewable, useWorld, useWorldListener } from "../interface/hooks";
import { PLAYER } from "../../engine/components/player";
import { POSITION } from "../../engine/components/position";
import { displayTurn } from "../../engine/presentation";
import { VIEWABLE } from "../../engine/components/viewable";
import { random } from "../../game/math/std";
import { getSequence } from "../../engine/systems/sequence";
import { colors } from "../../game/assets/colors";
import { fogOfWar } from "../../game/assets/sprites";

const swimmingLayers = [{ char: "▄", color: colors.navy }];

export { capabilities } from "./capabilities";

export default function HtmlRenderer({
  world,
  columns,
  rows,
  cellWidth,
  cellHeight,
  paused: pause,
  onReady,
}: RendererProps) {
  const paused = pause && !isRemote(world);
  const { suspended } = useWorld();
  useEffect(() => {
    if (!suspended) onReady?.();
  }, [onReady, suspended]);
  const [, render] = useReducer((value) => value + 1, 0);
  const clock = useMemo(() => createGameClock(world), [world]);
  useEffect(() => {
    if (!paused && !suspended) return clock?.start();
  }, [clock, paused, suspended]);
  const demand = !!world.metadata.network && (paused || suspended);
  useWorldListener(world, demand && !suspended ? render : undefined);
  const pausedRef = useRef(paused);
  pausedRef.current = paused || suspended;
  useEffect(() => {
    if (paused || suspended) clock.reset();
  }, [clock, paused, suspended]);
  useEffect(() => {
    updateCameraMotion(world, true);
    return () => {
      releaseCameraMotion(world);
    };
  }, [world]);
  useEffect(() => {
    if (demand) return;
    let frame: number;
    let previous = performance.now();
    const update = (time: number) => {
      clock.advance(time - previous, pausedRef.current);
      previous = time;
      render();
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [clock, demand]);
  const sceneState = useMemo(() => ({ world, castableQuadrants: {} }), [world]);
  const loot = useMemo(
    () => ({
      world,
      sprites: new Map<string, { entry: SceneSprite; removedAt?: number }>(),
    }),
    [world]
  );
  const shake = useMemo(
    () => ({
      world,
      received: undefined as number | undefined,
      started: -Infinity,
      delay: 50,
      x: 0,
      y: 0,
    }),
    [world]
  );
  const viewpoint = getActiveViewable(
    world.getEntities([VIEWABLE, POSITION]),
    world
  );
  const quake = viewpoint?.[VIEWABLE].quake;
  if (
    !paused &&
    !suspended &&
    quake !== undefined &&
    quake > displayTurn(world) &&
    world.metadata.renderTime - shake.started >= shake.delay + 100
  ) {
    shake.started = world.metadata.renderTime;
    shake.delay = 0;
    shake.x = random(-3, 3) * 0.1;
    shake.y = -random(-3, 3) * 0.1;
  }
  const hero = getLocalPlayer(world, []);
  if (hero) {
    const received =
      (hero[PLAYER].receivedStats.melee || 0) +
      (hero[PLAYER].receivedStats.magic || 0) +
      (hero[PLAYER].receivedStats.true || 0);
    if (shake.received !== undefined && received > shake.received) {
      const distance = (Math.sqrt(received - shake.received) + 1) * 0.1;
      const angle = (random(0, 359) / 360) * Math.PI * 2;
      shake.started = world.metadata.renderTime;
      shake.delay = 50;
      shake.x = Math.sin(angle) * distance;
      shake.y = -Math.cos(angle) * distance;
    }
    shake.received = received;
  }
  const cameraMotion = getCameraMotion(world);
  const camera = cameraMotion
    ? sampleMotion(cameraMotion, world.metadata.renderTime)
    : { x: 0, y: 0 };
  const phase = (world.metadata.renderTime - shake.started - shake.delay) / 50;
  const factor = phase < 0 || phase >= 2 ? 0 : phase < 1 ? phase : 2 - phase;
  const pixel = (value: number) => {
    const ratio = window.devicePixelRatio || 1;
    return Math.round(value * ratio) / ratio;
  };
  if (suspended) return null;
  const scene = getSceneFrame(world, columns, rows, sceneState, {
    includeHidden: true,
  }).filter((entry) => entry.sprite.id !== fogOfWar.id);
  const now = performance.now();
  const present = new Set<string>();
  const appearing = new Set<string>();
  for (const entry of scene) {
    const drop = entry.particle && getSequence(world, entry.entity, "collect");
    let dropping = false;
    if (
      entry.particle &&
      drop?.args.drop &&
      world.getEntityId(entry.particle) === drop.particles.loot
    ) {
      entry.key = entry.key.replace(/particle\d+$/, `loot${drop.args.itemId}`);
      entry.loot = true;
      dropping = true;
    }
    if (!entry.loot) continue;
    present.add(entry.key);
    if (!dropping && !loot.sprites.has(entry.key)) appearing.add(entry.key);
    loot.sprites.set(entry.key, {
      entry: { ...entry, x: entry.x + camera.x, y: entry.y + camera.y },
    });
  }
  let retained = false;
  for (const [key, cached] of loot.sprites) {
    if (present.has(key)) continue;
    cached.removedAt ??= now;
    if (now - cached.removedAt >= 200) {
      loot.sprites.delete(key);
      continue;
    }
    retained = true;
    scene.push({
      ...cached.entry,
      x: cached.entry.x - camera.x,
      y: cached.entry.y - camera.y,
      hidden: true,
    });
  }
  if (retained) scene.sort((left, right) => left.z - right.z);
  return (
    <div
      className="HtmlRenderer"
      aria-label="Game world"
      style={
        {
          "--cell-width": `${cellWidth}px`,
          "--cell-height": `${cellHeight}px`,
        } as CSSProperties
      }
    >
      <div
        className="HtmlRendererScene"
        style={{
          left: pixel(shake.x * factor * cellHeight - camera.x * cellWidth),
          top: pixel((shake.y * factor - camera.y) * cellHeight),
        }}
      >
        {scene.map((entry) => {
          const layers = entry.swimming ? swimmingLayers : entry.layers;
          const x = (entry.x + camera.x - columns / 2) * cellWidth;
          const y = (entry.y + camera.y - rows / 2) * cellHeight;
          return (
            <Cell
              layers={layers}
              name={entry.sprite.name}
              dots={entry.dots}
              key={entry.key}
              className="HtmlRendererSprite"
              style={{
                opacity: entry.hidden || appearing.has(entry.key) ? 0 : 1,
                filter: entry.fog ? "brightness(0.25)" : undefined,
                left: `calc(50% + ${x}px)`,
                top: `calc(50% + ${y}px)`,
                right: `calc(50% - ${x + cellWidth}px)`,
                bottom: `calc(50% - ${y + cellHeight}px)`,
              }}
            >
              {entry.hp && (
                <span
                  className="HtmlRendererHealth"
                  style={{
                    left: `${(0.5 + entry.hp.x - entry.hp.scale / 2) * 100}%`,
                    top: `${(13 / 16 + entry.hp.y) * 100}%`,
                    width: `${((entry.hp.scale * 8) / 9) * 100}%`,
                    color: entry.hp.color,
                  }}
                >
                  <span
                    style={{
                      width: `${
                        Math.min(1, entry.hp.value / entry.hp.maximum) * 100
                      }%`,
                    }}
                  />
                </span>
              )}
            </Cell>
          );
        })}
      </div>
    </div>
  );
}
