import { hasComponent } from "../engine/entities";
/**
 * Generate seeded islands and check with the game's pathfinding that all
 * waypoints are reachable from the spawn. Shared by the seeded
 * `island/island-*.generation.test.ts` files so jest runs them in parallel.
 */
import { assertHero, createTestWorld } from "./harness";
import { seedRandom } from "./env";
import { pixelCircle } from "../game/math/tracing";
import { aspectRatio } from "../renderers/interface/dimensions";
import { wormRadius } from "../game/levels/island/areas";
import { waterWorkshops } from "../game/levels/island/quests";
import { islandNpcDistribution } from "../game/levels/island/units";
import { bedCenter, chickFemale, grass, table } from "../game/assets/sprites";
import { brew, forge, shop } from "../game/assets/ui";
import { resolveSprite } from "../game/assets/spriteIds";
import { unitDefinitions } from "../game/balancing/units";
import { World } from "../engine";
import { LEVEL } from "../engine/components/level";
import { Position, POSITION } from "../engine/components/position";
import { COLLIDABLE } from "../engine/components/collidable";
import { LOCKABLE } from "../engine/components/lockable";
import { getCellEntities, moveEntity } from "../engine/systems/map";
import { initializeCell } from "../engine/systems/initialize";
import { getFragment } from "../engine/systems/enter";
import { getSequence } from "../engine/systems/sequence";
import { orientationPoints } from "../engine/components/orientable";
import { rotateOrientation } from "../game/math/path";
import { assertIdentifierAndComponents, getIdentifiers } from "../engine/utils";
import { findPath } from "../game/math/path";
import { combine, getDistance, normalize, within } from "../game/math/std";
import { executeCommand } from "../game/assets/commands";
import { MAX_DROP_RADIUS } from "../engine/systems/drop";
import { isWalkable } from "../engine/systems/movement";
import { isImmersible } from "../engine/systems/immersion";
import {
  createMatrix,
  getOverlappingCell,
  iterateMatrix,
  setPath,
} from "../game/math/matrix";

const waypoints = [
  "spawn_sign",
  "earth_town",
  "earth_anvil",
  "earth_kettle",
  "earth_bench",
  "fire_haven",
  "fireChief",
  "fire_anvil",
  "fire_kettle",
  "fire_bench",
  "nomad_house",
];

// generator silently retries up to this many times
const islandTries = 5;

const waterCells = ["water_shallow", "water_deep"];

/**
 * Walkable matrix in the format of `findPath`, like `getWalkableMatrix` but
 * without initializing the whole map: only one cell of each kind is
 * initialized to determine whether it blocks. Doors count as walkable since
 * keys can be found, units are ignored as they move or can be defeated.
 *
 * The island is centered at 0,0 and wraps around the map edges, so the matrix
 * is shifted by half the map to center the island, see `toMatrix`.
 */
export const getPlayableMatrix = (world: World) => {
  const level = world.metadata.gameEntity[LEVEL];
  const blockedKinds = new Map<string, boolean>();
  const matrix = createMatrix(level.size * 2, level.size * 2, 0);

  const isWater = (x: number, y: number) =>
    waterCells.includes(getOverlappingCell(level.cells, x, y));
  const isBlocked = (x: number, y: number) =>
    getCellEntities(world, { x, y }).some(
      (entity) => hasComponent(entity, COLLIDABLE) && !hasComponent(entity, LOCKABLE)
    );

  for (let x = 0; x < level.size; x += 1) {
    for (let y = 0; y < level.size; y += 1) {
      // same as isSubmerged: water surrounded by water can't be walked on
      const submerged = [-1, 0, 1].every((offsetX) =>
        [-1, 0, 1].every((offsetY) => isWater(x + offsetX, y + offsetY))
      );
      if (submerged) continue;

      const kind = `${level.cells[x][y]}|${level.objects[x][y] || ""}`;
      if (!level.initialized[x][y] && !blockedKinds.has(kind)) {
        initializeCell(world, x, y);
        blockedKinds.set(kind, isBlocked(x, y));
      }
      const blocked = level.initialized[x][y]
        ? isBlocked(x, y)
        : blockedKinds.get(kind);

      if (!blocked) setPath(matrix, x + level.size / 2, y + level.size / 2, 1);
    }
  }

  return matrix;
};

export const toMatrix = (world: World, position: Position) => {
  const half = world.metadata.gameEntity[LEVEL].size / 2;
  return { x: position.x + half, y: position.y + half };
};

// centered island never needs to wrap within the matrix
const centerQuadrant = { x: 0, y: 0 };

export const describeIslandSeeds = (seeds: number[]) =>
  describe.each(seeds)("island seed %i", (seed) => {
    let world: World;
    let failedAttempts = 0;

    beforeAll(() => {
      const error = jest.spyOn(console, "error").mockImplementation(() => {});
      seedRandom(seed);
      world = createTestWorld({ level: "LEVEL_ISLAND" });
      failedAttempts = error.mock.calls.filter((args) =>
        String(args[0]).startsWith("Failed island generation")
      ).length;
      error.mockRestore();
    }, 120000);

    afterAll(() => {
      // release memory before generating the next island
      world = undefined as unknown as World;
    });

    it("places a wild pet on an Earth Town street", () => {
      const [pet] = world.getEntities(["TAMEABLE", POSITION]);
      const level = world.metadata.gameEntity[LEVEL];
      const town = assertIdentifierAndComponents(world, "earth_town", ["SEQUENCABLE"]);
      const { topLeft, bottomRight } = getSequence(world, town, "npc")!.args.memory;
      expect(pet.TAMEABLE.owner).toBeUndefined();
      expect(within(topLeft, bottomRight, pet[POSITION], level.size)).toBe(true);
      expect(level.cells[pet[POSITION].x][pet[POSITION].y]).toBe("path");
    });

    it("places fishing habitats off jungle, desert and glacier shores", () => {
      const { biomes, objects } = world.metadata.gameEntity[LEVEL];
      const coasts = new Set<string>();
      iterateMatrix(objects, (x, y, cells) => {
        if (cells?.includes("habitat")) coasts.add(biomes[x][y]);
      });
      expect([...coasts]).toEqual(expect.arrayContaining(["jungle", "desert", "glacier"]));
    });

    it("generates within the allowed attempts", () => {
      expect(failedAttempts).toBeLessThan(islandTries);
    });

    it("marks each workshop with its action symbol on the front wall", () => {
      const parts = world.getEntities(["FRAGMENT", "SPRITE", POSITION]);
      const plates = parts.filter(part => /^(house|igloo)_(trader|smith|druid)$/.test(part.SPRITE.id));
      expect(plates).toHaveLength(9);
      for (const town of ["earth", "fire", "water"]) {
        for (const [role, action] of [["Trader", shop], ["Smith", forge], ["Druid", brew]] as const) {
          const npc = assertIdentifierAndComponents(world, town + role, [POSITION]);
          const id = getFragment(world, npc.POSITION)!.FRAGMENT.structure;
          const plate = plates.find(part => part.FRAGMENT.structure === id)!;
          const door = parts.find(part => part.FRAGMENT.structure === id && part.LOCKABLE)!;
          expect(plate.POSITION.y).toBe(door.POSITION.y);
          expect(resolveSprite(plate.SPRITE).layers.slice(-1)[0].char).toBe(action.layers[0].char);
        }
      }
    });

    it("places a readable help sign below each trader, clear of its door", () => {
      const island = world;
      const level = island.metadata.gameEntity[LEVEL];
      const signs = level.cellPositions.help_sign;
      expect(signs).toHaveLength(3);
      const doors = island.getEntities(["FRAGMENT", LOCKABLE, POSITION]);
      for (const trader of ["earthTrader", "fireTrader", "waterTrader"]) {
        const resident = assertIdentifierAndComponents(island, trader, [POSITION]);
        const structure = getFragment(island, resident.POSITION)!.FRAGMENT.structure;
        const door = doors.find(entity => entity.FRAGMENT.structure === structure)!.POSITION;
        const nearby = signs.filter(p => {
          const depth = normalize(p.y - door.y, level.size);
          return depth >= 1 && depth <= 3 &&
            getFragment(island, { x: p.x, y: door.y })?.FRAGMENT.structure === structure;
        });
        expect(nearby).toHaveLength(1);
        expect(getDistance(nearby[0], door, level.size, 1, false)).toBeGreaterThan(2);
        const { x, y } = nearby[0];
        const entities = getCellEntities(island, { x, y });
        const sign = entities.find((entity) => entity.POPUP);
        expect(sign?.POPUP?.dialogs).toHaveLength(13);
        if (trader === "waterTrader") {
          expect(level.cells[x][y]).toBe("rubble");
          expect(level.objects[x][y]).toContain("help_sign");
          expect(sign?.FOG?.type).toBe("object");
          expect(
            entities.find((entity) => entity.HARVESTABLE?.resource === "rubble")?.FOG?.type
          ).toBe("terrain");
        }
      }
    });

    it("places two female and two male chicks around the earth town fountain", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const chief = assertIdentifierAndComponents(world, "earthChief", [POSITION]);
      const fountain = level.cellPositions.fountain.find(
        (p) => getDistance(p, chief[POSITION], level.size, 1) < 3
      )!;
      const chicks = Object.values(orientationPoints).map((offset) =>
        getCellEntities(world, combine(level.size, fountain, offset))
          .find((unit) => unit.NPC?.type === "chick")?.SPRITE?.id
      );
      const male = unitDefinitions.chick.sprite.id;
      expect(chicks.sort()).toEqual([chickFemale.id, chickFemale.id, male, male].sort());
    });

    it("places a one-cell gate and a free jetty between the water guards and a boat site at the jetty", () => {
      const level = world.metadata.gameEntity[LEVEL];
      expect(level.objects.flat(2)).not.toContain("boat");
      const [north, south] = ["waterGuardNorth", "waterGuardSouth"].map((id) =>
        assertIdentifierAndComponents(world, id, [
          POSITION,
          "BELONGABLE",
          "BEHAVIOUR",
        ])
      );
      const chief = assertIdentifierAndComponents(world, "waterChief", [
        POSITION,
      ]);
      expect(getIdentifiers(world, "waterChief")).toHaveLength(1);
      expect(
        world.getEntities(["NPC"]).filter((npc) => npc.NPC.type === "waterGuard")
      ).toHaveLength(2);
      const entrance = level.cellPositions.palisade_door.find(
        (p) => level.biomes[p.x][p.y] === "glacier"
      )!;
      expect(entrance).toBeDefined();
      expect(["sand", "beach"]).toContain(level.cells[entrance.x][entrance.y]);
      const gate = getCellEntities(world, entrance).find((e) => e[LOCKABLE]);
      expect(gate?.[LOCKABLE]).toMatchObject({ type: "gate", locked: true });
      expect(
        Object.values(orientationPoints).some((offset) => {
          const p = combine(level.size, entrance, offset);
          return (
            level.cells[p.x][p.y].startsWith("jetty_") && isWalkable(world, p)
          );
        })
      ).toBe(true);
      for (const guard of [north, south]) {
        expect(guard.BELONGABLE.faction).toBe("water");
        expect(isImmersible(world, guard[POSITION])).toBe(false);
        const watch = guard.BEHAVIOUR.patterns.find(
          (pattern) => pattern.name === "watch"
        );
        expect(watch?.memory.origin).toEqual(guard[POSITION]);
        const { center, radius, ratio } = watch!.memory;
        expect(ratio).toBe(aspectRatio);
        expect(getDistance(center, guard[POSITION], level.size)).toBeLessThan(
          radius
        );
        expect(level.cells[guard[POSITION].x][guard[POSITION].y]).toBe(
          "rubble"
        );
        expect(getDistance(center, entrance, level.size)).toBeCloseTo(
          radius,
          0
        );
        expect(getDistance(center, chief[POSITION], level.size)).toBeLessThan(
          radius
        );
        const glacierCenter = { x: level.size / 2, y: level.size / 2 };
        expect(getDistance(entrance, glacierCenter, level.size)).toBeLessThan(
          getDistance(center, glacierCenter, level.size)
        );
      }
      expect(level.biomes[chief[POSITION].x][chief[POSITION].y]).toBe(
        "glacier"
      );
      expect(isImmersible(world, chief[POSITION])).toBe(false);

      const jettyGuard = assertIdentifierAndComponents(
        world,
        "fireJettyGuard",
        [POSITION]
      );
      const facing = getSequence(world, jettyGuard, "npc")!.args.memory
        .orientation;
      expect(
        [-1, 1].some((turn) =>
          isWalkable(
            world,
            combine(
              level.size,
              jettyGuard[POSITION],
              orientationPoints[rotateOrientation(facing, turn)]
            )
          )
        )
      ).toBe(true);
    });

    it("puts the igloo fence rocks on beach at the waterline and sand inland", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const chief = assertIdentifierAndComponents(world, "waterChief", [
        POSITION,
      ]);
      const rocks = level.cellPositions.rock.filter(
        (p) =>
          getDistance(p, chief[POSITION], level.size) < 20 &&
          level.biomes[p.x][p.y] === "glacier" &&
          level.objects[p.x][p.y]?.includes("rock")
      );
      expect(rocks.length).toBeGreaterThan(40);
      for (const p of rocks) {
        const neighbors = [-1, 0, 1].flatMap((dx) =>
          [-1, 0, 1].map((dy) =>
            getOverlappingCell(level.cells, p.x + dx, p.y + dy)
          )
        );
        expect(neighbors).not.toContain("water_deep");
        expect(level.cells[p.x][p.y]).toBe(
          neighbors.includes("water_shallow") ? "beach" : "sand"
        );
      }
    });

    it("uses the back row of tall Earth shops for the bed or the resident and station", () => {
      const { size } = world.metadata.gameEntity[LEVEL];
      for (const [npc, station] of [
        ["earthTrader", "earth_bench"],
        ["earthSmith", "earth_anvil"],
        ["earthDruid", "earth_kettle"],
      ]) {
        const resident = assertIdentifierAndComponents(world, npc, [POSITION]).POSITION;
        const work = assertIdentifierAndComponents(world, station, [POSITION]).POSITION;
        const id = getFragment(world, resident)!.FRAGMENT.structure;
        const center = world.assertByIdAndComponents(id, [POSITION]).POSITION;
        const back = combine(size, center, { x: 0, y: -1 });
        const tall = getFragment(world, combine(size, back, { x: 0, y: -1 }))?.FRAGMENT.structure === id;
        const hasBed = getCellEntities(world, tall ? back : center)
          .some(entity => entity.SPRITE?.id === bedCenter.id);
        expect(hasBed || getCellEntities(world, center)
          .some(entity => entity.SPRITE?.id === table.id)).toBe(true);
        const row = tall && !hasBed ? back : center;
        expect([resident, work]).toEqual(expect.arrayContaining([
          combine(size, row, { x: -2, y: 0 }),
          combine(size, row, { x: 2, y: 0 }),
        ]));
      }
    });

    it("keeps Earth Town compact and connects three furnished forts to Fire Haven", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const town = assertIdentifierAndComponents(world, "earth_town", ["SEQUENCABLE"]);
      const { topLeft, bottomRight } = getSequence(world, town, "npc")!.args.memory;
      expect(combine(level.size, topLeft, { x: 27, y: 17 })).toEqual(bottomRight);
      const chief = assertIdentifierAndComponents(world, "fireChief", [POSITION]).POSITION;
      expect(getFragment(world, chief)).toBeUndefined();
      expect(level.cellPositions.fountain.some(p => getDistance(p, chief, level.size, 1) < 3)).toBe(true);
      const structures = new Set<number>();
      const shapes = new Set<string>();
      for (const [npc, station] of [
        ["fireTrader", "fire_bench"], ["fireSmith", "fire_anvil"],
        ["fireDruid", "fire_kettle"],
      ] as const) {
        const resident = assertIdentifierAndComponents(world, npc, [POSITION]).POSITION;
        const id = getFragment(world, resident)!.FRAGMENT.structure;
        structures.add(id);
        const parts = world.getEntities(["FRAGMENT", POSITION])
          .filter(e => e.FRAGMENT.structure === id);
        const door = parts.find(part => part.LOCKABLE)!.POSITION;
        const outside = combine(level.size, door, { x: 0, y: 1 });
        expect(level.cells[outside.x][outside.y]).toBe("path");
        expect(isWalkable(world, combine(level.size, door, { x: 0, y: -1 }))).toBe(true);

        const view = world.assertByIdAndComponents(id, [POSITION]).POSITION;
        const point = (x: number, y: number) => combine(level.size, view, { x, y });
        const single = getFragment(world, point(0, -2))?.FRAGMENT.structure === id;
        const twin = getFragment(world, point(-3, -2))?.FRAGMENT.structure === id;
        shapes.add(single ? "one" : twin ? "two" : "normal");
        const contents = parts.flatMap(({ POSITION: p }) => level.objects[p.x][p.y] || []);
        expect(contents).not.toContain("woodChest");
        expect(contents.filter(cell => cell === "bed" || cell === "table")).toHaveLength(1);
        const work = assertIdentifierAndComponents(world, station, [POSITION]).POSITION;
        expect(getFragment(world, work)!.FRAGMENT.structure).toBe(id);
        if (single) {
          expect(resident).toEqual(point(0, -1));
          expect([point(-3, 0), point(3, 0)]).toContainEqual(work);
          continue;
        }
        if (twin) expect([resident, work]).toEqual(expect.arrayContaining([point(-3, -1), point(3, -1)]));
        const supplies = parts.filter(({ POSITION: p }) =>
          level.objects[p.x][p.y]?.some(cell => cell === "pot" || cell === "ironChest")
        );
        expect([2, 3]).toContain(supplies.length);
        for (const { POSITION: p } of supplies) {
          expect(p.y).toBe(point(0, twin ? 2 : 0).y);
          if (twin) expect(getDistance(p, door, level.size, 1, false)).toBeGreaterThan(1);
        }
      }
      expect(structures.size).toBe(3);
      expect(shapes).toEqual(new Set(["normal", "one", "two"]));
    });

    it("places the four water villagers in separate igloos with the workshop quests and bench plot", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const frames = world
        .getEntities([LOCKABLE, "FRAGMENT"])
        .filter((door) => door[LOCKABLE].type === "frame");
      const structures = new Set<number>();
      for (const name of ["waterTrader", "waterSmith", "waterDruid", "waterChief"] as const) {
        const npc = assertIdentifierAndComponents(world, name, [
          POSITION,
          "BELONGABLE",
        ]);
        expect(npc.BELONGABLE.faction).toBe("water");
        const part = getCellEntities(world, npc[POSITION]).find(
          (entity) => entity.FRAGMENT
        )!;
        const id = part.FRAGMENT!.structure;
        structures.add(id);
        expect(frames.filter((door) => door.FRAGMENT.structure === id)).toHaveLength(1);
        if (name === "waterChief") continue;
        const { cell, component } = waterWorkshops[name];
        const popup = npc.POPUP!;
        expect(popup.tabs).toEqual(["quest"]);
        expect(popup.focuses).toEqual([]);
        const station = popup.builds!.topLeft;
        expect(popup.builds).toEqual({ component, topLeft: station, bottomRight: station });
        const contents = getCellEntities(world, station);
        expect(contents.some(entity => entity.FRAGMENT?.structure === id)).toBe(true);
        expect(level.objects[station.x][station.y] ?? []).not.toContain(cell);
        expect(contents.some(entity => entity[component])).toBe(false);
        expect(contents.find(entity => entity.BUILDABLE)?.BUILDABLE?.cell).toBe(
          name === "waterTrader" ? "bench" : undefined
        );
      }
      expect(structures.size).toBe(4);
    });

    it("registers worm teleport destinations before visiting the cave", () => {
      const hero = assertHero(world);
      const origin = { ...hero[POSITION] };
      const level = world.metadata.gameEntity[LEVEL];
      for (const id of ["worm_bait", "worm_sign", "worm_room"]) {
        const destination = assertIdentifierAndComponents(world, id, [
          POSITION,
        ]);
        expect(
          level.initialized[destination[POSITION].x][destination[POSITION].y]
        ).toBe(true);
        expect(
          executeCommand(world, hero, { handler: "tp", args: [id] })
        ).toBeUndefined();
        expect(
          getDistance(
            hero[POSITION],
            destination[POSITION],
            level.size,
            1,
            false
          )
        ).toBeLessThanOrEqual(MAX_DROP_RADIUS);
        expect(isWalkable(world, hero[POSITION], hero)).toBe(true);
      }
      moveEntity(world, hero, origin);
    });

    it("places the Glacier portal behind the centered Diamond Key door", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const center = level.size / 2;
      const door = assertIdentifierAndComponents(world, "glacier_port", [POSITION, LOCKABLE]);
      const portal = assertIdentifierAndComponents(world, "glacier_portal", [POSITION, "WARPABLE"]);
      expect(door[LOCKABLE]).toMatchObject({ type: "frame", locked: true, material: "diamond" });
      expect(door[POSITION]).toEqual({ x: center, y: center + 1 });
      expect(level.cells[center - 2][center]).toBe("igloo_house_left");
      expect(portal[POSITION]).toEqual({ x: center + 1, y: center });
      expect(getIdentifiers(world,"giantBoss")).toHaveLength(0);
      expect(level.cells[center][center + 5]).toBe("rubble");
      const fires = pixelCircle({ x: center, y: center }, 5, 0.5, true).filter(
        ({ x, y }) => level.objects[x][y]?.includes("campfire")
      );
      expect(fires).toHaveLength(2);
      expect(fires).toEqual(expect.arrayContaining([-4, 4].map(dx => ({ x: center + dx, y: center }))));
      for (const point of fires)
        expect(getCellEntities(world, point).some(e => e.BURNABLE?.burning)).toBe(true);
    });

    it("splits glacier rock into separate mineable walls with iron and occasional gold", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const walls = new Set<number>();
      const samples = new Map<string, Position>();
      let iron = 0;
      let gold = 0;
      iterateMatrix(level.cells, (x, y, cell) => {
        if (level.biomes[x][y] !== "glacier") return;
        if (cell !== "mountain" && cell !== "iron" && cell !== "gold") return;
        walls.add(x * level.size + y);
        samples.set(cell, { x, y });
        if (cell === "mountain") return;
        if (cell === "iron") iron++;
        else gold++;
        for (let dx = -1; dx <= 1; dx++)
          for (let dy = -1; dy <= 1; dy++) {
            if (dx === 0 && dy === 0) continue;
            const neighbor = combine(level.size, { x, y }, { x: dx, y: dy });
            expect(level.cells[neighbor.x][neighbor.y]).toBe("mountain");
          }
      });

      const wallCount = walls.size;
      const groups: number[] = [];
      for (const first of walls) {
        const pending = [first];
        walls.delete(first);
        let count = 0;
        while (pending.length) {
          const cell = pending.pop()!;
          count++;
          const position = {
            x: Math.floor(cell / level.size),
            y: cell % level.size,
          };
          for (const offset of Object.values(orientationPoints)) {
            const { x, y } = combine(level.size, position, offset);
            const neighbor = x * level.size + y;
            if (walls.delete(neighbor)) pending.push(neighbor);
          }
        }
        groups.push(count);
      }
      expect(groups.length).toBeGreaterThan(1);
      expect(Math.max(...groups)).toBeLessThan(wallCount / 2);
      expect(iron).toBeGreaterThan(gold);

      for (const [resource, position] of samples) {
        initializeCell(world, position.x, position.y);
        expect(getCellEntities(world, position)).toContainEqual(
          expect.objectContaining({
            COLLIDABLE: {},
            HARVESTABLE: expect.objectContaining({ resource }),
          })
        );
      }
    });

    it("places defended gold chests in clearings on the glacier", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const camps = level.objects.flatMap((column, x) =>
        column.flatMap((objects, y) =>
          objects?.includes("bandit_camp") ? [{ x, y }] : []
        )
      );
      expect(camps).toHaveLength(6);
      for (const camp of camps) {
        initializeCell(world, camp.x, camp.y);
        const fire = getCellEntities(world, camp).find(
          (entity) => entity.BURNABLE?.burning
        );
        expect(fire).toBeDefined();
        const campId = world.getEntityId(fire!);
        const members = world
          .getEntities(["NPC", "POSITION", "BELONGABLE"])
          .filter((entity) => entity.BELONGABLE.group === campId);
        expect(members.length).toBeGreaterThanOrEqual(2);
        expect(members.length).toBeLessThanOrEqual(3);
        expect(new Set(members.map((member) => member.NPC.type)).size).toBe(
          members.length
        );
        for (const member of members) {
          expect(getDistance(camp, member.POSITION, level.size, 1)).toBe(1);
        }
        let chests = 0;
        let extras = 0;
        for (const dx of [-1, 0, 1]) {
          for (const dy of [-1, 0, 1]) {
            const { x, y } = combine(level.size, camp, { x: dx, y: dy });
            expect(level.biomes[x][y]).toBe("glacier");
            expect(level.cells[x][y]).toBe("air");
            const entities = getCellEntities(world, { x, y });
            expect(
              entities.some((entity) => entity.SPRITE?.id === grass.id)
            ).toBe(!!(dx || dy));
            if (dx && dy) {
              const containers = entities.filter((entity) => entity.INVENTORY);
              expect(containers.length).toBeLessThanOrEqual(1);
              extras += containers.filter((entity) =>
                (["box", "pot", "woodChest", "ironChest"] as const).some(
                  (type) =>
                    entity.SPRITE?.id === unitDefinitions[type].sprite.id
                )
              ).length;
              chests += containers.filter(
                (entity) =>
                  entity.SPRITE?.id === unitDefinitions.goldChest.sprite.id &&
                  entity.INVENTORY?.items.length
              ).length;
            }
          }
        }
        expect(chests).toBe(1);
        expect(extras).toBeLessThanOrEqual(2);
      }
    });

    it("places one walkable jetty cell in the cave's lower lake", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const cells: string[][] = level.cells;
      const x = cells.findIndex((column) => column.includes("worm_bait"));
      expect(x).toBeGreaterThanOrEqual(0);
      const centerY = normalize(cells[x].indexOf("worm_bait") + 4, level.size);
      expect(level.cells[x][centerY]).toBe("water_deep");
      expect(level.cells[x][normalize(centerY + 1, level.size)]).toBe(
        "water_shallow"
      );
      for (const offsetY of [2]) {
        const y = normalize(centerY + offsetY, level.size);
        expect(level.cells[x][y]).toBe("jetty_vertical");
        expect(level.objects[x][y]).toEqual([]);
        initializeCell(world, x, y);
        expect(isWalkable(world, { x, y })).toBe(true);
        expect(isImmersible(world, { x, y })).toBe(false);
        for (const offsetX of [-1, 1]) {
          expect(level.cells[normalize(x + offsetX, level.size)][y]).toBe(
            "water_shallow"
          );
        }
      }
      expect(["sand", "beach"]).toContain(
        level.cells[x][normalize(centerY + 3, level.size)]
      );
    });

    it("places the worm sign five cells south of the lake center", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const cells: string[][] = level.cells;
      const x = cells.findIndex((column) => column.includes("worm_bait"));
      const centerY = normalize(cells[x].indexOf("worm_bait") + 4, level.size);
      const signY = cells[x].indexOf("worm_sign");
      initializeCell(world, x, signY);
      const sign = assertIdentifierAndComponents(world, "worm_sign", [
        POSITION,
      ]);
      expect(sign[POSITION]).toEqual({
        x,
        y: normalize(centerY + 5, level.size),
      });
    });

    it("keeps ambient mobs and golems away from the worm cave edge while retaining island mobs", () => {
      const level = world.metadata.gameEntity[LEVEL];
      const cells: string[][] = level.cells;
      const x = cells.findIndex((column) => column.includes("worm_bait"));
      const center = {
        x,
        y: normalize(cells[x].indexOf("worm_bait") + 4, level.size),
      };
      const mobs = new Set([
        "golem",
        ...Object.values(islandNpcDistribution).flatMap((distribution) =>
          Object.keys(distribution)
        ),
      ]);
      const nearby = pixelCircle(
        center,
        wormRadius + 3,
        undefined,
        true
      ).flatMap((point) => {
        const px = normalize(point.x, level.size),
          py = normalize(point.y, level.size);
        return [level.cells[px][py], ...(level.objects[px][py] || [])].filter(
          (cell) => mobs.has(cell)
        );
      });
      expect(nearby).toEqual([]);
      expect(
        level.objects.some((column) =>
          column.some((objects) => objects?.some((cell) => mobs.has(cell)))
        )
      ).toBe(true);
    });

    it("connects the mainland waypoints and leads from Water Town to the Glacier portal", () => {
      const spawn = toMatrix(world, assertHero(world)[POSITION]);
      const matrix = getPlayableMatrix(world);

      const unreachable = waypoints.filter((identifier) => {
        const target = toMatrix(
          world,
          assertIdentifierAndComponents(world, identifier, [POSITION])[POSITION]
        );
        const path = findPath(
          matrix,
          spawn,
          target,
          true,
          true,
          centerQuadrant
        );
        return path.length === 0;
      });

      expect(unreachable).toEqual([]);

      const waterGate = world.metadata.gameEntity[LEVEL].cellPositions.palisade_door.find(
        p => world.metadata.gameEntity[LEVEL].biomes[p.x][p.y] === "glacier"
      )!;
      const door = assertIdentifierAndComponents(world, "glacier_port", [POSITION]);
      const approach = { x: door[POSITION].x, y: door[POSITION].y + 1 };
      expect(findPath(matrix, toMatrix(world, waterGate), toMatrix(world, approach), false, true).length)
        .toBeGreaterThan(0);
    });
  });
