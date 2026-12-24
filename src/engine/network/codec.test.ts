import { POSITION } from "../components/position";
import { SPAWNABLE } from "../components/spawnable";
import { STATS } from "../components/stats";
import { VIEWABLE } from "../components/viewable";
import { decodeWireState, encodeWireState } from "./codec";
import { createSnapshot, restoreSnapshot, WorldSnapshot } from "../snapshot";
import { createSystems, preloadLevel } from "../ecs";
import {
  advance,
  assertHero,
  createAreaWorld,
  walk,
} from "../../testing/harness";

it("keeps dense visibility spans exact without sending each consecutive cell", () => {
  const cells = Array.from({ length: 1536 }, (_, index) => 3000 + index);
  const body = { cells, visibleCells: [4, 6, ...cells], other: [9, 8, 7] };
  const graph = encodeWireState(body);
  expect(JSON.stringify(graph).length).toBeLessThan(400);
  expect(decodeWireState(graph)).toEqual(body);
  expect(() => decodeWireState({ root: [0], shapes: [], nodes: [[-1, 0, 262145]] }))
    .toThrow("Invalid state span");
});

it("preserves special numbers, shared objects, undefined and cycles", () => {
  const shared = { value: Infinity };
  const source: any = {
    left: shared,
    right: shared,
    missing: undefined,
    values: [-Infinity, NaN, -0],
  };
  source.self = source;
  const wire = JSON.parse(JSON.stringify({ state: encodeWireState(source) }));
  const result = decodeWireState(wire.state) as typeof source;
  expect(result).toEqual(source);
  expect(result.left).toBe(result.right);
  expect(result.self).toBe(result);
  expect(Object.is(result.values[2], -0)).toBe(true);
});

it("shares object identities without merging distinct objects", () => {
  const shared = { value: Infinity };
  const source = { shared, values: [{ x: 1, y: 2, shared }, { x: 3, y: 4, shared }], special: [undefined, -0, NaN, -Infinity] };
  const wire = JSON.stringify(encodeWireState(source));
  const decoded = decodeWireState(JSON.parse(wire)) as typeof source;
  expect(decoded).toEqual(source);
  expect(decoded.values[0].shared).toBe(decoded.shared);
  expect(decoded.values[1].shared).toBe(decoded.shared);
  expect(decoded.values[0]).not.toBe(decoded.values[1]);
});

it("keeps adjacent forward references relative, including in an aliased cycle", () => {
  const child: { parent?: { child: unknown }; value: number } = { value: -1 };
  const parent = { child };
  child.parent = parent;
  const source = { parent, same: child };
  const wire = encodeWireState(source);
  expect(wire.nodes[1]).toContainEqual([-1]);
  const result = decodeWireState(JSON.parse(JSON.stringify(wire))) as typeof source;
  expect(result.parent.child.value).toBe(-1);
  expect(result.same).toBe(result.parent.child);
  expect(result.same.parent).toBe(result.parent);
  expect(() => decodeWireState({ ...wire, root: [-1] })).toThrow("Invalid state token");
  expect(() => decodeWireState({ ...wire, nodes: [[0, [-200], [2]], ...wire.nodes.slice(1)] }))
    .toThrow("Invalid state token");
});

it("rejects wire rows that do not match their shape", () => {
  expect(() => decodeWireState({ root: [0], shapes: [["x", "y"]], nodes: [[0, 1]] }))
    .toThrow("Invalid state row");
});

it("serializes a real world that can resume movement with identical IDs and component data", () => {
  const world = createAreaWorld("|        |\n| ♀      |\n|        |");
  advance(world, 2500);
  const original = assertHero(world);
  const decoded = decodeWireState(encodeWireState(createSnapshot(world))) as WorldSnapshot;
  const restored = restoreSnapshot(decoded);
  const hero = restored.assertComponents(assertHero(restored), [
    SPAWNABLE,
    STATS,
    VIEWABLE,
    POSITION,
  ]);
  expect(restored.getEntityId(hero)).toBe(world.getEntityId(original));
  expect(hero.SPAWNABLE.viewable).toEqual(original.SPAWNABLE!.viewable);
  expect(hero.VIEWABLE).toEqual(original.VIEWABLE);
  expect(hero.STATS.maxXp).toBe(Infinity);
  createSystems(restored);
  preloadLevel(restored);
  const x = hero.POSITION.x;
  walk(restored, "right", 1);
  expect(hero.POSITION.x).toBe(x + 1);
});

it("does not invoke prototype setters when decoding object keys", () => {
  const graph = { root: [0], shapes: [["__proto__", "constructor"]], nodes: [[0, "bad", "data"]] };
  expect(() => decodeWireState(graph)).toThrow("Invalid state shape");
});

it.each([() => {}, new Map(), new Date()])(
  "rejects unsupported executable or non-plain state",
  (value) => {
    expect(() => encodeWireState(value)).toThrow();
  }
);
