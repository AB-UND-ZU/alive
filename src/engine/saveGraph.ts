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
