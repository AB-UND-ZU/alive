import {
  getKeyFromIndex,
  keyboardColumns,
  keyboardPages,
  keyboardRows,
  keyboardSize,
} from "../../game/assets/keyboard";
import { frameHeight, frameWidth } from "../../game/assets/utils";

export const inputActions = [
  "text",
  "history",
  "complete",
  "spell",
  "skill",
  "interact",
  "inspect",
  "use",
  "equip",
  "gear",
  "stats",
  "map",
  "chat",
  "type",
  "close",
  "left",
  "right",
  "up",
  "down",
  "content",
  "scroll",
  "tab",
  "backtab",
] as const;
export type InputAction = {
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};

export type NativeVerb =
  | { kind: "text"; index: number }
  | { kind: "text"; indices: number[] }
  | { kind: "text"; erase: true }
  | { kind: "history" | "scroll"; index: number }
  | { kind: "content"; index: number; offset: number }
  | { kind: "type" | "chat"; index?: number; offset?: number; tab?: number }
  | { kind: "use"; index?: number }
  | { kind: "tab"; tab?: number }
  | {
      kind: Exclude<
        InputAction["kind"],
        "text" | "history" | "scroll" | "content" | "type" | "chat" | "use" | "tab"
      >;
    };
export const keys = (value: Record<string, unknown>, ...allowed: string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));
export const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const keyIndex = (value: unknown) =>
  integer(value, keyboardSize * keyboardPages.length - 1) && !!getKeyFromIndex(value);

export const isNativeVerb = (value: Record<string, unknown>): value is NativeVerb => {
  const { kind, index, offset, tab } = value;
  switch (kind) {
    case "text":
      if (keys(value, "kind", "index")) return keyIndex(index);
      if (keys(value, "kind", "erase")) return value.erase === true;
      return keys(value, "kind", "indices") && Array.isArray(value.indices) &&
        value.indices.length >= 1 && value.indices.length <= 128 && value.indices.every(keyIndex);
    case "history":
      return keys(value, "kind", "index") && integer(index, 1);
    case "scroll":
      return keys(value, "kind", "index") && typeof index === "number" &&
        Number.isFinite(index) && index >= 0 && index <= 1;
    case "content":
      return keys(value, "kind", "index", "offset") &&
        integer(index, frameHeight + 1) && integer(offset, frameWidth);
    case "type":
    case "chat":
      return keys(value, "kind", "index", "offset", "tab") &&
        (index === undefined || integer(index, keyboardColumns - 1)) &&
        (offset === undefined || integer(offset, keyboardRows - 1)) &&
        (tab === undefined || integer(tab, keyboardPages.length - 1));
    case "use":
      return keys(value, "kind", "index") && (index === undefined || integer(index, 9));
    case "tab":
      return keys(value, "kind", "tab") && (tab === undefined || integer(tab));
    default:
      return keys(value, "kind") && inputActions.includes(kind as InputAction["kind"]);
  }
};
