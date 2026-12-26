import { protocolVersion } from ".";
import { appendPart, envelopeBytes, Incoming, splitBody } from "./parts";

it.each([
  { type: "fullPart", view: 1, rev: 0, tick: 23 } as const,
  { type: "deltaPart", view: 1, rev: 1, tick: 26 } as const,
  { type: "mapPart", view: 2, atRev: 4, mapRev: 1 } as const,
])("keeps escaped text inside each $type envelope and restores its exact bytes", (header) => {
  const text = '▀"\\é𝄞'.repeat(12000);
  const { bytes, chunks } = splitBody(text, header)!;
  expect(bytes).toBe(Buffer.byteLength(JSON.stringify(text)));
  expect(chunks.length).toBeGreaterThan(1);
  const meta = { v: protocolVersion, ...header, bytes, parts: chunks.length };
  expect(appendPart({ ...meta, part: 1, data: chunks[1] })).toBeUndefined();
  let body: Incoming | undefined;
  chunks.forEach((data, part) => {
    const message = { ...meta, part, data };
    expect(Buffer.byteLength(JSON.stringify(message))).toBeLessThanOrEqual(envelopeBytes);
    body = appendPart(message, body);
    expect(body).toBeDefined();
    expect(appendPart(message, body)).toBeUndefined();
  });
  expect(JSON.parse(body!.chunks.join(""))).toBe(text);
});

it("enforces the smaller map limit in both directions", () => {
  const header = { type: "mapPart", view: 1, atRev: 1, mapRev: 1 } as const;
  const bytes = 384 * 1024 + 1;
  expect(splitBody("a".repeat(bytes), header)).toBeUndefined();
  expect(appendPart({ ...header, part: 0, parts: 2, bytes, data: "a" })).toBeUndefined();
});
