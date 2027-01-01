import { createPopup, openPopup, shopAmount, shopDeals } from "./systems/popup";
import { moveEntity } from "./systems/map";
import { displayedStats } from "./systems/consume";
import { getSequence } from "./systems/sequence";
import { requestAction } from "./playerInput";
import { createActionPreviews } from "./actionPreviews";
import { createHost } from "./network/host";
import { createReplica } from "./network/replica";
import { getTab, getQuickSlot, getTabSelections, typeChat } from "./systems/popup";
import { getEntityGeneration } from "./systems/renderer";
import { getBumpMotion } from "./motion";
import { giveItems } from "../testing/harness";
import { createPopupControl, popupInput } from "./systems/popupInput";
import { sendHostCommand } from "../testing/hostCommands";

const setup = () => {
  const host = createHost();
  const id = host.join("reader");
  const actor = host.world.assertByIdAndComponents(id, ["PLAYER", "INVENTORY", "POSITION"]);
  giveItems(host.world, actor, [{ stackable: "apple", amount: 3 }]);
  actor.PLAYER.quickItems[1] = { stackable: "apple" };
  for (let frame = 0; frame < 20; frame++) host.step();
  const replica = createReplica();
  const { world } = replica;
  world.metadata.localPlayerId = id;
  world.metadata.network = { action: jest.fn(), move: jest.fn(), pause: jest.fn(), render: jest.fn() };
  replica.receive(host.frame("reader"));
  const hero = world.assertByIdAndComponents(id, ["PLAYER", "STATS"]);
  return { host, world, replica, hero, previews: createActionPreviews(world) };
};

it("draws the personal menu on the input frame and clears it on rejection", () => {
  const { replica, world, hero, previews } = setup();
  expect(previews.start({ kind: "stats" }, 1)).toBe(true);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["SEQUENCABLE"]);
  replica.render(16);
  const particle = getSequence(world, view, "popup")?.particles["popup-tab-0"];
  expect(world.getEntityById(particle)?.PARTICLE).toBeDefined();
  previews.outcome(1, null);
  replica.render(16);
  expect(world.getEntityById(particle)).toBeUndefined();
  expect(view.SEQUENCABLE_ACTIVE).toBeUndefined();
});

it("keeps a draft while opening and binds early confirmation to the real dialog", () => {
  const { host, replica, world, hero, previews } = setup();
  expect(previews.start({ kind: "chat" }, 1)).toBe(true);
  replica.render(34);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP", "SEQUENCABLE", "RENDERABLE"]);
  expect(getTab(world, view)).toBe("chat");
  typeChat(world, hero, [2, 3]);
  expect(previews.defer(popupInput(world, hero, { kind: "right" })!)).toBe(true);
  previews.beforeFrame();
  expect(hero.PLAYER.popup).toBeUndefined();
  expect(() => getEntityGeneration(world, view)).not.toThrow();
  host.step();
  replica.receive(host.frame("reader"));
  previews.applied(host.tick);
  expect(getTabSelections(world, view)).toEqual([2, 3]);
  sendHostCommand(host, "reader", { kind: "chat" });
  for (let frame = 0; frame < 20; frame++) host.step();
  previews.outcome(1, host.tick);
  previews.beforeFrame();
  replica.receive(host.frame("reader"));
  const [action] = previews.applied(host.tick)!;
  expect(action).toMatchObject({
    kind: "right", indices: [2, 3], target: { reference: view.SEQUENCABLE.states.popup!.reference },
  });
  expect(previews.applied(host.tick)).toBeUndefined();
});

it("discards rejected personal views and item previews without spending or healing", () => {
  const { world, hero, previews } = setup();
  expect(previews.start({ kind: "stats" }, 1)).toBe(true);
  previews.outcome(1, null);
  expect(hero.PLAYER.popup).toBeUndefined();
  const slot = () => getQuickSlot(world, hero, 1);
  hero.STATS.hp = hero.STATS.maxHp - 1;
  const hp = hero.STATS.hp;
  const item = slot().available!;
  const amount = item.ITEM.amount;
  const request = popupInput(world, hero, { kind: "use", index: 1 })!;
  expect(previews.start(request, 2)).toBe(true);
  expect(slot().amount).toBe(amount - 1);
  expect(item.ITEM.amount).toBe(amount);
  expect(hero.STATS.hp).toBe(hp);
  expect(displayedStats(hero, hero.STATS).hp).toBe(hp + 1);
  expect(getBumpMotion(hero)).toBeUndefined();
  previews.outcome(2, null);
  expect(slot().amount).toBe(amount);
  expect(getBumpMotion(hero)).toBeUndefined();
  expect(displayedStats(hero, hero.STATS).hp).toBe(hp);
  hero.STATS.hp = hero.STATS.maxHp;
  expect(previews.start(request, 3)).toBe(false);
});

it("keeps the quick grid local without predicting consumption for edits or drops", () => {
  const { world, hero, previews } = setup();
  previews.start({ kind: "use" }, 1);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
  hero.STATS.hp = hero.STATS.maxHp - 1;
  const click = (index: number, offset: number) =>
    popupInput(world, hero, { kind: "content", index, offset });
  expect(click(8, 6)).toMatchObject({ kind: "use", index: 0 });
  expect(click(10, 0)).toBeUndefined();
  const path = getTabSelections(world, view);
  path.push(0);
  expect(previews.start(click(0, 0)!, 2)).toBe(true);
  expect(getQuickSlot(world, hero, 1).item).toBeUndefined();
  expect(hero.PLAYER.quickItems[1]).toBeDefined();
  expect(displayedStats(hero, hero.STATS).hp).toBe(hero.STATS.hp);
  previews.outcome(2, null);
  expect(getQuickSlot(world, hero, 1).item).toBeDefined();
  path.pop();
  hero.PLAYER.quickItems[1] = { stackable: "apple", type: "drop" };
  expect(previews.start(click(0, 0)!, 3)).toBe(false);
  expect(popupInput(world, hero, { kind: "left" })).toBeUndefined();
  expect(getTab(world, view)).toBe("chat");
  expect(world.metadata.network!.action).not.toHaveBeenCalled();
});

it("restores the shortcut picker and its original binding if assignment fails", () => {
  const { world, hero, previews } = setup();
  previews.start({ kind: "use" }, 1);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
  popupInput(world, hero, { kind: "right" });
  popupInput(world, hero, { kind: "use", index: 4 });
  const pick = popupInput(world, hero, { kind: "right" })!;
  expect(previews.start(pick, 2)).toBe(true);
  expect(getTabSelections(world, view)).toEqual([]);
  expect(getQuickSlot(world, hero, 4).item).toMatchObject({ stackable: "apple" });
  expect(getQuickSlot(world, hero, 1).item).toBeUndefined();
  previews.outcome(2, null);
  expect(getTabSelections(world, view)).toEqual([0, 4]);
  expect(getQuickSlot(world, hero, 1).item).toMatchObject({ stackable: "apple" });
  expect(getQuickSlot(world, hero, 4).item).toBeUndefined();
});

it("closes a confirmed equipment choice immediately and restores the same row on rejection", () => {
  const { host, world, hero, previews, replica } = setup();
  const actor = host.world.assertByIdAndComponents(host.actorId("reader"), ["PLAYER", "INVENTORY", "POSITION"]);
  giveItems(host.world, actor, [{ weapon: "sword", material: "wood", amount: 1 }]);
  sendHostCommand(host, "reader", { kind: "equip" });
  for (let frame = 0; frame < 20; frame++) host.step();
  replica.receive(host.frame("reader"));
  const popup = hero.PLAYER.popup;
  const view = world.assertByIdAndComponents(popup, ["POPUP"]);
  const selection = popupInput(world, hero, { kind: "right" })!;
  expect(selection.target!.items[0]).toBeTruthy();
  expect(previews.start(selection, 2)).toBe(true);
  expect(hero.PLAYER.popup).toBeUndefined();
  previews.outcome(2, null);
  expect(hero.PLAYER.popup).toBe(popup);
  expect(view.POPUP.active).toBe(true);
  expect(getTab(world, view)).toBe("equip");
  expect(popupInput(world, hero, { kind: "right" })).toEqual(selection);
});

it("switches personal tabs and opens a command draft without sending keys", () => {
  const { world, hero, previews } = setup();
  previews.start({ kind: "stats" }, 1);
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
  requestAction(world, hero, { kind: "gear" });
  expect(getTab(world, view)).toBe("gear");
  requestAction(world, hero, { kind: "stats" });
  expect(getTab(world, view)).toBe("stats");
  requestAction(world, hero, { kind: "chat", index: 2, tab: 0, offset: 0 });
  expect(getTabSelections(world, view)).toEqual([2]);
  expect(world.metadata.network!.action).not.toHaveBeenCalled();
  requestAction(world, hero, { kind: "right" });
  expect(world.metadata.network!.action).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "right", indices: [2] })
  );
});

it("previews the price and last stock without spending anything on a refused trade", () => {
  const { host, world, replica, hero, previews } = setup();
  const server = host.world;
  const actor = server.assertByIdAndComponents(host.actorId("reader"), ["PLAYER", "ACTIONABLE", "POSITION"]);
  const shop = server.getEntities(["POPUP", "POSITION"]).find(e => e.POPUP.tabs.includes("info"))!;
  moveEntity(server, shop, { x: 1, y: 0 });
  createPopup(server, shop, {
    tabs: ["buy", "sell"],
    deals: [{ stock: 1, item: { stackable: "coin", amount: 1 }, prices: [{ stackable: "apple", amount: 2 }] }],
  });
  openPopup(server, actor, shop);
  host.step();
  replica.receive(host.frame("reader"));
  const view = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
  const apple = world.assertByIdAndComponents(hero.INVENTORY!.items[0], ["ITEM"]);
  expect(previews.start(popupInput(world, hero, { kind: "right" })!, 1)).toBe(true);
  expect(getSequence(world, hero, "message")).toBeUndefined();
  expect(shopDeals(hero, view)[0].stock).toBe(0);
  expect(previews.start(popupInput(world, hero, { kind: "right" })!, 2)).toBe(false);
  expect(shopAmount(world, hero, apple)).toBe(1);
  expect(apple.ITEM.amount).toBe(3);
  expect(view.POPUP.deals[0].stock).toBe(1);
  previews.outcome(1, null);
  expect(shopAmount(world, hero, apple)).toBe(3);
  expect(shopDeals(hero, view)[0].stock).toBe(1);
  expect(getSequence(world, hero, "message")).toBeUndefined();
});

it("adopts a cached shop only for the matching private view and keeps its selected row", () => {
  const { host, world, replica, hero, previews } = setup();
  const server = host.world;
  const actor = server.assertByIdAndComponents(host.actorId("reader"), ["PLAYER", "ACTIONABLE", "POSITION"]);
  const shop = server.getEntities(["POPUP", "POSITION"]).find(e => e.POPUP.tabs.includes("info"))!;
  moveEntity(server, shop, { x: 1, y: 0 });
  createPopup(server, shop, {
    tabs: ["buy"],
    deals: [1, 2, 3].map(stock => ({
      stock, item: { stackable: "stick", amount: 1 }, prices: [{ stackable: "coin", amount: 1 }],
    })),
  });
  host.step();
  actor.ACTIONABLE.popup = server.getEntityId(shop);
  replica.receive(host.frame("reader"));
  const source = world.assertByIdAndComponents(actor.ACTIONABLE.popup, ["POPUP"]);
  expect(previews.start({ kind: "interact" }, 1)).toBe(true);
  replica.render(100);
  expect(hero.PLAYER.popup).toBe(actor.ACTIONABLE.popup);
  previews.outcome(1, null);
  expect(hero.PLAYER.popup).toBeUndefined();
  expect(source.POPUP.active).toBe(false);
  replica.render(30);
  expect(previews.start({ kind: "interact" }, 2)).toBe(true);
  replica.render(150);
  const drawn = getSequence(world, source, "popup");
  expect(drawn?.elapsed).toBe(150);
  const control = createPopupControl(world);
  expect(previews.defer(popupInput(world, hero, { kind: "right" })!)).toBe(true);
  control.move("down");
  control.render(34);
  expect(previews.defer(popupInput(world, hero, { kind: "right" })!)).toBe(true);
  expect(previews.pending).toBe(2);
  openPopup(server, actor, shop);
  host.step();
  previews.outcome(2, host.tick);
  previews.beforeFrame();
  replica.receive(host.frame("reader"));
  const commands = previews.applied(host.tick)!;
  expect(previews.pending).toBe(0);
  replica.render(34);
  const reader = world.assertByIdAndComponents(hero.PLAYER.popup, ["POPUP"]);
  expect(reader).not.toBe(source);
  expect(commands.map(command => command.target)).toMatchObject([
    { popup: actor.PLAYER.popup, row: 0 },
    { popup: actor.PLAYER.popup, row: 1 },
  ]);
  expect(reader.POPUP.verticalIndezes[0]).toBe(1);
  expect(getSequence(world, reader, "popup")).toBe(drawn);
  expect(drawn?.elapsed).toBe(184);
  control.render(175);
  expect(reader.POPUP.verticalIndezes[0]).toBe(2);
});

it("hides a closing dialog immediately and restores it on refusal", () => {
  const { host, world, replica, hero, previews } = setup();
  sendHostCommand(host, "reader", { kind: "stats" });
  for (let frame = 0; frame < 20; frame++) host.step();
  replica.receive(host.frame("reader"));
  const id = hero.PLAYER.popup;
  const view = world.assertByIdAndComponents(id, ["POPUP"]);
  const action = popupInput(world, hero, { kind: "close" })!;
  expect(previews.start(action, 1)).toBe(true);
  expect(hero.PLAYER.popup).toBeUndefined();
  expect(view.POPUP.active).toBe(false);
  previews.beforeFrame();
  host.step();
  replica.receive(host.frame("reader"));
  previews.applied(host.tick);
  expect(hero.PLAYER.popup).toBeUndefined();
  previews.outcome(1, null);
  expect(hero.PLAYER.popup).toBe(id);
  expect(view.POPUP.active).toBe(true);
});
