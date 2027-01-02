import { Orientation, orientations } from "../components/orientable";
import { getKeyFromIndex, keyboardPages, keyboardSize } from "../../game/assets/keyboard";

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
  swing?: { start: number; hit: number };
};

export type InputAction = {
  target?: PopupTarget;
  item?: number;
  focus?: number;
  kind: (typeof inputActions)[number];
  index?: number;
  indices?: number[];
  offset?: number;
  tab?: number;
};

export type NativeVerb =
  | { kind: "spell" | "skill"; direction?: Orientation }
  | { kind: "interact"; focus?: number }
  | { kind: "close"; target: PopupTarget }
  | { kind: "right" | "left"; target: PopupTarget; indices?: number[] }
  | { kind: "use"; index?: number; item?: number; target?: PopupTarget }
  | {
      kind: Exclude<
        InputAction["kind"],
        "spell" | "skill" | "interact" | "close" | "right" | "left" | "scroll" | "content" | "type" | "use" | "tab" | "backtab" | "up" | "down"
      >;
    };
export const keys = (value: Record<string, unknown>, ...allowed: string[]) =>
  Object.keys(value).every((key) => value[key] === undefined || allowed.includes(key));
export const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const keyIndex = (value: unknown) =>
  integer(value, keyboardSize * keyboardPages.length - 1) && !!getKeyFromIndex(value);

const validTarget = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const target = value as Record<string, unknown>;
  if (target.swing !== undefined) {
    if (!target.swing || typeof target.swing !== "object" || Array.isArray(target.swing)) return false;
    const swing = target.swing as Record<string, unknown>;
    if (!keys(swing, "start", "hit") || typeof swing.start !== "number" || typeof swing.hit !== "number" ||
        !Number.isFinite(swing.hit - swing.start) || swing.hit < swing.start) return false;
  }
  return keys(target, "popup", "reference", "revision", "tab", "row", "path", "items", "swing") &&
    [target.popup, target.reference, target.revision, target.tab, target.row].every(v => integer(v)) &&
    [target.path, target.items].every(list => Array.isArray(list) && list.length <= 8 && list.every(v => integer(v)));
};

export const isNativeVerb = (value: Record<string, unknown>): value is NativeVerb => {
  const { kind, index } = value;
  switch (kind) {
    case "spell":
    case "skill":
      return keys(value, "kind", "direction") &&
        (value.direction === undefined || orientations.includes(value.direction as Orientation));
    case "interact":
      return keys(value, "kind", "focus") && (value.focus === undefined || integer(value.focus));
    case "close":
      return keys(value, "kind", "target") && validTarget(value.target);
    case "right":
    case "left":
      return keys(value, "kind", "target", "indices") && validTarget(value.target) &&
        (value.indices === undefined || (kind === "right" && Array.isArray(value.indices) &&
          value.indices.length <= 128 && value.indices.every(keyIndex)));
    case "tab":
    case "backtab":
    case "up":
    case "down":
    case "scroll":
    case "content":
    case "type":
      return false;
    case "use":
      return keys(value, "kind", "index", "item", "target") &&
        (index === undefined ? value.item === undefined : integer(index, 9) && integer(value.item)) &&
        (value.target === undefined || validTarget(value.target));
    default:
      return keys(value, "kind") && inputActions.includes(kind as InputAction["kind"]);
  }
};
