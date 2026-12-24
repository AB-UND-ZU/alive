import { GamePreview } from "./GamePreview";
import { useEffect, useRef, useState } from "react";
import { serverUrl, ConnectionStatus } from "../engine/network/client";
import { Button, Input, Text } from "./visuals";
import "./ServerPreview.css";

export function ServerPreview({ base }: { base: string }) {
  const frames = useRef<(HTMLIFrameElement | null)[]>([]);
  const beginRetry = useRef<() => void>();
  const [usernames, setUsernames] = useState(["", ""]);
  const [address, setAddress] = useState(`${window.location.hostname}:3001`);
  const [connection, setConnection] = useState<{
    url: string;
    revision: number;
    usernames: string[];
  }>();
  const [error, setError] = useState("");
  const [statuses, setStatuses] = useState<ConnectionStatus[]>([]);
  useEffect(() => {
    if (!connection) return;
    let timer: ReturnType<typeof setTimeout>;
    const states: ConnectionStatus[] = ["connecting", "connecting"];
    const connected = [false, false];
    const fail = () => {
      setError("Connection failed. Check the server URL and try again.");
      setConnection(undefined);
      setStatuses([]);
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(fail, 15000);
    };
    beginRetry.current = () => {
      states.fill("reconnecting");
      setStatuses([...states]);
      wait();
    };
    wait();
    const message = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const index = frames.current.findIndex(
        (frame) => frame?.contentWindow === event.source
      );
      if (index < 0 || event.data?.type !== "server-status") return;
      const status = event.data.status as ConnectionStatus;
      if (
        ![
          "connecting",
          "connected",
          "reconnecting",
          "rejected",
          "closed",
        ].includes(status)
      )
        return;
      if (
        status === "rejected" ||
        (status === "closed" && !connected[index]) ||
        (status === "reconnecting" && !connected[index])
      ) {
        fail();
        return;
      }
      const previous = states[index];
      states[index] = status;
      if (status === "connected") connected[index] = true;
      setStatuses([...states]);
      if (states.every((state) => state === "connected" || state === "closed"))
        clearTimeout(timer);
      else if (previous === "connected") wait();
    };
    window.addEventListener("message", message);
    return () => {
      clearTimeout(timer);
      beginRetry.current = undefined;
      window.removeEventListener("message", message);
    };
  }, [connection]);
  const connect = () => {
    try {
      const url = serverUrl(address.trim());
      const names = usernames.map((name) => name.trim());
      setError("");
      const players = frames.current.map((frame) => frame?.contentWindow);
      if (
        connection?.url === url &&
        names.every((name, i) => name === connection.usernames[i]) &&
        players.length === 2 && players.every(Boolean) &&
        statuses.length === 2 && statuses.every((status) => status === "connected" || status === "reconnecting") &&
        beginRetry.current
      ) {
        beginRetry.current();
        // An existing attempt owns its iframe until it applies or fails.
        players.forEach((player, index) => {
          if (statuses[index] === "connected")
            player?.postMessage({ type: "preview-retry" }, window.location.origin);
        });
        return;
      }
      setStatuses(["connecting", "connecting"]);
      setConnection((previous) => ({
        url,
        usernames: names,
        revision: (previous?.revision || 0) + 1,
      }));
    } catch {
      setError("Enter a valid server URL.");
    }
  };
  return (
    <section className="ServerPreview" aria-label="Two-player server preview">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          connect();
        }}
      >
        <Input label="Server URL" value={address} onChange={setAddress} />
        {[0, 1].map((index) => (
          <Input
            key={index}
            label={`Player ${index + 1} username`}
            value={usernames[index]}
            onChange={(value) =>
              setUsernames((names) =>
                names.map((name, slot) => (slot === index ? value : name))
              )
            }
          />
        ))}
        <Button type="submit" palette="lime">
          Connect
        </Button>
      </form>
      {error && (
        <p role="alert">
          <Text>{error}</Text>
        </p>
      )}
      <div className="ServerGames">
        {[0, 1].map((index) => (
          <section key={index} aria-label={`Player ${index + 1}`}>
            <p role="status">
              <Text>{`Player ${index + 1}${
                statuses[index]
                  ? ": " +
                    (statuses[index] === "closed" ? "local" : statuses[index])
                  : ""
              }`}</Text>
            </p>
            {connection && (
              <GamePreview
                key={connection.revision}
                name="game"
                base={base}
                testMode={false}
                server={{
                  url: connection.url,
                  client: index + 1,
                  username: connection.usernames[index],
                }}
                onFrame={(frame) => {
                  frames.current[index] = frame;
                }}
              />
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
