export const serverUrl = (value: string) => {
  const url = new URL(value.includes("://") ? value : `ws://${value}`);
  if (
    !["http:", "https:", "ws:", "wss:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search
  )
    throw new Error("Enter a WebSocket host URL");
  url.protocol = ["https:", "wss:"].includes(url.protocol) ? "wss:" : "ws:";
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
