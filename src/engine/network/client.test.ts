import { serverUrl } from "./client";

it("normalizes LAN host addresses and rejects unsupported or credential-bearing URLs", () => {
  expect(serverUrl("192.168.0.2:3001")).toBe("ws://192.168.0.2:3001/");
  expect(serverUrl("https://host/game")).toBe("wss://host/game");
  expect(() => serverUrl("ftp://host")).toThrow();
  expect(() => serverUrl("ws://user:password@host")).toThrow();
});
