import { assertHero, createAreaWorld, FRAME, giveItems, step } from "../../testing/harness";
import { connectLocal } from "../protocol/memory";
import { requestAction } from "../playerInput";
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
