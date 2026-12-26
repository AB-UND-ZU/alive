import { createClient } from "../protocol/client";
import { webSocketChannel } from "../protocol/websocket";
import { serverKey, serverUrl } from "./url";

export { serverUrl } from "./url";
export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "rejected" | "closed";

export const connectServer = (
  address: string,
  options: Omit<NonNullable<Parameters<typeof createClient>[1]>, "key" | "local"> & {
    socket?: (url: string) => WebSocket;
  } = {}
) => {
  const url = serverUrl(address);
  return createClient(
    () => webSocketChannel(options.socket?.(url) ?? new WebSocket(url)),
    { ...options, key: serverKey(url), storage: options.storage || localStorage }
  );
};
