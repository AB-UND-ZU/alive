import { isRemote } from "../mode";
import type { World } from "../ecs";
import type { connectServer, ConnectionStatus } from "./client";
import { serverKey, serverUrl } from "./url";

export const getResumeError = (world: World | null | undefined, status?: ConnectionStatus) => {
  if (!isRemote(world) || status === "connected") return;
  return status === "rejected" || status === "closed"
    ? "Connection rejected"
    : "Reconnecting...";
};

type ServerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Erasing a server also gives up ownership of its remote character. */
export const createServerList = (storage: ServerStorage) => {
  const key = "alive.servers";
  const list = (): string[] => JSON.parse(storage.getItem(key) || "[]");
  return {
    list,
    add(address: string) {
      const url = serverUrl(address);
      const saved = list();
      if (!saved.includes(url)) storage.setItem(key, JSON.stringify([...saved, url]));
      return url;
    },
    hasPlayer(address: string) {
      return !!storage.getItem(serverKey(serverUrl(address)));
    },
    erase(address: string) {
      const addressUrl = serverUrl(address);
      storage.removeItem(serverKey(addressUrl));
      storage.setItem(
        key,
        JSON.stringify(list().filter((url) => url !== addressUrl))
      );
    },
  };
};

export const createServerSession = (
  storage: ServerStorage,
  connect: typeof connectServer,
  callbacks: {
    status(value?: ConnectionStatus): void;
    pause(): void;
    ready(world: World): void;
  }
) => {
  const servers = createServerList(storage);
  let connection: ReturnType<typeof connectServer> | undefined;
  let active: { url: string; origin?: World } | undefined;
  const disconnect = () => {
    active = undefined;
    connection?.close();
    connection = undefined;
    callbacks.status();
  };
  return {
    ...servers,
    disconnect,
    cancelJoin() {
      if (active?.origin) disconnect();
    },
    erase(address: string) {
      if (active?.origin && active.url === serverUrl(address)) disconnect();
      servers.erase(address);
    },
    join(world: World, address: string, username?: string) {
      disconnect();
      const attempt: typeof active = { url: "", origin: world };
      active = attempt;
      world.metadata.serverError = "";
      const onStatus = (status: ConnectionStatus) => {
        if (active !== attempt) return;
        callbacks.status(status);
        if (status !== "reconnecting" && status !== "rejected") return;
        if (attempt.origin) attempt.origin.metadata.serverError = "Connection failed!";
        else {
          connection?.pause(true);
          callbacks.pause();
        }
      };
      try {
        attempt.url = servers.add(address);
        connection = connect(attempt.url, {
          storage, username, onStatus,
          onReady(world) {
            if (active !== attempt) return;
            attempt.origin = undefined;
            world.metadata.serverAddress = attempt.url;
            callbacks.ready(world);
          },
        });
      } catch {
        onStatus("rejected");
      }
    },
  };
};
