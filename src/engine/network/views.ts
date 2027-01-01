import { viewIndexes } from "./viewIndex";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Motion } from "../actorInput";
import type { Cue, SoundEvent } from "../../game/sound/events";
import type { EffectEvent, Waypoint } from "./networkState";
import { MOVABLE } from "../components/movable";
import { PLAYER } from "../components/player";
import { POSITION } from "../components/position";
import { LEVEL } from "../components/level";
import { LIGHT } from "../components/light";
import { STATS } from "../components/stats";
import { isFrozen } from "../systems/freeze";
import { NetworkRegion, selectNetworkView } from "./interest";
import { createSnapshot, createSnapshotCapture, projectFog, WorldSnapshot } from "../snapshot";
import { activeMap, mapData } from "../mapPresentation";

export type ViewInput = { world: World; id: number; input: { motion: Motion | null } };
export type ViewSound = SoundEvent & { id: number; tick: number; time: number };

export function createViews({ actor, inputs, local, time, paths, effects, sounds }: {
  actor(id: string): { world: World; player: TypedEntity<"PLAYER" | "POSITION"> } | undefined;
  inputs: ReadonlyMap<string, ViewInput>;
  local?: World;
  time(): { sequence: number; elapsed: number };
  paths: WeakMap<World, Waypoint[]>;
  effects: WeakMap<World, EffectEvent[]>;
  sounds: WeakMap<World, ViewSound[]>;
}) {
  const mapPackets = new WeakMap<TypedEntity, {
    item: number; reference?: number; data: ReturnType<typeof mapData>;
  }>();
  type Publication = ReturnType<typeof createSnapshotCapture> & {
    windows: NetworkRegion[];
    shared: Map<Set<number>, { base: WorldSnapshot; variants: Map<string, WorldSnapshot> }>;
  };
  let publication: Map<World, Publication> | undefined;
  const previousPublication = new WeakMap<World, Pick<ReturnType<typeof createSnapshotCapture>, "common" | "copies">>();
  return {
    feedback(accountId: string) {
      const current = actor(accountId);
      if (!current) return;
      const { world, player } = current;
      const { x, y } = player[POSITION];
      const cell = x * world.metadata.gameEntity[LEVEL].size + y;
      const stats = player[STATS];
      const visibility = player.SEQUENCABLE?.states.vision ? player[LIGHT]?.visibility : undefined;
      // A quiet player still needs prompt status changes between world ticks.
      return {
        actor: world.getEntityId(player),
        state: local ? JSON.stringify([
          cell, player.SEQUENCABLE?.states.vision && world.metadata.visibleCells.size,
          player[MOVABLE]?.reference, player[PLAYER].quickItems, player[PLAYER].popup,
          player[STATS], local.metadata.interact.active, player.SEQUENCABLE?.states.message?.args.index,
          Object.values(player.SEQUENCABLE?.states ?? {}).map(state => state.reference),
        ]) : `${cell}:${visibility}:${stats?.hp}:${stats?.mp}:${stats?.xp}:${stats?.level}:${isFrozen(world, player)}`,
      };
    },
    nearbyActivity(accountId: string, since: number, cells: number[], urgentOnly = false) {
      const current = inputs.get(accountId);
      if (!current) return false;
      const { world } = current;
      const path = paths.get(world);
      if (path) for (let i = path.length - 1; i >= 0 && path[i][0] > since; i--)
        if (cells.includes(path[i][2])) return true;
      if (!urgentOnly) for (const slot of inputs.values()) {
        const motion = slot.input.motion;
        if (slot === current || slot.world !== world || !motion || motion.tick <= since || motion.result !== "moved")
          continue;
        const position = world.getEntityById(slot.id)?.POSITION;
        if (position && cells.includes(position.x * world.metadata.gameEntity.LEVEL.size + position.y)) return true;
      }
      const events = effects.get(world);
      if (!events) return false;
      for (let i = events.length - 1; i >= 0 && events[i].tick > since; i--) {
        const event = events[i];
        if (urgentOnly && event.effect !== "presentation" && (event.effect !== "impact" ||
            !event.targets.some(id => world.getEntityById(id)?.STATS?.hp === 0))) continue;
        if (event.cells.some(cell => cells.includes(cell))) return true;
      }
      return false;
    },
    beginPublication() {
      const current = publication = new Map<World, Publication>();
      return () => {
        for (const [world, { common, copies }] of current) {
          previousPublication.set(world, { common, copies });
          viewIndexes.get(world)?.changed.clear();
        }
        publication = undefined;
      };
    },
    frame(accountId: string, since = -1, split = false) {
      const current = actor(accountId);
      if (!current) throw Error("Missing player for network view");
      const { world, player } = current;
      const { sequence, elapsed } = time();
      let capture = publication?.get(world);
      if (publication && !capture) {
        capture = { ...createSnapshotCapture(world, previousPublication.get(world)), windows: [], shared: new Map() };
        publication.set(world, capture);
      }
      const view = selectNetworkView(world, world.getEntityId(player), !!local, capture?.windows);
      const publicCue = (cue: Cue | undefined) => {
        if (!cue) return;
        const { actor, turn } = cue.action;
        if (actor[2] === view.viewer) return cue;
        const position = world.getEntityById(actor[2])?.POSITION;
        if (!position || !view.entities.has(actor[2]) ||
            !player.PLAYER.sight?.[position.x * world.metadata.gameEntity.LEVEL.size + position.y]) return;
        return { ...cue, action: { actor, turn } };
      };
      const clock = player.MOVABLE?.reference;
      let shared, personal;
      if (split && capture && !local && clock !== undefined) {
        // The encoded broadcast includes sight and distant quest landmarks.
        // Equal camera bounds alone do not imply equal fog.
        let region = capture.shared.get(view.entities);
        if (!region) {
          region = { base: createSnapshot(world, { entities: view.entities, cells: view.cells }, capture), variants: new Map() };
          capture.shared.set(view.entities, region);
        }
        shared = projectFog(world, region.base, player, region.variants, view.visible);
        const ids = new Set([view.viewer, clock, ...(view.privateIds.get(view.viewer) || [])]);
        personal = createSnapshot(world, { viewer: view.viewer, entities: ids }, capture);
      }
      const parts = personal && { personal, viewer: view.viewer, clock };
      const snapshot = shared || createSnapshot(world, view, capture);
      return {
        sequence,
        serverTime: elapsed,
        next: elapsed + Math.max(0, world.metadata.gameEntity.REFERENCE.tick - world.metadata.gameEntity.REFERENCE.delta),
        motion: inputs.get(accountId)?.input.motion ?? null,
        realm: world.metadata.gameEntity[LEVEL].name,
        snapshot,
        parts,
        cells: view.sorted,
        visibleCells: view.visible,
        waypoints: since < 0 || local ? undefined : paths.get(world)?.filter(([tick, actor, cell, at]) =>
          tick > since && at >= elapsed - 1000 && view.cells.has(cell) && player.PLAYER.sight?.[cell] && view.entities.has(actor)),
        effects: (effects.get(world) || []).flatMap((event) => {
          // A presentation only wakes nearby views. The sequence itself carries the start.
          if (event.effect === "presentation" || event.tick <= since || (event.time ?? elapsed) < elapsed - 5000) return [];
          const cells = event.cells.filter((cell) => view.cells.has(cell) &&
            (local || event.effect !== "move" || player.PLAYER.sight?.[cell]));
          if (!cells.length) return [];
          const targets = event.targets.filter((id) => view.entities.has(id));
          const source = event.source !== null && view.entities.has(event.source) ? event.source : null;
          return [{ ...event, cue: publicCue(event.cue), cells, targets, source }];
        }),
        sounds: (sounds.get(world) || []).filter(
          (event) => event.tick > since && event.time >= elapsed - 1000 &&
            (event.source?.owner === undefined || event.source.owner === view.viewer) &&
            (local || event.preset !== "slide" || !event.source?.position ||
              player.PLAYER.sight?.[event.source.position.x * world.metadata.gameEntity.LEVEL.size + event.source.position.y])
        ).map(event => event.cue ? { ...event, cue: publicCue(event.cue) } : event),
      };
    },
    mapProjection(accountId: string) {
      const current = actor(accountId);
      if (!current) return;
      const { world, player } = current;
      const map = activeMap(world, world.getEntityId(player));
      if (!map) {
        mapPackets.delete(player);
        return;
      }
      // Warm the view on equip. Refresh on opening, never on a zoom or redraw.
      const last = mapPackets.get(player);
      if (last && last.item === map.item && last.data.popup === map.id &&
          (!map.reference || map.reference === last.reference)) return last.data;
      const data = mapData(world, map.id, player);
      mapPackets.set(player, { item: map.item, reference: map.reference, data });
      return data;
    },
  };
}
