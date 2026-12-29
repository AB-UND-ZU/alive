import { act, render } from "@testing-library/react";
import World from ".";
import { useWorld, WorldContext } from "../../bindings/hooks";
import { connectServer } from "../../engine/network/client";
import { createAreaWorld, createTestWorld } from "../../testing/harness";
import { createReplica } from "../../engine/network/replica";
import { createSnapshot } from "../../engine/snapshot";
import { storeGame, loadSaveSummaries } from "../../game/saves/storage";

jest.mock("../../engine/network/client", () => ({
  ...jest.requireActual("../../engine/network/client"),
  connectServer: jest.fn(),
}));
jest.mock("../../game/saves/storage", () => ({
  ...jest.requireActual("../../game/saves/storage"),
  storeGame: jest.fn(),
  loadSaveSummaries: jest.fn().mockResolvedValue([]),
}));

it("pauses only its own server connection, avoids local game saves and returns to the local menu", () => {
  jest.mocked(loadSaveSummaries).mockResolvedValue(undefined);
  const local = createAreaWorld("|     |\n| ♀   |\n|     |");
  const replica = createReplica();
  replica.receive({
    sequence: 1,
    serverTime: 0,
    snapshot: createSnapshot(local),
  });
  const connection = {
    world: replica.world,
    loading: undefined as typeof local.metadata.gameEntity.LEVEL.name | undefined,
    move: jest.fn(),
    action: jest.fn(),
    render: jest.fn(),
    pause: jest.fn(),
    reconnect: jest.fn(),
    close: jest.fn(),
  };
  replica.world.metadata.network = connection;
  jest.mocked(connectServer).mockReturnValue(connection);
  let context: WorldContext;
  function Probe() {
    context = useWorld();
    return null;
  }
  const storage = {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  };
  const view = render(
    <World createInitialWorld={() => local} persistent serverStorage={storage}>
      <Probe />
    </World>
  );
  act(() => context.joinServer!("host:3001"));
  const failed = jest.mocked(connectServer).mock.calls[0][1]!;
  act(() => failed.onStatus!("reconnecting"));
  act(() => local.metadata.eraseServer("host:3001"));
  act(() => failed.onReady!(replica.world));
  expect(context!.ecs).toBe(local);
  expect(connection.close).toHaveBeenCalledTimes(1);
  connection.close.mockClear();
  act(() => context.joinServer!("host:3001"));
  const canceled = jest.mocked(connectServer).mock.calls[1][1]!;
  act(() => canceled.onStatus!("reconnecting"));
  act(() => local.metadata.cancelServerJoin());
  expect(connection.close).toHaveBeenCalledTimes(1);
  act(() => canceled.onReady!(replica.world));
  expect(context!.ecs).toBe(local);
  connection.close.mockClear();
  act(() => context.joinServer!("host:3001"));
  const options = jest.mocked(connectServer).mock.calls[2][1]!;
  expect(options.storage).toBe(storage);
  act(() => options.onStatus!("reconnecting"));
  expect(local.metadata.serverError).toBe("Join failed!");
  expect(connection.pause).not.toHaveBeenCalled();
  act(() => {
    options.onStatus!("connected");
    options.onReady!(replica.world);
  });
  expect(context!.ecs).toBe(replica.world);
  expect(replica.world.metadata.serverAddress).toBe("ws://host:3001/");
  expect(context!.paused).toBe(false);
  const transfer = (level?: typeof connection.loading) => act(() => {
    connection.loading = level;
    for (const listener of Object.values(replica.world.metadata.listeners)) listener();
  });
  transfer("LEVEL_TUTORIAL");
  expect(context!.suspended).toBe(true);
  expect(connection.pause).not.toHaveBeenCalled();
  transfer();
  expect(context!.suspended).toBe(false);
  act(() => context.setPaused(true));
  expect(connection.pause).toHaveBeenLastCalledWith(true);
  act(() => context.saveGame());
  expect(storeGame).not.toHaveBeenCalled();
  // Terminal startup runs when the world or its pause handler changes.
  act(() => local.metadata.cancelServerJoin());
  expect(connection.close).not.toHaveBeenCalled();
  const resume = context!.setPaused;
  for (const status of ["reconnecting", "rejected"] as const) {
    act(() => options.onStatus!(status));
    act(() => resume((paused) => !paused));
    expect(context!.paused).toBe(true);
    expect(connection.pause).toHaveBeenLastCalledWith(true);
  }
  act(() => options.onStatus!("connected"));
  expect(context!.paused).toBe(true);
  act(() => context.setPaused(false));
  expect(connection.pause).toHaveBeenLastCalledWith(false);
  act(() => options.onStatus!("reconnecting"));
  act(() => context.openMenu());
  expect(context!.paused).toBe(false);
  expect(connection.close).toHaveBeenCalledTimes(1);
  const menu = context!.ecs;
  expect(menu).not.toBe(replica.world);
  act(() => options.onReady!(replica.world));
  expect(context!.ecs).toBe(menu);
  view.unmount();
});

it("keeps a pause requested during the handshake until the player resumes", () => {
  const local = createTestWorld();
  const replica = createReplica();
  replica.receive({ sequence: 1, serverTime: 0, snapshot: createSnapshot(local) });
  const remote = replica.world;
  const pause = jest.fn();
  remote.metadata.network = { render: jest.fn(), move: jest.fn(), action: jest.fn(), pause };
  let context: WorldContext;
  function Probe() {
    context = useWorld();
    return null;
  }
  render(
    <World createInitialWorld={() => local} persistent>
      <Probe />
    </World>
  );
  act(() => context.setPaused(false));
  act(() => context.joinServer!("host:3001"));
  const options = jest.mocked(connectServer).mock.calls.at(-1)![1]!;
  act(() => context.setPaused(true, true));
  act(() => {
    options.onStatus!("connected");
    options.onReady!(remote);
  });
  expect(context!.paused).toBe(true);
  expect(pause).toHaveBeenLastCalledWith(true);
  act(() => context.setPaused(false));
  expect(pause).toHaveBeenLastCalledWith(false);
});
