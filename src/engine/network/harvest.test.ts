import { assertHero, createAreaWorld, FRAME, giveItems, step } from "../../testing/harness";
import { connectLocal } from "../protocol/memory";
import { createGrowthPrediction } from "./harvest";
import { presentationSprites } from "../presentation";
import { requestAction } from "../playerInput";
import { plantSeed } from "../systems/harvest";
import { moveEntity } from "../systems/map";
import { getSequence } from "../systems/sequence";

it.each([["axe", "#"], ["pickaxe", "█"]] as const)(
  "matches three %s impacts on the native clock and stops at depletion",
  (tool, cell) => {
    const host = createAreaWorld(`|       |
| ♀${cell}    |
|       |`, { size: 32 });
    const hero = assertHero(host);
    giveItems(host, hero, [
      { weapon: "sword", material: "wood", amount: 1 },
      { tool, material: "iron", amount: 1 },
    ]);
    step(host, 64);
    const outcomes: string[] = [];
    const client = connectLocal(host, (_, data) => {
      const message = JSON.parse(data);
      if (message.type === "outcome") outcomes.push(message.status);
    });
    client.render(0);
    const actor = client.world.assertById(host.getEntityId(hero));
    requestAction(client.world, actor, { kind: "skill" });
    const impacts: number[] = [];
    let scratching = false;
    for (let frame = 1; frame <= 51; frame++) {
      if (frame === 15) client.move(["right"]);
      client.render(FRAME);
      const particles = getSequence(client.world, actor, "condition")?.particles;
      expect(particles?.tool).toBeDefined();
      const hit = !!particles?.["scratch-0"];
      if (hit && !scratching) impacts.push(frame);
      scratching = hit;
    }
    expect(impacts).toEqual([22, 31, 40]);
    expect(outcomes.slice(0, 4)).toEqual(Array(4).fill("applied"));
  }
);

it("previews the scheduled sapling without advancing the farm", () => {
  const host = createAreaWorld("|       |\n| ♀☼    |\n|       |", { size: 32 });
  const soil = host.getEntities(["FARMABLE", "POSITION"])[0];
  const hero = assertHero(host);
  moveEntity(host, hero, soil.POSITION);
  giveItems(host, hero, [{ stackable: "berry", amount: 1 }]);
  const seed = host.getEntities(["ITEM"]).find(item => item.ITEM.stackable === "berry")!;
  plantSeed(host, hero, seed);
  step(host, 15);
  const sprout = host.assertById(soil.FARMABLE.sapling!);
  const next = soil.FARMABLE.nextGeneration!;
  const predict = createGrowthPrediction(host);
  predict(next - 1);
  expect(presentationSprites.has(sprout)).toBe(false);
  predict(next);
  expect(presentationSprites.get(sprout)?.id).toBe("sapling2");
  expect(soil.FARMABLE.progress).toBe(0);
  predict(-1);
  expect(presentationSprites.has(sprout)).toBe(false);
});
