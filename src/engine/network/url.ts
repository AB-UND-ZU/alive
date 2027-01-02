export const serverUrl = (value: string) => {
  const scheme = globalThis.location?.protocol === "https:" ? "wss" : "ws";
  const url = new URL(value.includes("://") ? value : `${scheme}://${value}`);
  if (
    !["http:", "https:", "ws:", "wss:"].includes(url.protocol) ||
    url.port === "0" ||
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
