import { getTab, getVerticalIndex, openPopup } from "../../engine/systems/popup";
import { createHost } from "../../engine/network/host";
import { createReplica } from "../../engine/network/replica";
import { createSnapshot } from "../../engine/snapshot";
import { createTerminalInput } from "./input";
import { giveItems } from "../../testing/harness";

it("routes movement and dialog actions to the owned player without changing confirmed entities", () => {
  const host = createHost();
  host.join("first");
  const id = host.join("second");
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.install(host.frame("second"));
  const move = jest.fn(),
    action = jest.fn();
  replica.world.metadata.network = {
    move,
    action,
    pause: jest.fn(),
    render: jest.fn(),
  };
  const before = createSnapshot(replica.world);
  const input = createTerminalInput(replica.world);
  input.press({ name: "right" });
  input.stop();
  input.press({ name: "return" });
  expect(move.mock.calls).toEqual([[["right"]], [[]]]);
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "chat" })
  );
  expect(createSnapshot(replica.world)).toEqual(before);
});

it("zooms the local Map once per terminal keypress", () => {
  const host = createHost();
  const id = host.join("MapReader");
  for (let frame = 0; frame < 80; frame++) host.step();
  const player = host.world.assertByIdAndComponents(id, ["PLAYER", "POSITION", "INVENTORY"]);
  giveItems(host.world, player, [{ accessory: "map", material: "gold", amount: 1 }]);
  const popup = host.world.getEntities(["POPUP"]).find((entity) => entity.POPUP.tabs.includes("map"))!;
  openPopup(host.world, player, popup, true);
  const { POPUP: active } = host.world.assertByIdAndComponents(player.PLAYER.popup, ["POPUP"]);
  active.horizontalIndex = active.tabs.indexOf("map");
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.install(host.frame("MapReader"));
  const view = replica.world.assertByIdAndComponents(player.PLAYER.popup, ["POPUP"]);
  expect(getTab(replica.world, view)).toBe("map");
  const move = jest.fn(), action = jest.fn();
  replica.world.metadata.network = { move, action, pause: jest.fn(), render: jest.fn() };
  const input = createTerminalInput(replica.world);
  input.press({ name: "down" });
  input.press({ name: "down", repeat: true });
  input.release("down");
  expect(getVerticalIndex(replica.world, view)).toBe(1);
  input.press({ name: "down" });
  input.release("down");
  expect(getVerticalIndex(replica.world, view)).toBe(2);
  expect(action).not.toHaveBeenCalled();
  expect(move).not.toHaveBeenCalled();
  input.stop();
});

it("keeps the name draft local and sends one bounded confirmation", () => {
  const host = createHost();
  const id = host.join("name");
  host.requestUsername("name");
  for (let frame = 0; frame < 30; frame++) host.step();
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.install(host.frame("name"));
  const action = jest.fn();
  replica.world.metadata.network = {
    move: jest.fn(),
    action,
    pause: jest.fn(),
    render: jest.fn(),
  };
  const input = createTerminalInput(replica.world);
  for (const char of "TerminalPlayerName")
    input.press({ name: char.toLowerCase(), sequence: char });
  expect(action).not.toHaveBeenCalled();
  input.press({ name: "return" });
  expect(action).toHaveBeenCalledTimes(1);
  expect(action.mock.calls[0][0]).toMatchObject({ kind: "right", indices: expect.any(Array) });
  expect(action.mock.calls[0][0].indices).toHaveLength(16);
  input.stop();
});

it("leaves the server locally from its connection dialog", () => {
  const host = createHost();
  const id = host.join("player");
  const source = host.world
    .getEntities(["POPUP"])
    .find((entity) => entity.POPUP.tabs.includes("server"))!;
  openPopup(host.world, host.world.getEntityById(id)!, source);
  host.step();
  const replica = createReplica();
  replica.world.metadata.localPlayerId = id;
  replica.install(host.frame("player"));
  const action = jest.fn();
  const leave = jest.fn();
  replica.world.metadata.leaveServer = leave;
  replica.world.metadata.network = {
    move: jest.fn(),
    action,
    pause: jest.fn(),
    render: jest.fn(),
  };
  const input = createTerminalInput(replica.world);
  input.press({ name: "backspace" });
  expect(leave).toHaveBeenCalledTimes(1);
  expect(action).not.toHaveBeenCalled();
  input.stop();
});
