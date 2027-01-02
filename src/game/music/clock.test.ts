import { createAreaWorld } from "../../testing/harness";
import { applyMusicMix, musicTime } from "./player";
import { createGameClock } from "./clock";

jest.mock("./player", () => ({
  applyMusicMix: jest.fn(),
  musicTime: jest.fn(),
}));
test("music never changes the simulation phase across resume or a stall", () => {
  for (const seconds of [-0.1, 1.12, 8.23]) {
    const world = createAreaWorld("|♀ |", { size: 16 });
    const clock = createGameClock(world);
    const now = musicTime as jest.Mock;
    const initial = world.metadata.gameEntity.REFERENCE.delta;
    let total = 0;
    const check = (seconds: number, delta: number) => {
      now.mockReturnValue(seconds);
      total += delta;
      clock.advance(delta);
      const { gameEntity, elapsed, renderTime } = world.metadata;
      expect(
        (gameEntity.REFERENCE.delta + renderTime - elapsed + 350) % 350
      ).toBeCloseTo((initial + total) % 350, 5);
    };
    check(seconds, 10);
    const calls = (applyMusicMix as jest.Mock).mock.calls.length;
    clock.advance(1);
    total++;
    expect(applyMusicMix).toHaveBeenCalledTimes(calls);
    clock.reset();
    check(seconds + 0.15, 20);
    check(seconds + 3.2, 2400);
  }
});

test("keeps the backing and selected terrain in the menu while releasing level layers", () => {
  const world = createAreaWorld("|♀ |", { level: "LEVEL_MENU", size: 16 });
  (musicTime as jest.Mock).mockReturnValue(2);
  createGameClock(world).advance(10);
  expect(applyMusicMix).toHaveBeenLastCalledWith(
    { rightPad: 1, innerVoice: 1, quietPad: 1, kick: 1, bass: 1, rubble: 0.65 },
    true
  );
});

test("only the first mix in each world clears holds from the previous world", () => {
  (musicTime as jest.Mock).mockReturnValue(1);
  const first = createGameClock(createAreaWorld("|♀ |", { size: 16 }));
  first.advance(10);
  expect(applyMusicMix).toHaveBeenLastCalledWith(expect.any(Object), true);
  first.reset();
  first.advance(10);
  expect(applyMusicMix).toHaveBeenLastCalledWith(expect.any(Object), false);

  const restored = createGameClock(createAreaWorld("|♀ |", { size: 16 }));
  restored.advance(10);
  expect(applyMusicMix).toHaveBeenLastCalledWith(expect.any(Object), true);
});
