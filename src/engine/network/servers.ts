import type { World } from "../ecs";
import type { connectServer, ConnectionStatus } from "./client";
import { serverKey, serverUrl } from "./url";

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
  let generation = 0;
  const disconnect = () => {
    generation++;
    connection?.close();
    connection = undefined;
    callbacks.status();
  };
  return {
    ...servers,
    disconnect,
    join(world: World, address: string, username?: string) {
      disconnect();
      const attempt = generation;
      let origin: World | undefined = world;
      origin.metadata.serverError = "";
      const onStatus = (status: ConnectionStatus) => {
        if (attempt !== generation) return;
        callbacks.status(status);
        if (status !== "reconnecting" && status !== "rejected") return;
        if (origin) origin.metadata.serverError = "Connection failed!";
        else {
          connection?.pause(true);
          callbacks.pause();
        }
      };
      try {
        const url = servers.add(address);
        connection = connect(url, {
          storage, username, onStatus,
          onReady(world) {
            if (attempt !== generation) return;
            origin = undefined;
            world.metadata.serverAddress = url;
            callbacks.ready(world);
          },
        });
      } catch {
        onStatus("rejected");
      }
    },
  };
};
