import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { Sounds } from "./Sounds";
import { soundPresets } from "../game/sound";
import { playedSounds } from "../testing/env";

// The browser sound-page test covers glyph rendering; keep this test about playback.
jest.mock("../components/Row", () => ({
  __esModule: true,
  default: () => null,
}));

test("every native sound preset has a play control and calls native playback", async () => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  render(<Sounds />);
  const buttons = screen.getAllByLabelText("Play", { selector: "button" });
  expect(new Set(soundPresets).size).toBe(soundPresets.length);
  expect(buttons).toHaveLength(soundPresets.length);
  expect(soundPresets).toEqual(
    expect.arrayContaining(["move", "pickup", "fish", "level"])
  );

  const sound = jest.requireMock<typeof import("../game/sound")>("../game/sound");
  const playback = jest.spyOn(sound, "play");
  const [first, ...remaining] = buttons;
  fireEvent.click(first);
  await waitFor(() => expect(playedSounds).toEqual([soundPresets[0]]));
  await act(async () => {
    for (const button of remaining) button.click();
  });
  expect(playedSounds).toEqual(soundPresets);
  const delays = playback.mock.calls.map(([, , , options]) => options?.delay);
  playback.mockRestore();
  expect(delays[0]).toBeGreaterThan(0);
  expect(delays.slice(1).every(delay => delay === 0)).toBe(true);
});
