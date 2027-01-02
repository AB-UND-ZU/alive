import type { WorldSnapshot } from "./snapshot";

export type SaveHeader = Omit<WorldSnapshot, "entities">;
export type Fields = Record<string, unknown>;
// Negative keys are ECS rows, positive keys are shared component records.
// A null row is a tombstone. Links never embed a second copy of a record.
export type SaveRow = [number, Fields | null];
export type SavePage = { realm: number; rows: SaveRow[] };
export type SaveSegment = {
  parent: number | null;
  commit: number;
  headers: SaveHeader[];
  pages: SavePage[];
};

export function restoreGraphs(chain: SaveSegment[]): WorldSnapshot[] {
  const tables: Map<number, Fields>[] = [];
  let parent: number | null = null;
  if (!chain.length) throw new Error("Missing save base");
  for (const segment of chain) {
    if (segment.parent !== parent || !Number.isSafeInteger(segment.commit) ||
        segment.commit <= (parent ?? 0) || !segment.headers.length)
      throw new Error("Broken save chain");
    parent = segment.commit;
    for (const { realm, rows } of segment.pages) {
      if (!segment.headers[realm]) throw new Error("Missing realm");
      const table = tables[realm] ??= new Map();
      for (const [id, row] of rows) {
        if (!Number.isSafeInteger(id) || !id) throw new Error("Invalid save row");
        if (row === null) table.delete(id);
        else table.set(id, row);
      }
    }
  }

  return chain[chain.length - 1].headers.map((header, index) => {
    const table = tables[index];
    if (!table?.has(-header.game) || !table.has(-header.render) ||
        !table.has(-header.sequence)) throw new Error("Missing world roots");
    const records = new Map<number, Fields>();
    const entities: WorldSnapshot["entities"] = [];
    for (const [id, row] of table) {
      const value = (Array.isArray(row) ? [] : {}) as Fields;
      records.set(id, value);
      if (id < 0) entities.push([-id, value]);
    }
    for (const [id, row] of table) {
      const value = records.get(id)!;
      for (const key in row) {
        const field = row[key];
        if (field && typeof field === "object" && "ref" in field) {
          const target = records.get(field.ref as number);
          if (!target) throw new Error("Missing save record");
          value[key] = target;
        } else value[key] = field;
      }
    }
    return { ...header, entities };
  });
}

export type PageRequest = { realm: number; offset: number; limit: number };
export type PageReply = SavePage & { first: number; rootsDone: boolean };

// The worker follows links breadth first. New record numbers are assigned
// consecutively as the source exposes them, so the frontier is one interval.
// Existing links below first are already covered by the parent checkpoint.
export function traverse(headers: SaveHeader[]) {
  let realm = 0, offset = 0, limit = 0;
  const pages: SavePage[] = [];
  const roots = new Set<number>();
  const pull = () => realm < headers.length ? { realm, offset, limit } : undefined;
  function receive(reply: PageReply) {
    if (reply.realm !== realm) throw new Error("Unexpected save realm");
    const { rows, first, rootsDone } = reply;
    if (offset && !rows.length) throw new Error("Missing save page");
    for (const [id, row] of rows) {
      if (offset && id !== offset) throw new Error("Out of order save record");
      if (offset) offset++;
      if (id < 0 && row && first === 1) roots.add(-id);
      if (row) for (const key in row) {
        const value = row[key];
        if (value && typeof value === "object" && "ref" in value) {
          const ref = value.ref as number;
          if (!Number.isSafeInteger(ref) || ref <= 0) throw new Error("Invalid save link");
          if (ref > limit) limit = ref;
        }
      }
    }
    if (rows.length) pages.push({ realm, rows });
    if (!rootsDone) return;
    if (!offset) offset = first;
    if (offset <= limit) return;
    const header = headers[realm];
    if (first === 1 && (!roots.has(header.game) || !roots.has(header.sequence) ||
        !roots.has(header.render))) throw new Error("Missing save roots");
    roots.clear();
    realm++;
    offset = limit = 0;
  }
  return { pages, pull, receive };
}
