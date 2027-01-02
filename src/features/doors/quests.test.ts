import {
  act,
  advanceUntil,
  countItems,
  findEntityAt,
  findInArea,
  giveItems,
  step,
  trigger,
} from "../../testing/harness";
import { detailsHeight, frameHeight, frameWidth } from "../../game/assets/utils";
import { popupCenter } from "../../game/assets/sprites";
import { createFrameClock } from "../../renderers/interface/clock";
import { playedSounds } from "../../testing/env";
import { World } from "../../engine";
import { ACTIONABLE } from "../../engine/components/actionable";
import { NPC } from "../../engine/components/npc";
import { PLAYER } from "../../engine/components/player";
import { Popup, POPUP } from "../../engine/components/popup";
import { STATS } from "../../engine/components/stats";
import { createSign } from "../../bindings/creation";
import { createPopup } from "../../engine/systems/popup";
import { getSequence } from "../../engine/systems/sequence";
import { setIdentifier } from "../../engine/utils";
import { getMessages, getPrompt, interact, setup } from "./helpers";

// ♀ hero, Q quest giver, ◀ prism as quest target
const area = `
|           |
|  ♀Q   ◀   |
|           |
`;

const reward = { consume: "key", material: "iron", amount: 1 } as const;

const setupQuest = (quest: Partial<Popup>) => {
  const { world, hero } = setup(area);
  const giver = createSign(world, findInArea(area, "Q"), []);
  createPopup(world, giver, { tabs: ["quest"], lines: [[]], ...quest });
  step(world, 5);
  return { world, hero, giver };
};

const press = (world: World, action: "right" | "down" | "close") => {
  trigger(world, action);
  step(world, 10);
};

const getPrism = (world: World) =>
  findEntityAt(world, findInArea(area, "◀"), [NPC, STATS])!;

const sound = jest.requireMock<typeof import("../../game/sound")>("../../game/sound");

describe("quests", () => {
  it("reveals the quest marker as soon as it finishes rising", () => {
    const nearby = `
|           |
|  ♀  Q     |
|           |
`;
    const { world } = setup(nearby);
    const giver = createSign(world, findInArea(nearby, "Q"), []);
    createPopup(world, giver, { tabs: ["quest"], lines: [[]] });
    world.update(0);
    const hint = getSequence(world, giver, "discovery")!;
    const marker = world.assertByIdAndComponents(hint.particles.discovery, ["SPRITE"]);
    const clock = createFrameClock(world);
    clock.advance(199);
    expect(marker.SPRITE.id).not.toBe(hint.args.idle.id);
    clock.advance(1);
    expect(marker.SPRITE.id).toBe(hint.args.idle.id);
  });

  it("refuses an unfinished quest", () => {
    const { world, hero, giver } = setupQuest({
      targets: [{ unit: "prism", amount: 1 }],
      deals: [{ item: reward, stock: 1, prices: [] }],
    });

    expect(getPrompt(world, giver)).toBe("QUEST");
    interact(world, 30);
    press(world, "right");

    expect(playedSounds).toContain("deny");
    expect(getMessages(world, hero)).toEqual(["Not completed!"]);
    expect(countItems(world, hero, { consume: "key" })).toBe(0);
  });

  it("guides the hero to the quest target", () => {
    const { world, hero } = setupQuest({
      targets: [{ unit: "prism", amount: 1 }],
      focuses: [{ identifier: "target", highlight: "enemy" }],
      deals: [{ item: reward, stock: 1, prices: [] }],
    });
    setIdentifier(world, getPrism(world), "target");

    interact(world, 30);
    press(world, "right");

    expect(hero[PLAYER].popup).toBeUndefined();
    expect(getSequence(world, hero, "quest")?.name).toBe("waypointQuest");
  });

  it("rewards the hero after defeating the target", () => {
    const { world, hero, giver } = setupQuest({
      targets: [{ unit: "prism", amount: 1 }],
      deals: [{ item: reward, stock: 1, prices: [] }],
    });

    getPrism(world)[STATS].hp = 0;
    advanceUntil(world, () => hero[PLAYER].defeatedUnits.prism === 1, 5000);
    interact(world, 30);
    press(world, "right");

    expect(countItems(world, hero, reward)).toBe(1);
    expect(playedSounds).toContain("confirm");

    press(world, "close");
    expect(giver).not.toHaveProperty(POPUP);
    expect(hero[ACTIONABLE].popup).toBeUndefined();
  });

  it("draws the whole reward divider when the choices open before the frame finishes", () => {
    const { world, giver } = setupQuest({
      choices: [
        { stackable: "arrow", amount: 3 },
        { stackable: "charge", amount: 3 },
      ],
    });
    act(world, "interact");
    act(world, "right");
    expect(giver.POPUP?.selections[0]).toHaveLength(1);

    const popup = getSequence(world, giver, "popup")!;
    const row = frameHeight - detailsHeight - 3;
    for (let column = 0; column < frameWidth - 2; column += 1) {
      const cell = world.assertByIdAndComponents(
        popup.particles[`popup-content-${row}-${column}`],
        ["SPRITE"]
      );
      expect(cell.SPRITE.id).toBe(popupCenter.id);
    }
  });

  it("trades delivered items for a chosen reward", () => {
    const { world, hero, giver } = setupQuest({
      deals: [
        {
          item: reward,
          stock: 1,
          prices: [{ stackable: "resource", material: "wood", amount: 2 }],
        },
      ],
      choices: [
        { stackable: "arrow", amount: 3 },
        { stackable: "charge", amount: 3 },
      ],
    });
    giveItems(world, hero, [
      { stackable: "resource", material: "wood", amount: 3 },
    ]);
    step(world, 5);

    interact(world, 30);
    press(world, "right");
    press(world, "down");
    const playback = jest.spyOn(sound, "play");
    press(world, "right");
    const delays = playback.mock.calls
      .filter(([, , name]) => name === "pickup")
      .map(([, , , options]) => options?.delay);
    playback.mockRestore();

    expect(delays).toHaveLength(2);
    expect(delays[1]! - delays[0]!).toBeGreaterThanOrEqual(250);
    const messages = getSequence(world, hero, "message")!.args.messages;
    expect(messages[1].delay - messages[0].delay).toBe(delays[1]! - delays[0]!);
    expect(countItems(world, hero, { stackable: "charge" })).toBe(3);
    expect(countItems(world, hero, { stackable: "arrow" })).toBe(0);
    expect(countItems(world, hero, reward)).toBe(1);
    expect(countItems(world, hero, { stackable: "resource" })).toBe(1);
    expect(getMessages(world, hero)).toEqual(["3x Charge", "1x Key"]);

    press(world, "close");
    expect(giver).not.toHaveProperty(POPUP);
  });

  it("refuses a delivery quest without the items", () => {
    const { world, hero } = setupQuest({
      deals: [
        {
          item: reward,
          stock: 1,
          prices: [{ stackable: "resource", material: "wood", amount: 2 }],
        },
      ],
    });
    giveItems(world, hero, [
      { stackable: "resource", material: "wood", amount: 1 },
    ]);

    interact(world, 30);
    press(world, "right");

    expect(getMessages(world, hero)).toEqual(["Not completed!"]);
    expect(countItems(world, hero, { stackable: "resource" })).toBe(1);
  });
});
