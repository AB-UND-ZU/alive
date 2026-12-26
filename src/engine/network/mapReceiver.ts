import { frameHeight, frameWidth } from "../../game/assets/utils";
import type { Sprite } from "../components/sprite";
import type { World } from "../ecs";
import { activeMap, mapView } from "../mapPresentation";
import { mapScroll } from "../systems/popup";
import { utf8Bytes } from "./networkState";
import { isWireInteger as uint, isWireRecord as record, wireFields } from "../protocol";

const readMap = (json: string) => {
  const map: unknown = JSON.parse(json);
  if (!record(map) || !wireFields(map, "popup", "zoom", "palette", "rows") ||
    !uint(map.popup) || !uint(map.zoom, mapScroll - 1) || !Array.isArray(map.palette) ||
    map.palette.length > (frameWidth - 2) * (frameHeight - 2) ||
    !map.palette.every((sprite) => record(sprite) && typeof sprite.id === "string" &&
      Array.isArray(sprite.layers) && sprite.layers.every((layer: unknown) =>
        record(layer) && typeof layer.char === "string" && typeof layer.color === "string")) ||
    !Array.isArray(map.rows) || map.rows.length !== frameHeight - 2 + mapScroll - 1) return;
  const { rows, palette, zoom, popup } = map;
  if (!rows.every((row, i) => Array.isArray(row) &&
    row.length === (i < zoom || i >= zoom + frameHeight - 2 ? 0 : frameWidth - 2) &&
    row.every((index: unknown) => uint(index, palette.length - 1)))) return;
  return { popup, zoom, content: rows.map((row: number[]) => row.map((index) => palette[index] as Sprite)) };
};

export const createMapReceiver = (world: World) => {
  let staged: { rev: number; atRev: number; bytes: number; parts: number; received: number; chunks: string[]; deadline: number } | undefined;
  let seen = -1;
  let since = 0;
  let active: ReturnType<typeof activeMap>;
  const expire = () => { if (staged && Date.now() >= staged.deadline) staged = undefined; };
  const install = (revision: number | null) => {
    expire();
    if (!staged || revision === null || staged.atRev > revision || staged.chunks.length < staged.parts) return;
    const next = staged;
    staged = undefined;
    if (!active || next.atRev < since || next.received !== next.bytes) return;
    try {
      const map = readMap(next.chunks.join(""));
      if (map && map.popup === active.id && map.zoom === active.zoom)
        mapView.set(world, { ...map, revision: next.rev });
    } catch { /* A corrupt presentation payload cannot change gameplay state. */ }
  };
  return {
    clear() {
      staged = undefined;
      seen = -1;
      since = 0;
      active = undefined;
      mapView.delete(world);
    },
    applied(revision: number) {
      const map = activeMap(world, world.metadata.localPlayerId);
      if (map?.id !== active?.id || map?.zoom !== active?.zoom) {
        since = revision;
        active = map;
        mapView.delete(world);
        if (staged && staged.atRev < since) staged = undefined;
      }
      install(revision);
    },
    receive(frame: Record<string, unknown>, revision: number | null) {
      const { atRev, mapRev, part, parts, bytes, data } = frame;
      if (!wireFields(frame, "v", "type", "view", "atRev", "mapRev", "part", "parts", "bytes", "data") ||
        !uint(atRev) || atRev < since || !uint(mapRev) || mapRev < seen || !uint(parts, 16) || parts < 1 ||
        !uint(part, parts - 1) || !uint(bytes, 384 * 1024) || typeof data !== "string") return;
      expire();
      if (mapRev > seen && part === 0) {
        seen = mapRev;
        staged = { rev: mapRev, atRev, bytes, parts, received: 0, chunks: [], deadline: Date.now() + 3000 };
      }
      if (!staged || staged.rev !== mapRev) return;
      if (staged.atRev !== atRev || staged.parts !== parts || staged.bytes !== bytes ||
        staged.chunks.length !== part || (staged.received += utf8Bytes(data)) > bytes) {
        staged = undefined;
        return;
      }
      staged.chunks.push(data);
      install(revision);
    },
    expire,
  };
};
