import { cellNames } from "../../bindings/creation";
import type { Sprite } from "../components/sprite";
import type { World } from "../ecs";
import { activeMap, mapCellBase, mapView } from "../mapPresentation";
import { appendPart, Incoming } from "../protocol/parts";
import { isWireInteger as uint, isWireRecord as record, wireFields } from "../protocol";

const transferMs = 3000;

const readMap = (json: string, size: number) => {
  const map: unknown = JSON.parse(json);
  if (!record(map) || !wireFields(map, "popup", "terrain", "points") ||
      !uint(map.popup) || !Array.isArray(map.terrain) || map.terrain.length !== size ||
      !map.terrain.every(line => typeof line === "string" && line.length <= size &&
        [...line].every(c => c === " " || cellNames[c.charCodeAt(0) - mapCellBase])) ||
      !record(map.points)) return;
  const points: Record<number, Sprite> = {};
  for (const [key, sprite] of Object.entries(map.points)) {
    if (!uint(Number(key), size * size - 1) || !record(sprite) || typeof sprite.id !== "string" ||
        !Array.isArray(sprite.layers) || !sprite.layers.every((layer: unknown) =>
          record(layer) && typeof layer.char === "string" && typeof layer.color === "string")) return;
    points[Number(key)] = sprite as Sprite;
  }
  return { popup: map.popup, terrain: map.terrain as string[], points };
};

export const createMapReceiver = (world: World) => {
  let staged: { rev: number; atRev: number; body: Incoming; deadline: number } | undefined;
  let retryAt = Infinity;
  let seen = -1;
  let since = 0;
  let active: ReturnType<typeof activeMap>;
  const expire = () => { if (staged && Date.now() >= staged.deadline) staged = undefined; };
  const install = (revision: number | null) => {
    expire();
    if (!staged || revision === null || staged.atRev > revision || staged.body.chunks.length < staged.body.parts) return;
    const next = staged;
    staged = undefined;
    if (!active || next.atRev < since) return;
    try {
      const map = readMap(next.body.chunks.join(""), world.metadata.gameEntity.LEVEL.size);
      if (map && map.popup === active.id) {
        mapView.set(world, { ...map, revision: next.rev });
        retryAt = Infinity;
      }
    } catch { /* A corrupt presentation payload cannot change gameplay state. */ }
  };
  return {
    clear() {
      staged = undefined;
      retryAt = Infinity;
      seen = -1;
      since = 0;
      active = undefined;
      mapView.delete(world);
    },
    applied(revision: number) {
      const map = activeMap(world, world.metadata.localPlayerId);
      const changed = map?.id !== active?.id || map?.item !== active?.item;
      // The host refreshes terrain on equip and on each new opening.
      if (changed || (map?.reference && map.reference !== active?.reference)) {
        since = revision;
        retryAt = map ? Date.now() + transferMs : Infinity;
        if (changed) mapView.delete(world);
        if (staged && staged.atRev < since) staged = undefined;
      }
      active = map;
      install(revision);
    },
    receive(frame: Record<string, unknown>, revision: number | null) {
      const { atRev, mapRev } = frame;
      if (!uint(atRev) || atRev < since || !uint(mapRev) || mapRev < seen) return;
      expire();
      if (mapRev > seen) {
        const body = appendPart(frame);
        if (!body) return;
        seen = mapRev;
        staged = { rev: mapRev, atRev, body, deadline: Date.now() + transferMs };
      } else if (!staged || staged.atRev !== atRev || !appendPart(frame, staged.body)) {
        staged = undefined;
        return;
      }
      install(revision);
    },
    retry(now: number) {
      expire();
      if (now < retryAt) return false;
      retryAt = now + transferMs;
      return true;
    },
  };
};
