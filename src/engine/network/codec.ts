// JSON alone loses Infinity, undefined, cycles and shared component objects.
const wireKey = (key: unknown): key is string =>
  typeof key === "string" && !["__proto__", "prototype", "constructor"].includes(key);

type WireValue = null | boolean | string | number | [] | [number | string];
type WireNode = [shape: number | null, ...values: WireValue[]];
type WireGraph = { root: WireValue; shapes: string[][]; nodes: WireNode[] };
const spanLimit = 512 * 512;
const isCell = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < spanLimit && !Object.is(value, -0);

const encodeSpans = (values: unknown[]): WireNode | undefined => {
  if (values.length < 16 || values.length > spanLimit || !values.every(isCell)) return;
  const spans = [-1];
  let start = values[0], size = 1;
  for (let i = 1; i < values.length; i++) {
    if (values[i] === start + size) size++;
    else {
      spans.push(start, size);
      if (spans.length * 2 >= values.length) return;
      start = values[i];
      size = 1;
    }
  }
  spans.push(start, size);
  return spans.length < values.length ? spans as WireNode : undefined;
};

/** The wire graph shares recurring component field lists, not the component instances. */
export const encodeWireState = (state: unknown): WireGraph => {
  const seen = new Map<object, number>();
  const shapeIds = new Map<string, number>();
  const shapes: string[][] = [];
  const nodes: WireNode[] = [];
  // Forward links are commonly adjacent. Repeating the small distance instead
  // of the absolute row number helps WebSocket compression retain that pattern.
  const link = (id: number, from: number): WireValue => [from > 0 && id > from ? from - id : id];
  const encode = (value: unknown, from = 0): WireValue => {
    if (value === undefined) return [];
    if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0)
      ? value : [Object.is(value, -0) ? "-0" : String(value)];
    if (value === null || typeof value === "boolean" || typeof value === "string") return value;
    if (typeof value !== "object") throw Error("State must contain only data");
    const previous = seen.get(value);
    if (previous !== undefined) return link(previous, from);
    const id = nodes.length;
    seen.set(value, id);
    if (Array.isArray(value)) {
      const spans = encodeSpans(value);
      if (spans) nodes.push(spans);
      else {
        const node: WireNode = [null];
        nodes.push(node);
        for (const child of value) node.push(encode(child, id));
      }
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
      for (const key of keys) node.push(encode((value as Record<string, unknown>)[key], id));
    }
    return link(id, from);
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
    if (shape === null || shape === -1) return [] as unknown[];
    if (!Number.isSafeInteger(shape) || !graph.shapes[shape] || graph.shapes[shape].length !== node.length - 1)
      throw Error("Invalid state row");
    return {} as Record<string, unknown>;
  });
  const decode = (value: unknown, from?: number): unknown => {
    if (value === null || typeof value === "boolean" || typeof value === "string" ||
        (typeof value === "number" && Number.isFinite(value))) return value;
    if (!Array.isArray(value)) throw Error("Invalid state value");
    if (!value.length) return undefined;
    if (value.length === 1) {
      const [token] = value;
      if (typeof token === "number" && Number.isSafeInteger(token)) {
        const index = token < 0 && from !== undefined ? from - token : token;
        if (index >= 0 && index < restored.length) return restored[index];
      }
      if (typeof token === "string" && ["Infinity", "-Infinity", "NaN", "-0"].includes(token)) return Number(token);
    }
    throw Error("Invalid state token");
  };
  let spanBudget = spanLimit * 3;
  graph.nodes.forEach((node, id) => {
    const shape = node[0];
    if (shape === null) {
      for (let index = 1; index < node.length; index++) (restored[id] as unknown[]).push(decode(node[index], id));
    } else if (shape === -1) {
      const target = restored[id] as number[];
      if (node.length < 3 || node.length % 2 !== 1) throw Error("Invalid state span");
      for (let index = 1; index < node.length; index += 2) {
        const start = node[index], length = node[index + 1];
        if (!isCell(start) || typeof length !== "number" || !Number.isSafeInteger(length) ||
          length < 1 || start + length > spanLimit || target.length + length > spanLimit ||
          (spanBudget -= length) < 0) throw Error("Invalid state span");
        for (let value = start; value < start + length; value++) target.push(value);
      }
    } else {
      const target = restored[id] as Record<string, unknown>;
      const keys = graph.shapes[shape];
      for (let index = 0; index < keys.length; index++) target[keys[index]] = decode(node[index + 1], id);
    }
  });
  return decode(graph.root);
};
