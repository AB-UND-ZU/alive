import { deserialize, serialize } from "v8";
import type { LevelName } from "../engine/components/level";
import type { HostedWorld } from "../engine/network/host";
import type { SimulationPoint } from "../engine/simulation";
import type { WorldSnapshot } from "../engine/snapshot";

type Realm = HostedWorld["realms"][number];
type Row = WorldSnapshot["entities"][number];
type RealmChanges = {
  name: LevelName;
  spawn: Realm["spawn"];
  header: Omit<WorldSnapshot, "entities">;
  order: number[];
  changed: Row[];
};

export type Checkpoint = SimulationPoint & {
  parent: number;
  realms: RealmChanges[];
};

const nameOf = ({ snapshot }: Realm) => {
  const game = snapshot.entities.find(([id]) => id === snapshot.game);
  return (game![1].LEVEL as { name: LevelName }).name;
};

// A reference writer for tests only. Deliberately inspect the entire captured
// graph. It must remain independent of any future dirty flags and fast paths.
const sharedRows = (host: HostedWorld) => {
  const shared = new Set<Row>();
  const owners = new WeakMap<object, Row | null>();
  const visit = (value: unknown, row: Row | null) => {
    if (!value || typeof value !== "object") return;
    const owner = owners.get(value);
    if (owner !== undefined) {
      if (owner !== row) {
        if (owner) shared.add(owner);
        if (row) shared.add(row);
      }
      return;
    }
    owners.set(value, row);
    for (const child of Object.values(value)) visit(child, row);
  };
  for (const realm of host.realms) {
    visit(realm.spawn, null);
    for (const row of realm.snapshot.entities) visit(row[1], row);
  }
  return shared;
};

export const captureChanges = (base: HostedWorld, next: HostedWorld): Checkpoint => {
  const { commit, elapsed, epoch } = next;
  if (epoch !== base.epoch || commit <= base.commit || elapsed < base.elapsed)
    throw new Error("Invalid checkpoint boundary");
  const shared = sharedRows(next);
  const oldShared = sharedRows(base);
  const realms = next.realms.map(realm => {
    const name = nameOf(realm);
    const { entities, ...header } = realm.snapshot;
    const before = base.realms.find(r => nameOf(r) === name)?.snapshot.entities ?? [];
    const previous = new Map(before.map(row => [row[0], row]));
    // Re-emit both ends when an alias is introduced or removed. V8 compares
    // sharing within a single row as well as its values and property order.
    const changed = entities.filter(row => {
      const prior = previous.get(row[0]);
      return !prior || shared.has(row) || oldShared.has(prior) ||
        !serialize(row[1]).equals(serialize(prior[1]));
    });
    return { name, spawn: realm.spawn, header, order: entities.map(([id]) => id), changed };
  });
  return deserialize(serialize({ epoch, elapsed, commit, parent: base.commit, realms }));
};

export const applyChanges = (base: HostedWorld, change: Checkpoint): HostedWorld => {
  const { epoch, commit, elapsed, parent } = change;
  if (epoch !== base.epoch || parent !== base.commit || commit <= parent || elapsed < base.elapsed)
    throw new Error("Wrong checkpoint parent");
  const realms = change.realms.map(({ name, spawn, header, changed, order }) => {
    const rows = new Map(base.realms.find(r => nameOf(r) === name)?.snapshot.entities);
    for (const [id, row] of changed) rows.set(id, row);
    const entities = order.map((id): Row => {
      const components = rows.get(id);
      if (!components) throw new Error("Missing checkpoint entity");
      return [id, components];
    });
    return { spawn, snapshot: { ...header, entities } };
  });
  return deserialize(serialize({ epoch, commit, elapsed, realms }));
};
