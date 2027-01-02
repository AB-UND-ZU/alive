import type { Matrix } from "./matrix";

// The authority caches its doubled terrain grid. A partial world only
// supplies the nodes actually opened by this search.
export type PathMatrix = Matrix<number> & {
  region?: { size: number; weight: (x: number, y: number) => number };
};

class PathNode {
  f = 0;
  g = 0;
  h = 0;
  visited = false;
  closed = false;
  parent: PathNode | null = null;

  constructor(public x: number, public y: number, public weight: number) {}

  isWall() {
    return this.weight === 0;
  }

  getCost() {
    return this.weight;
  }
}

// A fresh graph per search isolates mutable terrain and forced endpoint weights.
// Only nodes reached by A* are constructed, in the library's neighbor order.
export class SparseGraph {
  readonly grid: PathNode[][] = [];

  constructor(
    private matrix: PathMatrix,
    private cost?: (x: number, y: number, terrain: number) => number
  ) {}

  get width() { return this.matrix.region?.size ?? this.matrix.length; }
  height(x: number) { return this.matrix.region?.size ?? this.matrix[x].length; }

  node(x: number, y: number) {
    const column = (this.grid[x] ||= []);
    if (!column[y]) {
      const terrain = this.matrix.region?.weight(x, y) ?? this.matrix[x][y];
      column[y] = new PathNode(x, y, this.cost ? this.cost(x, y, terrain) : terrain);
    }
    return column[y];
  }

  // javascript-astar calls these to reset reused graphs. This graph is single-use.
  cleanDirty() {}
  markDirty() {}

  neighbors({ x, y }: PathNode) {
    const nodes: PathNode[] = [];
    if (x > 0 && y < this.height(x - 1)) nodes.push(this.node(x - 1, y));
    if (x + 1 < this.width && y < this.height(x + 1))
      nodes.push(this.node(x + 1, y));
    if (y > 0) nodes.push(this.node(x, y - 1));
    if (y + 1 < this.height(x)) nodes.push(this.node(x, y + 1));
    return nodes;
  }
}
