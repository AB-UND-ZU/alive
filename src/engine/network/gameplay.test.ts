import {
  assertHero,
  createAreaWorld,
  giveItems,
  step,
  advance,
  trigger,
  GivenItem,
  countItems,
} from "../../testing/harness";
import { getMotion, sampleMotion } from "../motion";
import { getSequence } from "../systems/sequence";
import { createHero } from "../systems/fate";
import { registerEntity, moveEntity } from "../systems/map";
import { ensurePlayerInterface } from "../../bindings/interface";
import { createPlayerInput } from "../actorInput";
import { createReplica } from "./replica";
import { createSnapshot } from "../snapshot";
import { selectNetworkView } from "./interest";
import { PLAYER } from "../components/player";
import { POSITION } from "../components/position";
import { STATS } from "../components/stats";
import { NPC } from "../components/npc";
import { ORIENTABLE } from "../components/orientable";

const attacks: GivenItem[] = [
  { spell: "beam", material: "wood", amount: 1 },
  { spell: "wave", material: "wood", amount: 1 },
  { weapon: "wand", skill: "wand", material: "wood", amount: 1 },
  { weapon: "spear", skill: "spear", material: "wood", amount: 1 },
  { skill: "slash", material: "iron", amount: 10 },
  { skill: "bow", material: "iron", amount: 1 },
];

it.each(attacks)(
  "preserves damage and costs for $spell $skill with one to three connected players",
  (item) => {
    const outcomes = [0, 1, 2, 3].map((count) => {
      const world = createAreaWorld(
        "|                |\n| ♀D             |\n|                |",
        {
          size: 40,
          legend: { D: "dummy" },
        }
      );
      if (count) world.metadata.warpPlayer = () => {};
      let hero = world.assertComponents(assertHero(world), [
        PLAYER,
        POSITION,
        STATS,
        ORIENTABLE,
        "INVENTORY",
      ]);
      for (let index = 1; index < count; index++) {
        const teammate = createHero(world, hero);
        registerEntity(world, teammate);
        teammate[PLAYER].interface = undefined;
        ensurePlayerInterface(world, teammate);
        moveEntity(world, hero, { x: 20 + index, y: 20 });
        hero = world.assertComponents(teammate, [
          PLAYER,
          POSITION,
          STATS,
          ORIENTABLE,
          "INVENTORY",
        ]);
        moveEntity(world, hero, { x: 1, y: 1 });
      }
      giveItems(world, hero, [
        ...(item.skill === "slash"
          ? [{ weapon: "sword", material: "iron", amount: 1 } as const]
          : []),
        item,
        { stackable: "arrow", amount: 20 },
        { stackable: "charge", amount: 20 },
      ]);
      advance(world, 1000);
      hero[STATS].maxMp = 20;
      hero[STATS].mp = 20;
      hero[ORIENTABLE].facing = "right";
      const target = world
        .getEntities([NPC, STATS])
        .find((entity) => entity[NPC].type === "dummy")!;
      const hp = target[STATS].hp;
      const kind = item.spell ? "spell" : "skill";
      const input = createPlayerInput(world, world.getEntityId(hero));
      if (count) input.enqueueCommand({ kind }, 0, Infinity, () => {});
      else trigger(world, kind);
      world.metadata.headless = count > 0;
      const replica = createReplica();
      replica.world.metadata.localPlayerId = world.getEntityId(hero);
      for (let frame = 0; frame < 150; frame++) {
        if (count) input.onUpdate();
        step(world);
        // Uneven delivery and a brief stall must not replay gameplay on clients.
        if (frame % 3 === 0 && (frame < 30 || frame > 45))
          replica.receive({
            sequence: frame,
            serverTime: world.metadata.elapsed,
            snapshot: createSnapshot(world, selectNetworkView(world, world.getEntityId(hero))),
          });
        replica.render(1000 / 30);
      }
      replica.receive({
        sequence: 151,
        serverTime: world.metadata.elapsed,
        snapshot: createSnapshot(world, selectNetworkView(world, world.getEntityId(hero))),
      });
      expect(
        replica.world.assertByIdAndComponents(world.getEntityId(target), [
          STATS,
        ])[STATS]
      ).toEqual(target[STATS]);
      expect(
        replica.world.assertByIdAndComponents(world.getEntityId(hero), [
          STATS,
          POSITION,
        ])[STATS]
      ).toEqual(hero[STATS]);
      return {
        damage: hp - target[STATS].hp,
        mana: hero[STATS].mp,
        charges: countItems(world, hero, { stackable: "charge" }),
        arrows: countItems(world, hero, { stackable: "arrow" }),
      };
    });
    expect(outcomes[0].damage).toBeGreaterThan(0);
    expect(outcomes.slice(1)).toEqual([outcomes[0], outcomes[0], outcomes[0]]);
  }
);

it.each(["slash", "spear", "beam", "wave", "wand", "blast"] as const)(
  "animates %s between packets without creating or removing hit areas on the client",
  attack => {
    const world = createAreaWorld("| ♀          |", { size: 40 });
    const hero = world.assertComponents(assertHero(world), [PLAYER, STATS, ORIENTABLE]);
    world.metadata.headless = true;
    const item: GivenItem = attack === "blast" ? { spell: "blast", material: "iron", amount: 1 } : attacks.find(item => item.spell === attack || item.skill === attack)!;
    giveItems(world, hero, [
      ...(attack === "slash" ? [{ weapon: "sword", material: "iron", amount: 1 } as const] : []),
      item,
      { stackable: "charge", amount: 20 },
    ]);
    advance(world, 1000);
    hero.STATS.mp = hero.STATS.maxMp = 20;
    hero.ORIENTABLE.facing = "right";
    trigger(world, item.spell ? "spell" : "skill");
    const slot = attack === "wand" ? "aura" : item.spell ? "spell" : "slash";
    const casting = () => world.getEntities(["SEQUENCABLE"])
      .find(entity => entity.SEQUENCABLE.states[slot]);
    for (let frame = 0; frame < 15 && !casting(); frame++) step(world);
    const spell = casting()!;
    step(world);
    expect(spell.SEQUENCABLE.states[slot]?.particles).toEqual({});
    const replica = createReplica();
    const view = replica.world;
    const id = world.getEntityId(hero);
    view.metadata.localPlayerId = id;
    replica.receive({
      sequence: 1,
      serverTime: world.metadata.elapsed,
      snapshot: createSnapshot(world, selectNetworkView(world, id)),
    });
    const local = view.assertByIdAndComponents(world.getEntityId(spell), ["SEQUENCABLE"]);
    expect(local.SEQUENCABLE.states[slot]?.particles).toEqual({});
    const areas = () => view.getEntities(["EXERTABLE"]).map(e => view.getEntityId(e));
    const before = areas();
    const confirmed = JSON.stringify(local.SEQUENCABLE);
    const poses = new Set<string>();
    for (let frame = 0; frame < 24; frame++) {
      replica.render(33);
      const particles = Object.values(getSequence(view, local, slot)!.particles);
      expect(particles.every(key => key < 0)).toBe(true);
      poses.add(particles.map(key => {
        const motion = getMotion(view.assertById(key));
        return motion ? sampleMotion(motion, view.metadata.renderTime).x : key;
      }).join());
      expect(JSON.stringify(local.SEQUENCABLE)).toBe(confirmed);
      expect(areas()).toEqual(before);
    }
    expect(poses.size).toBeGreaterThanOrEqual(attack === "slash" ? 8 : 2);
  }
);
