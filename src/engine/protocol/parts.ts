import { isWireInteger as uint, protocolVersion, wireFields } from ".";

export const envelopeBytes = 128 * 1024;
export const commandBytes = 4096;
const limits = {
  fullPart: { parts: 64, bytes: 2 * 1024 * 1024 },
  deltaPart: { parts: 16, bytes: 384 * 1024 },
  mapPart: { parts: 16, bytes: 384 * 1024 },
};

const width = (code: number) => code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;

export const utf8Bytes = (text: string) => {
  if (typeof Buffer !== "undefined") return Buffer.byteLength(text);
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i)!;
    bytes += width(code);
    if (code > 65535) i++;
  }
  return bytes;
};

type Header =
  | { type: "fullPart"; view: number; rev: 0; tick: number }
  | { type: "deltaPart"; view: number; rev: number; tick: number }
  | { type: "mapPart"; view: number; atRev: number; mapRev: number };

export const splitBody = (graph: unknown, header: Header) => {
  const max = limits[header.type];
  const body = JSON.stringify(graph);
  if (body.length > max.bytes) return;
  const overhead = utf8Bytes(JSON.stringify({
    v: protocolVersion, ...header, ...max, part: max.parts - 1, data: "",
  }));
  const chunks: string[] = [];
  let start = 0, size = overhead, bytes = 0;
  for (let i = 0; i < body.length; i++) {
    // The envelope escapes quotes and backslashes a second time.
    const code = body.codePointAt(i)!;
    const raw = width(code);
    bytes += raw;
    if (bytes > max.bytes) return;
    const escaped = code === 34 || code === 92 ? 2 : raw;
    if (size + escaped > envelopeBytes) {
      chunks.push(body.slice(start, i));
      start = i;
      size = overhead;
    }
    size += escaped;
    if (code > 65535) i++;
  }
  chunks.push(body.slice(start));
  if (chunks.length > max.parts) return;
  return { header, bytes, chunks, next: 0 };
};

export type Incoming = { chunks: string[]; parts: number; bytes: number; received: number };

export const appendPart = (message: Record<string, unknown>, current?: Incoming): Incoming | undefined => {
  const { type, part, parts, bytes, data } = message;
  if (type !== "fullPart" && type !== "deltaPart" && type !== "mapPart") return;
  const max = limits[type];
  const fields = type !== "mapPart" ? ["rev", "tick"] : ["atRev", "mapRev"];
  if (!wireFields(message, "v", "type", "view", "part", "parts", "bytes", "data", ...fields) ||
      !uint(parts, max.parts) || !uint(part, parts - 1) || !uint(bytes, max.bytes) ||
      typeof data !== "string") return;
  const body: Incoming = current ?? { parts, bytes, received: 0, chunks: [] };
  if (body.parts !== parts || body.bytes !== bytes || body.chunks.length !== part) return;
  const received = body.received + utf8Bytes(data);
  if (received > bytes || (part + 1 === parts && received !== bytes)) return;
  body.received = received;
  body.chunks.push(data);
  return body;
};
