import { Orientation, orientations } from "../components/orientable";
import { NativeVerb, isNativeVerb, keys, integer } from "../network/input";

export const protocolVersion = 2 as const;

export type AxesVerb = {
  kind: "axes";
  axesEpoch: number;
  mode: "edge" | "neutral";
  dirs: Orientation[];
};
type Key = { conn: number; seq: number };
export type Claim = { id: string; token: string };
export type CommandVerb = NativeVerb | AxesVerb | { kind: "pause"; paused: boolean };
export type ClientMessage = { v: typeof protocolVersion } & (
  | { type: "join"; claim?: Claim; username?: string }
  | { type: "hold"; scope: number; seq: number; axesEpoch: number }
  | { type: "cmd"; scope: number; seq: number; verb: CommandVerb }
  | { type: "applied"; view: number; rev: number }
  | { type: "resync"; view: number; rev: number | null }
  | { type: "status"; keys: Key[] }
  | { type: "ping" }
);

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isVerb = (value: unknown): value is CommandVerb => {
  if (!record(value)) return false;
  const { kind, dirs, mode } = value;
  switch (kind) {
    case "axes":
      return keys(value, "kind", "axesEpoch", "mode", "dirs") &&
        integer(value.axesEpoch) &&
        Array.isArray(dirs) &&
        (mode === "neutral" ? dirs.length === 0 :
          mode === "edge" && dirs.length > 0 && dirs.length <= 2) &&
        new Set(dirs).size === dirs.length &&
        dirs.every((direction) => orientations.includes(direction));
    case "pause":
      return keys(value, "kind", "paused") && typeof value.paused === "boolean";
    default:
      return isNativeVerb(value);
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
    case "hold":
      valid = shape("scope", "seq", "axesEpoch") && integer(scope) && integer(seq) && integer(message.axesEpoch);
      break;
    case "cmd":
      valid = shape("scope", "seq", "verb") && integer(scope) && integer(seq) && isVerb(verb);
      break;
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

export interface Receiver {
  open(): void;
  message(data: unknown): void;
  close(code: number): void;
  error(): void;
}

export interface Channel {
  readonly open: boolean;
  readonly bufferedAmount: number;
  listen(receiver: Receiver): void;
  send(data: string): void;
  close(code?: number): void;
}

export interface ReplyChannel {
  readonly open: boolean;
  readonly bufferedAmount: number;
  send(data: string, compress: boolean, done: (error?: Error) => void): void;
  close(code: number, reason: string): void;
}
