export const connectionTimeout = 5000;

export const serverUrl = (value: string, secure = globalThis.location?.protocol === "https:") => {
  const host = value.trim();
  if (!/^(?:[\w.-]+|\[[\da-f:]+\])(?::\d+)?$/i.test(host))
    throw new Error("Invalid host");
  const url = new URL((secure ? "wss://" : "ws://") + host);
  if (url.port === "0") throw new Error("Invalid port");
  return url.href;
};

export const serverKey = (url: string) => `alive.server:${url}`;

export const isUsername = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_][A-Za-z0-9_-]{0,15}$/.test(value);

const key = "alive.servers";
export const listServers = (): string[] =>
  JSON.parse(localStorage.getItem(key) || "[]");

export const addServer = (address: string) => {
  const saved = listServers();
  if (!saved.includes(address))
    localStorage.setItem(key, JSON.stringify([...saved, address]));
};

// Separate tabs can play different characters on the same server.
export const hasServerPlayer = (address: string) =>
  !!sessionStorage.getItem(serverKey(address));

export const eraseServer = (address: string) => {
  sessionStorage.removeItem(serverKey(address));
  localStorage.setItem(key, JSON.stringify(listServers().filter((url) => url !== address)));
};
