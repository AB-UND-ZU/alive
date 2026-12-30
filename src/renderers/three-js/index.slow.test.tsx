import { act, create } from "@react-three/test-renderer";
import ThreeJsRenderer from ".";
import { createWorld } from "../../engine";
import { connectServer } from "../../engine/network/client";
import { connectLocal } from "../../engine/protocol/memory";
import { createTestWorld } from "../../testing/harness";

jest.mock("@react-three/fiber", () => ({
  ...jest.requireActual("@react-three/fiber"),
  Canvas: ({ children, frameloop }: { children: React.ReactNode; frameloop?: string }) => (
    <group userData={{ testCanvas: true, frameloop }}>{children}</group>
  ),
}));
jest.mock("./Camera", () => ({ __esModule: true, default: () => null }));
jest.mock("./Entity/Instances", () => ({ InstanceRoot: () => null }));
jest.mock("./Entity/ShadowCache", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("./Systems", () => ({
  __esModule: true,
  default: function SceneProbe() {
    const { useWorld } = require("../interface/hooks");
    const { useDimensions } = require("../../components/Dimensions");
    const context = useWorld();
    const dimensions = useDimensions();
    return <group userData={{ context, dimensions }} />;
  },
}));

it("supplies the requested world and viewport to the Three.js scene without an outer provider", async () => {
  const world = createWorld();
  const renderer = await create(
    <ThreeJsRenderer
      world={world}
      columns={17}
      rows={13}
      cellWidth={18}
      cellHeight={32}
      paused
    />
  );
  const { context, dimensions } = renderer.scene.findAll(
    (node) => !!node.instance.userData?.context
  )[0].instance.userData;

  expect(context.ecs).toBe(world);
  expect(context.paused).toBe(true);
  expect(dimensions).toMatchObject({
    renderedColumns: 17,
    renderedRows: 13,
    cellWidth: 18,
    cellHeight: 32,
    aspectRatio: 9 / 16,
    pixelSize: 2,
  });
  await renderer.unmount();
});

it("keeps the solo clock running without keyboard focus after resume", async () => {
  const connection = connectLocal(createTestWorld());
  const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(false);
  const focus = jest.spyOn(document, "hasFocus").mockReturnValue(false);
  const scene = (paused: boolean) => (
    <ThreeJsRenderer
      world={connection.world}
      columns={17}
      rows={13}
      cellWidth={18}
      cellHeight={32}
      paused={paused}
    />
  );
  const renderer = await create(scene(true));
  const mode = () => renderer.scene.findAll((node) => node.instance.userData?.testCanvas)[0]
    .instance.userData.frameloop;
  try {
    expect(mode()).toBe("demand");
    await renderer.update(scene(false));
    expect(mode()).toBe("always");
    hidden.mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(mode()).toBe("demand");
    hidden.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(mode()).toBe("always");
  } finally {
    focus.mockRestore();
    hidden.mockRestore();
    connection.close();
    await renderer.unmount();
  }
});

it("keeps visible multiplayer views drawing behind pause and stops when hidden", async () => {
  const socket = { close: jest.fn() } as unknown as WebSocket;
  const connection = connectServer("127.0.0.1:3001", { socket: () => socket });
  const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(false);
  const renderer = await create(
    <ThreeJsRenderer
      world={connection.world}
      columns={17}
      rows={13}
      cellWidth={18}
      cellHeight={32}
      paused
    />
  );
  const mode = () => renderer.scene.findAll((node) => node.instance.userData?.testCanvas)[0]
    .instance.userData.frameloop;
  try {
    expect(mode()).toBe("always");
    const { context } = renderer.scene.findAll((node) => !!node.instance.userData?.context)[0]
      .instance.userData;
    expect(context.paused).toBe(false);
    hidden.mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(mode()).toBe("demand");
  } finally {
    hidden.mockRestore();
    connection.close();
    await renderer.unmount();
  }
});
