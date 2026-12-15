import type { RendererName } from "./types";

export const clientRenderer = (): RendererName => {
  if (process.env.REACT_APP_RENDERER === "terminal") return "terminal";
  if (
    typeof window !== "undefined" &&
    (process.env.NODE_ENV === "development" ||
      process.env.REACT_APP_WIKI === "true")
  ) {
    const path = window.location.pathname.split("/");
    const override = new URLSearchParams(window.location.search).get("renderer");
    if (path.includes("terminal") || override === "terminal") return "terminal";
    if (path.includes("html") || override === "html") return "html";
  }
  return process.env.REACT_APP_RENDERER === "html" ? "html" : "three-js";
};

export let isTouch =
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

// A generation worker has no window. Use the browser's control mode for its signs.
export const setGenerationTouchMode = (touch: boolean) => {
  isTouch = touch;
};
