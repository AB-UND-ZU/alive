import {
  getKeyFromIndex,
  keyboardColumns,
  keyboardPages,
  keyboardRows,
  keyboardSize,
} from "../../game/assets/keyboard";
import { frameHeight, frameWidth } from "../../game/assets/utils";

export const inputActions = [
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
export type PopupTarget = {
  popup: number;
  reference: number;
  revision: number;
  tab: number;
  row: number;
  path: number[];
  items: number[];
};

export type InputAction = {
  target?: PopupTarget;
  item?: number;
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};

export type NativeVerb =
  | { kind: "right" | "left"; target: PopupTarget; indices?: number[] }
  | { kind: "scroll"; index: number }
  | { kind: "content"; index: number; offset: number }
  | { kind: "type" | "chat"; index?: number; offset?: number; tab?: number }
  | { kind: "use"; index?: number; item?: number; target?: PopupTarget }
  | { kind: "tab"; tab?: number }
  | {
      kind: Exclude<
        InputAction["kind"],
        "right" | "left" | "scroll" | "content" | "type" | "chat" | "use" | "tab"
      >;
    };
export const keys = (value: Record<string, unknown>, ...allowed: string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));
export const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const keyIndex = (value: unknown) =>
  integer(value, keyboardSize * keyboardPages.length - 1) && !!getKeyFromIndex(value);

const validTarget = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const target = value as Record<string, unknown>;
  return keys(target, "popup", "reference", "revision", "tab", "row", "path", "items") &&
    [target.popup, target.reference, target.revision, target.tab, target.row].every(v => integer(v)) &&
    [target.path, target.items].every(list => Array.isArray(list) && list.length <= 8 && list.every(v => integer(v)));
};

export const isNativeVerb = (value: Record<string, unknown>): value is NativeVerb => {
  const { kind, index, offset, tab } = value;
  switch (kind) {
    case "right":
    case "left":
      return keys(value, "kind", "target", "indices") && validTarget(value.target) &&
        (value.indices === undefined || (kind === "right" && Array.isArray(value.indices) &&
          value.indices.length <= 128 && value.indices.every(keyIndex)));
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
      return keys(value, "kind", "index", "item", "target") &&
        (index === undefined ? value.item === undefined : integer(index, 9) && integer(value.item)) &&
        (value.target === undefined || validTarget(value.target));
    case "tab":
      return keys(value, "kind", "tab") && (tab === undefined || integer(tab));
    default:
      return keys(value, "kind") && inputActions.includes(kind as InputAction["kind"]);
  }
};
