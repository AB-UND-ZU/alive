import { Changes, trackChanges } from "./changes";
import { equal, Frame } from "./protocol";
import type { World } from "../ecs";
import type { TypedEntity } from "../entities";
import type { Motion } from "../actorInput";
import type { Cue, SoundEvent } from "../../game/sound/events";
import { cellNames } from "../../bindings/creation";
import { explorationRevision, takeDiscoveries } from "../systems/visibility";
import { LEVEL } from "../components/level";
import { NetworkRegion, selectNetworkView } from "./interest";
import { createSnapshot, createSnapshotCapture, projectFog, WorldSnapshot } from "../snapshot";
import { activeMap, mapData } from "../mapPresentation";

const tiles = new Map(cellNames.map((name, index) => [name, index]));

export type ViewInput = { world: World; id: number; input: { motion: Motion | null } };
export type ViewSound = SoundEvent & { id: number; tick: number; time: number };

type WindowRows = {
  region: NetworkRegion;
  personal: Set<number>;
  snapshot: WorldSnapshot;
  rows: Map<number, Record<string, unknown>>;
  terrain: number[];
  cells: Map<number, number>;
  changed: WorldSnapshot["entities"];
  leave: number[];
  key: object;
};

export type Source = {
  window: object;
  sight?: Record<number, true>;
  exploration: number;
  personal: Set<number>;
};

export function createViews({ actor, inputs, local, time, sounds }: {
  actor(id: string): { world: World; player: TypedEntity<"PLAYER" | "POSITION"> } | undefined;
  inputs: ReadonlyMap<string, ViewInput>;
  local?: World;
  time(): { sequence: number; elapsed: number };
  sounds: WeakMap<World, ViewSound[]>;
}) {
  const mapPackets = new WeakMap<TypedEntity, {
    item: number; reference?: number; data: ReturnType<typeof mapData>;
  }>();
  const observers = new WeakMap<World, ReturnType<typeof trackChanges>>();
  type Publication = ReturnType<typeof createSnapshotCapture> & {
    windows: NetworkRegion[];
    changes: Changes;
    shared: Map<string, WindowRows>;
  };
  let publication: Map<World, Publication> | undefined;
  const windows = new WeakMap<World, Map<string, WindowRows>>();
  const previousPublication = new WeakMap<World, Pick<ReturnType<typeof createSnapshotCapture>, "common" | "copies">>();
  return {
    beginPublication() {
      const current = publication = new Map<World, Publication>();
      return () => {
        for (const [world, { common, copies, shared }] of current) {
          windows.set(world, shared);
          previousPublication.set(world, { common, copies });
        }
        publication = undefined;
      };
    },
    frame(accountId: string, since = -1, prior?: Frame) {
      const current = actor(accountId);
      if (!current) throw Error("Missing player for network view");
      const { world, player } = current;
      const { sequence, elapsed } = time();
      let capture = publication?.get(world);
      if (publication && !capture) {
        let observe = observers.get(world);
        if (!observe) observers.set(world, observe = trackChanges(world));
        capture = { ...createSnapshotCapture(world, previousPublication.get(world)),
          changes: observe(), windows: [], shared: new Map() };
        publication.set(world, capture);
      }
      const view = selectNetworkView(world, world.getEntityId(player), !!local, capture?.windows, local ? undefined : capture?.changes, windows.get(world));
      const publicCue = (cue: Cue | undefined) => {
        if (!cue) return;
        const { actor, turn } = cue.action;
        if (actor[2] === view.viewer) return cue;
        const position = world.getEntityById(actor[2])?.POSITION;
        if (!position || !view.entities.has(actor[2]) ||
            !player.PLAYER.sight?.[position.x * world.metadata.gameEntity.LEVEL.size + position.y]) return;
        return { ...cue, action: { actor, turn } };
      };
      const level = world.metadata.gameEntity.LEVEL;
      const terrain = () => view.sorted.map(cell =>
        tiles.get(level.cells[Math.floor(cell / level.size)]?.[cell % level.size]) ?? 0);
      let snapshot: WorldSnapshot;
      let source: Source | undefined;
      let delta: { prior: Frame; leave: number[] } | undefined;
      let shared: WindowRows | undefined;
      if (capture && !local) {
        // Compare a common region only once per publication. Clients that
        // missed a publication or changed visibility get a full comparison.
        const key = view.key;
        const last = windows.get(world)?.get(key);
        shared = capture.shared.get(key);
        if (!shared) {
          const previous = last?.region.entities === view.entities ? last : undefined;
          const personal = previous?.personal ?? new Set<number>();
          const rows = previous?.rows ?? new Map<number, Record<string, unknown>>();
          const edited = view.update;

          const entities = new Set<number>();
          for (const id of edited) if (view.entities.has(id)) entities.add(id);
          const common = createSnapshot(world, { ...view, entities, viewer: undefined }, capture);
          const changed: WorldSnapshot["entities"] = [];
          for (const pair of common.entities) {
            const [id, data] = pair;
            edited.delete(id);
            const old = rows.get(id);
            if (old && old !== data) {
              for (const name in data)
                if (equal(data[name], old[name])) data[name] = old[name];
              if (equal(data, old)) pair[1] = old;
            }
            const e = data as TypedEntity;
            if (e.LEVEL || e.BEHAVIOUR?.targeting || e.BREWABLE || e.ITEM?.brewer || e.LOOTABLE?.personal ||
                e.POPUP || e.LIGHT?.viewers || e.SEQUENCABLE?.states.dialog) personal.add(id);
            else personal.delete(id);
            if (pair[1] !== old || personal.has(id)) changed.push(pair);
            rows.set(id, pair[1]);
          }
          const leave = [];
          for (const id of edited) {
            personal.delete(id);
            if (rows.delete(id)) leave.push(id);
          }
          for (const id of personal) if (!entities.has(id)) changed.push([id, rows.get(id)!]);
          const values = previous?.region.sorted === view.sorted ? previous.terrain : terrain();
          const cells = last && (values === last.terrain || (view.sorted.length === last.cells.size &&
            view.sorted.every((id, i) => last.cells.get(id) === values[i])))
              ? last.cells : new Map(view.sorted.map((id, i) => [id, values[i]]));
          shared = { region: view, personal, snapshot: common, rows, changed, leave, cells, terrain: values, key: {} };
          capture.shared.set(key, shared);
        }
        const ids = new Set(view.privateIds.get(view.viewer));
        ids.add(view.viewer);
        if (player.MOVABLE) ids.add(player.MOVABLE.reference);
        const own = createSnapshot(world, { ...view, entities: ids }, capture);
        const sight = player.PLAYER.sight;
        const explored = player.PLAYER.explored?.[level.name]?.cells;
        const exploration = explorationRevision(explored);
        const discoveries = takeDiscoveries(explored);
        source = { window: shared.key, personal: ids, sight, exploration };
        const before = prior?.source;
        if (prior && before && last && last.region.entities === view.entities && before.window === last.key &&
            before.exploration + (discoveries?.size ?? 0) === exploration &&
            before.personal.size === ids.size && [...ids].every(id => before.personal.has(id))) {
          delta = { prior, leave: shared.leave.slice() };
          let entities = shared.changed;
          if (before.sight !== sight || discoveries) {
            const changed = discoveries ?? new Set<number>();
            if (before.sight !== sight) {
              for (const cell of prior.visible) if (!sight?.[cell]) changed.add(cell);
              for (const cell of view.visible) if (!prior.visible.has(cell)) changed.add(cell);
            }
            const ids = new Set(entities.map(([id]) => id));
            entities = entities.slice();
            for (const index of changed) {
              const cell = level.map[Math.floor(index / level.size)]?.[index % level.size];
              for (const key in cell) {
                const id = +key;
                const row = shared.rows.get(id);
                if (row && !ids.has(id)) entities.push([id, row]);
              }
            }
          }
          const partial = { ...shared.snapshot, entities };
          snapshot = projectFog(world, partial, player);
          if (partial.entities.length !== snapshot.entities.length) {
            const kept = new Set(snapshot.entities.map(([id]) => id));
            for (const [id] of partial.entities) if (!kept.has(id)) delta.leave.push(id);
          }
        } else snapshot = projectFog(world, { ...shared.snapshot, entities: [...shared.rows] }, player);
        snapshot.entities = snapshot.entities.filter(([id]) => !ids.has(id));
        snapshot.entities.push(...own.entities);
      } else snapshot = createSnapshot(world, view, capture);
      return {
        sequence,
        serverTime: elapsed,
        next: elapsed + Math.max(0, world.metadata.gameEntity.REFERENCE.tick - world.metadata.gameEntity.REFERENCE.delta),
        motion: inputs.get(accountId)?.input.motion ?? null,
        realm: world.metadata.gameEntity[LEVEL].name,
        snapshot,
        player: view.viewer,
        t: world.metadata.elapsed,
        epoch: world.metadata.epoch,
        size: world.metadata.gameEntity.LEVEL.size,
        source, delta, tiles: shared?.cells,
        terrain: shared?.terrain ?? terrain(),
        cells: view.sorted,
        visibleCells: view.visible,
        sounds: (sounds.get(world) || []).filter(
          (event) => event.tick > since && event.time >= elapsed - 1000 &&
            (event.source?.owner === undefined || event.source.owner === view.viewer) &&
            (local || event.preset !== "slide" || !event.source?.position ||
              player.PLAYER.sight?.[event.source.position.x * world.metadata.gameEntity.LEVEL.size + event.source.position.y])
        ).map(event => ({
          ...event, cue: publicCue(event.cue),
          // A realm's clock stops while it is empty. Match predicted cues on that clock.
          time: world.metadata.elapsed - (elapsed - event.time),
        })),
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

export type StateFrame = ReturnType<ReturnType<typeof createViews>["frame"]>;
