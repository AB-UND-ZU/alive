/* eslint-disable testing-library/no-node-access, testing-library/no-container -- keyboard gestures target the native hit area */
import { useLayoutEffect } from "react";
import { useWorld } from "../../renderers/interface/hooks";
import { act, fireEvent } from "@testing-library/react";
import Controls from ".";
import { completeCommand } from "../../game/assets/commands";
import { renderHud } from "./testing";
import { createAreaWorld, step } from "../../testing/harness";
import {
  getDialog,
  getPrompt,
  openChat,
  setupHero,
} from "../../features/chat/helpers";

jest.mock("../../engine/utils", () => ({
  ...jest.requireActual("../../engine/utils"),
  TEST_MODE: true,
}));

const setup = (paused = false) => {
  const world = createAreaWorld("|  ♀  |");
  const hero = setupHero(world);
  openChat(world);
  const view = renderHud(world, <Controls />, { paused });
  return { world, hero, ...view };
};

it("keeps every character and edit typed between game updates", () => {
  const { world, hero } = setup();
  for (const key of [..."hello therx", "Backspace", "e", "Enter"])
    fireEvent.keyDown(document.body, { key });
  expect(getPrompt(world)).toBe("hello there");
  act(() => step(world, 15));
  expect(getDialog(hero)).toEqual(["hello there"]);
});

it("closes chat with X even when a draft is present", () => {
  const { hero, container, tick } = setup();
  fireEvent.keyDown(document.body, { key: "x" });
  fireEvent.click(container.querySelector("#close")!);
  tick(15);
  expect(container.querySelector("#keyboard")).not.toBeInTheDocument();
  expect(getDialog(hero)).toEqual([]);
});

it("clears the draft with Escape and closes chat on the next Escape", () => {
  const { world, container, tick } = setup();
  fireEvent.keyDown(document.body, { key: "x" });
  fireEvent.keyDown(document.body, { key: "Escape" });
  tick(15);
  expect(container.querySelector("#keyboard")).toBeInTheDocument();
  expect(getPrompt(world)).toBe("");
  fireEvent.keyDown(document.body, { key: "Escape" });
  tick(15);
  expect(container.querySelector("#keyboard")).not.toBeInTheDocument();
});

it("accepts held letters and backspace in chat", () => {
  const { world } = setup();
  for (const key of ["a", "a", "a", "Backspace"])
    fireEvent.keyDown(document.body, { key, repeat: true });
  expect(getPrompt(world)).toBe("aa");
});

it("does not type while paused or when a system shortcut is pressed", () => {
  const { world, unmount } = setup(true);
  fireEvent.keyDown(document.body, { key: "x" });
  expect(getPrompt(world)).toBe("");
  unmount();
  const next = setup();
  fireEvent.keyDown(document.body, { key: "x", metaKey: true });
  fireEvent.keyDown(document.body, { key: "x", altKey: true });
  expect(getPrompt(next.world)).toBe("");
});

it("Tab accepts the gray command suffix without changing dialog tabs", () => {
  const { world } = setup();
  for (const key of [..."/gi", "Tab", "s", "w", "Tab"])
    fireEvent.keyDown(document.body, { key });
  expect(getPrompt(world)).toBe("/give sword ");
});

it.each([false, true])(
  "a right swipe completes once, including over the keyboard: %p",
  (keyboard) => {
    const { world, container, tick } = setup();
    for (const key of "/give sw") fireEvent.keyDown(document.body, { key });
    const target = keyboard
      ? container.querySelector("#keyboard")!
      : document.body;
    const touch = (event: "touchStart" | "touchMove", x: number) =>
      fireEvent[event](window, {
        touches: [{ target, identifier: 1, clientX: x, clientY: 100 }],
        changedTouches: [{ target, identifier: 1 }],
      });
    touch("touchStart", 100);
    touch("touchMove", 160);
    expect(getPrompt(world)).toBe("/give sword ");
    touch("touchMove", 180);
    touch("touchMove", 101);
    touch("touchMove", 180);
    expect(getPrompt(world)).toBe("/give sword ");
    fireEvent.touchEnd(window, {
      touches: [],
      changedTouches: [{ target, identifier: 1 }],
    });
    tick(15);
    expect(getPrompt(world)).toBe("/give sword ");
  }
);

it("routes typing and completion to a newly opened chat before a React update", () => {
  const world = createAreaWorld("|  ♀  |");
  setupHero(world);
  renderHud(world, <Controls />);
  act(() => {
    openChat(world);
    for (const key of [..."/gi", "Tab", "s", "w", "Tab"])
      fireEvent.keyDown(document.body, { key });
  });
  expect(getPrompt(world)).toBe("/give sword ");
});

it("Up and Down cycle the suggested word while keeping the typed prefix", () => {
  const { world } = setup();
  for (const key of "/give s") fireEvent.keyDown(document.body, { key });
  fireEvent.keyDown(document.body, { key: "ArrowDown" });
  expect(getPrompt(world)).toBe("/give s");
  fireEvent.keyDown(document.body, { key: "ArrowDown" });
  fireEvent.keyDown(document.body, { key: "ArrowUp" });
  fireEvent.keyDown(document.body, { key: "Tab" });
  expect(getPrompt(world)).toBe(
    "/give s" + completeCommand(world, "/give s", 1)
  );
});

it("accepts chat keys immediately after resuming, before passive listeners refresh", () => {
  function ResumeTyping() {
    const { paused } = useWorld();
    useLayoutEffect(() => {
      if (!paused)
        for (const key of [..."/gi", "Tab"])
          fireEvent.keyDown(document.body, { key });
    }, [paused]);
    return <Controls />;
  }
  const world = createAreaWorld("|  ♀  |");
  setupHero(world);
  openChat(world);
  const { update } = renderHud(world, <ResumeTyping />, { paused: true });
  update({ paused: false });
  expect(getPrompt(world)).toBe("/give ");
});
