// JSON alone loses Infinity, undefined, cycles and shared component objects.
type Value =
  | null
  | boolean
  | string
  | number
  | ["ref", number]
  | ["number", string]
  | ["undefined"];
type Node = ["array", Value[]] | ["object", [string, Value][]];
type Graph = { root: Value; nodes: Node[] };

const wireKey = (key: unknown): key is string =>
  typeof key === "string" && !["__proto__", "prototype", "constructor"].includes(key);

type WireValue = null | boolean | string | number | [] | [number | string];
type WireNode = [shape: number | null, ...values: WireValue[]];
type WireGraph = { root: WireValue; shapes: string[][]; nodes: WireNode[] };

/** v2 shares recurring component field lists, not the component instances. */
export const encodeWireState = (state: unknown): WireGraph => {
  const seen = new Map<object, number>();
  const shapeIds = new Map<string, number>();
  const shapes: string[][] = [];
  const nodes: WireNode[] = [];
  const encode = (value: unknown): WireValue => {
    if (value === undefined) return [];
    if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0)
      ? value : [Object.is(value, -0) ? "-0" : String(value)];
    if (value === null || typeof value === "boolean" || typeof value === "string") return value;
    if (typeof value !== "object") throw Error("State must contain only data");
    const previous = seen.get(value);
    if (previous !== undefined) return [previous];
    const id = nodes.length;
    seen.set(value, id);
    if (Array.isArray(value)) {
      const node: WireNode = [null];
      nodes.push(node);
      for (const child of value) node.push(encode(child));
    } else {
      const prototype = Object.getPrototypeOf(value);
      if (prototype && Object.getPrototypeOf(prototype)) throw Error("State must contain only plain objects");
      const keys = Object.keys(value);
      const signature = JSON.stringify(keys);
      let shape = shapeIds.get(signature);
      if (shape === undefined) {
        shape = shapes.length;
        shapeIds.set(signature, shape);
        shapes.push(keys);
      }
      const node: WireNode = [shape];
      nodes.push(node);
      for (const key of keys) node.push(encode((value as Record<string, unknown>)[key]));
    }
    return [id];
  };
  return { root: encode(state), shapes, nodes };
};

export const decodeWireState = (message: unknown): unknown => {
  const graph = message as WireGraph | null;
  if (!graph || typeof graph !== "object" || Object.keys(graph).length !== 3 ||
    !Object.hasOwn(graph, "root") || !Array.isArray(graph.nodes) || graph.nodes.length > 100_000 ||
    !Array.isArray(graph.shapes) || graph.shapes.length > graph.nodes.length) throw Error("Invalid state graph");
  for (const keys of graph.shapes)
    if (!Array.isArray(keys) || !keys.every(wireKey) || new Set(keys).size !== keys.length) throw Error("Invalid state shape");
  const restored = graph.nodes.map((node) => {
    if (!Array.isArray(node) || !node.length) throw Error("Invalid state node");
    const shape = node[0];
    if (shape === null) return [] as unknown[];
    if (!Number.isSafeInteger(shape) || !graph.shapes[shape] || graph.shapes[shape].length !== node.length - 1)
      throw Error("Invalid state row");
    return {} as Record<string, unknown>;
  });
  const decode = (value: unknown): unknown => {
    if (value === null || typeof value === "boolean" || typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value))) return value;
    if (!Array.isArray(value)) throw Error("Invalid state value");
    if (!value.length) return undefined;
    if (value.length === 1) {
      const [token] = value;
      if (typeof token === "number" && Number.isSafeInteger(token) && token >= 0 && token < restored.length) return restored[token];
      if (typeof token === "string" && ["Infinity", "-Infinity", "NaN", "-0"].includes(token)) return Number(token);
    }
    throw Error("Invalid state token");
  };
  graph.nodes.forEach((node, id) => {
    const shape = node[0];
    if (shape === null) {
      for (let index = 1; index < node.length; index++) (restored[id] as unknown[]).push(decode(node[index]));
    } else {
      const target = restored[id] as Record<string, unknown>;
      const keys = graph.shapes[shape];
      for (let index = 0; index < keys.length; index++) target[keys[index]] = decode(node[index + 1]);
    }
  });
  return decode(graph.root);
};

export const encodeState = (state: unknown): Graph => {
  const seen = new Map<object, number>();
  const nodes: Node[] = [];
  const encode = (value: unknown): Value => {
    if (value === undefined) return ["undefined"];
    if (typeof value === "number") {
      if (!Number.isFinite(value) || Object.is(value, -0))
        return ["number", String(Object.is(value, -0) ? "-0" : value)];
      return value;
    }
    if (
      value === null ||
      typeof value === "boolean" ||
      typeof value === "string"
    )
      return value;
    if (typeof value !== "object")
      throw new Error("State must contain only data");
    const previous = seen.get(value);
    if (previous !== undefined) return ["ref", previous];
    const id = nodes.length;
    seen.set(value, id);
    nodes.push(["array", []]);
    if (Array.isArray(value)) nodes[id] = ["array", Array.from(value, encode)];
    else {
      const prototype = Object.getPrototypeOf(value);
      if (prototype && Object.getPrototypeOf(prototype))
        throw new Error("State must contain only plain objects");
      nodes[id] = [
        "object",
        Object.entries(value).map(([key, child]) => [key, encode(child)]),
      ];
    }
    return ["ref", id];
  };
  const root = encode(state);
  return { root, nodes };
};

/** Decode trusted server state, never client-authored world data. */
export const decodeState = <T>(message: Graph | string): T => {
  const { root, nodes } =
    typeof message === "string" ? (JSON.parse(message) as Graph) : message;
  const restored = nodes.map((node) => (node[0] === "array" ? [] : {})) as (
    | unknown[]
    | Record<string, unknown>
  )[];
  const decode = (value: Value): unknown => {
    if (!Array.isArray(value)) return value;
    if (value[0] === "undefined") return undefined;
    if (value[0] === "number") return Number(value[1]);
    if (
      !Number.isSafeInteger(value[1]) ||
      value[1] < 0 ||
      value[1] >= restored.length
    )
      throw new Error("Invalid state reference");
    return restored[value[1]];
  };
  nodes.forEach((node, id) => {
    const target = restored[id];
    if (node[0] === "array") (target as unknown[]).push(...node[1].map(decode));
    else
      node[1].forEach(([key, value]) => {
        Object.defineProperty(target, key, {
          value: decode(value),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      });
  });
  return decode(root) as T;
};
