import {
  getKeyFromIndex,
  keyboardColumns,
  keyboardPages,
  keyboardRows,
  keyboardSize,
} from "../../game/assets/keyboard";
import { frameHeight, frameWidth } from "../../game/assets/utils";
import { Orientation, orientations } from "../components/orientable";
import { InputAction, inputActions } from "./input";

export const protocolVersion = 2 as const;

export type AxesVerb = {
  kind: "axes";
  axesEpoch: number;
  mode: "edge" | "refresh" | "neutral";
  dirs: Orientation[];
};
type Key = { conn: number; seq: number };
export type Claim = { id: string; token: string };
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
export type CommandVerb = NativeVerb | AxesVerb | { kind: "pause"; paused: boolean };
export type PackedHold = { type: "hold"; data: [number, number, number, ...Orientation[]] };
export type ClientMessage = { v: typeof protocolVersion } & (
  | { type: "join"; claim?: Claim; username?: string }
  | { type: "cmd"; scope: number; seq: number; verb: CommandVerb; packed?: true }
  | { type: "applied"; view: number; rev: number }
  | { type: "resync"; view: number; rev: number | null }
  | { type: "status"; keys: Key[] }
  | { type: "ping" }
);

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const keys = (value: Record<string, unknown>, ...allowed: string[]) =>
  Object.keys(value).every((key) => allowed.includes(key));
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
const keyIndex = (value: unknown) =>
  integer(value, keyboardSize * keyboardPages.length - 1) && !!getKeyFromIndex(value);

const isVerb = (value: unknown): value is CommandVerb => {
  if (!record(value)) return false;
  const { kind, index, offset, tab, dirs, mode } = value;
  switch (kind) {
    case "axes":
      return keys(value, "kind", "axesEpoch", "mode", "dirs") &&
        integer(value.axesEpoch) &&
        Array.isArray(dirs) &&
        (mode === "neutral" ? dirs.length === 0 :
          (mode === "edge" || mode === "refresh") && dirs.length > 0 && dirs.length <= 2) &&
        new Set(dirs).size === dirs.length &&
        dirs.every((direction) => orientations.includes(direction));
    case "pause":
      return keys(value, "kind", "paused") && typeof value.paused === "boolean";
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

const isClaim = (value: unknown): value is Claim =>
  record(value) && keys(value, "id", "token") &&
  typeof value.id === "string" && value.id.length > 0 && value.id.length <= 64 &&
  typeof value.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(value.token);

export { record as isWireRecord, integer as isWireInteger, keys as wireFields, isClaim };

/** Validate decoded JSON before binding a command to any server-owned state. */
export const parseClientMessage = (message: unknown): ClientMessage | undefined => {
  if (!record(message) || message.v !== protocolVersion) return;
  const { type, claim, username, view, rev, scope, seq, verb } = message;
  const shape = (...fields: string[]) => keys(message, "v", "type", ...fields);
  let valid: boolean;
  switch (type) {
    case "join":
      valid = shape("claim", "username") && (claim === undefined || isClaim(claim)) &&
        (username === undefined || (typeof username === "string" && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,15}$/.test(username)));
      break;
    case "cmd":
      valid = shape("scope", "seq", "verb") && integer(scope) && integer(seq) && isVerb(verb);
      break;
    case "hold": {
      if (!shape("data") || !Array.isArray(message.data) || message.data.length < 4 || message.data.length > 5) return;
      const [scope, seq, axesEpoch, ...dirs] = message.data;
      const verb = { kind: "axes", mode: "refresh", axesEpoch, dirs };
      if (!integer(scope) || !integer(seq) || !isVerb(verb)) return;
      return { v: protocolVersion, type: "cmd", scope, seq, verb, packed: true };
    }
    case "applied":
    case "resync":
      valid = shape("view", "rev") && integer(view) && (integer(rev) || (type === "resync" && rev === null));
      break;
    case "status":
      valid = shape("keys") && Array.isArray(message.keys) && message.keys.length <= 16 &&
        message.keys.every((key: unknown) => record(key) && keys(key, "conn", "seq") && integer(key.conn) && integer(key.seq));
      break;
    case "ping":
      valid = shape();
      break;
    default:
      return;
  }
  return valid ? (message as ClientMessage) : undefined;
};
