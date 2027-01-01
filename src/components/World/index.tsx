import { createDialog } from "../../game/assets/ui";
import { createServerSession, getResumeError } from "../../engine/network/servers";
import { connectServer, ConnectionStatus } from "../../engine/network/client";
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createWorld, World as WorldType } from "../../engine";
import { soundsLoading, updateLoading, worldLoading } from "../../game/assets/loading";
import { loadLevel } from "../../game/levels/worker";
import { portalDuration } from "../../game/assets/warp";
import { createSnapshot, restoreSnapshot } from "../../engine/snapshot";
import type { LevelDestination } from "../../game/levels/generation";
import {
  LoadingContext,
  SaveStatus,
  WorldProvider,
  useWorldListener,
} from "../../renderers/interface/hooks";
import {
  fadeBackingForWarp,
  recoverBackingAfterFailedWarp,
  stopMusic,
} from "../../game/music/player";
import { loadSounds } from "../../game/sound";
import { heroBaseHaste } from "../../engine/components/stats";
import { classDefinitions } from "../../game/balancing/classes";
import { getHasteInterval } from "../../engine/systems/movement";
import { frameHeight, popupDelay } from "../../game/assets/utils";
import { ensureAudio, suspendAudio } from "../../game/sound/resumable";
import { createLevel, createSystems, preloadLevel } from "../../engine/ecs";
import { LevelName } from "../../engine/components/level";
import { levelConfig } from "../../game/levels";
import { useDimensions } from "../Dimensions";
import { checkUnlocks } from "../../game/unlocks";
import { canSave, pauseSaveDelay } from "../../game/saves";
import {
  eraseGame,
  inheritSave,
  loadSaveSummaries,
  restoreGame,
  storeGame,
} from "../../game/saves/storage";
import { TEST_MODE } from "../../engine/utils";
import { PLAYER } from "../../engine/components/player";
import { POSITION } from "../../engine/components/position";
import { isDead } from "../../engine/systems/damage";
import { submitChat } from "../../engine/systems/popup";

declare global {
  interface Window {
    aliveChat?: (line?: string) => ReturnType<typeof submitChat>;
  }
}

export { gameVersion } from "../../game/assets/version";

const initialLevel: LevelName = "LEVEL_MENU";

export default function World({
  createInitialWorld,
  preset,
  serverStorage,
  persistent = !createInitialWorld,
  children,
}: React.PropsWithChildren<{
  createInitialWorld?: () => WorldType;
  preset?: {
    level: LevelName;
    seed: number;
    prepare: (world: WorldType) => void;
  };
  serverStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  persistent?: boolean;
}>) {
  const dimensions = useDimensions();
  const [paused, setPaused] = useState(true);
  const [loading, setLoading] = useState(() => soundsLoading());
  const [suspended, setSuspended] = useState(!createInitialWorld);
  const [initial, setInitial] = useState(!createInitialWorld && !preset);
  const [flipped, setFlipped] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>();
  const [serverStatus, setServerStatus] = useState<ConnectionStatus>();
  const serverStatusRef = useRef<ConnectionStatus>();
  const pauseRef = useRef(paused);
  const pendingSave = useRef<(clean?: boolean) => void>();
  const saveNumber = useRef(0);
  const suspendedRef = useRef(suspended);
  const generation = useRef<AbortController>();
  const activeWorld = useRef<WorldType>();
  const dimensionsRef = useRef(dimensions);
  suspendedRef.current = suspended;
  dimensionsRef.current = dimensions;

  // world callbacks only use stable state setters, so they are created once
  const [actions] = useState(() => {
    const connectWorld = (world: WorldType) => {
      activeWorld.current = world;
      world.metadata.generateLevel = (destination) => {
        if (activeWorld.current === world) void generate(world, destination);
      };
      world.metadata.setLoading = (line) => {
        fadeBackingForWarp(portalDuration / 1000);
        setLoading(line);
      };
      world.metadata.connectServer = joinServer;
      world.metadata.listServers = servers.list;
      world.metadata.eraseServer = servers.erase;
      world.metadata.cancelServerJoin = servers.cancelJoin;
      world.metadata.leaveServer = openMenu;
      world.metadata.hasServerPlayer = servers.hasPlayer;
      world.metadata.setFlipped = setFlipped;
      world.metadata.loadGame = loadGame;
      world.metadata.readOnlySaves = !persistent;
      world.metadata.eraseGame = (saveId) => {
        if (!persistent) return;
        return eraseGame(saveId).catch((error) =>
          console.error("Erasing failed:", error)
        );
      };
      world.metadata.dimensions = dimensionsRef.current;
    };

    // switching worlds remounts all children to drop old entity references
    const showWorld = (world: WorldType, boot = false) => {
      setCurrent((previous) => ({
        ecs: world,
        key: previous.key + 1,
        boot,
      }));
    };

    const createMenu = () => {
      const world = createWorld();
      connectWorld(world);
      createLevel(world, initialLevel, levelConfig[initialLevel].size);
      createSystems(world);

      return world;
    };

    const openMenu = () => {
      fadeBackingForWarp();
      servers.disconnect();
      setLoading(worldLoading(levelConfig[initialLevel].name));
      setSuspended(true);
      setSaveStatus(undefined);
      const world = createMenu();
      world.metadata.initial = false;
      showWorld(world, true);
    };

    const install = (
      world: WorldType,
      initial: boolean,
      prepare?: (world: WorldType) => void
    ) => {
      connectWorld(world);
      world.metadata.initial = initial;
      createSystems(world);
      preloadLevel(world);
      prepare?.(world);
      setSaveStatus(undefined);
      showWorld(world);
      setSuspended(false);
    };

    const generate = async (
      source: WorldType,
      destination: LevelDestination,
      preview?: typeof preset
    ) => {
      servers.disconnect();
      fadeBackingForWarp();
      setSuspended(true);
      generation.current?.abort();
      const controller = new AbortController();
      generation.current = controller;
      const menu = destination.level === "LEVEL_MENU";
      // Defeat counters belong to the departing level.
      checkUnlocks(source);
      try {
        if (menu) {
          await loadSaveSummaries(persistent ? "readwrite" : "readonly", (version) => {
            if (!controller.signal.aborted) setLoading(updateLoading(version));
          }).catch((error) => console.error("Loading saves failed:", error));
          if (controller.signal.aborted) return;
        }
        const snapshot = await loadLevel(
          {
            ...destination,
            source: !menu && !preview && source.getEntity(["PLAYER"]) ? createSnapshot(source) : undefined,
            seed: preview?.seed,
          },
          setLoading,
          controller.signal
        );
        if (controller.signal.aborted || activeWorld.current !== source) return;
        const world = restoreSnapshot(snapshot);
        if (!menu) inheritSave(source, world);
        install(world, menu && source.metadata.initial, preview?.prepare);
        if (!menu && !preview && persistent) {
          try {
            await storeGame(world, true);
          } catch (error) {
            console.error("Saving failed:", error);
            if (activeWorld.current === world)
              setSaveStatus({ saving: false, failed: true });
          }
        }
      } catch (error) {
        if (controller.signal.aborted || activeWorld.current !== source) return;
        console.error("Loading failed:", error);
        if (menu || preview) setLoading(createDialog("Loading failed."));
        else {
          recoverBackingAfterFailedWarp();
          setSuspended(false);
        }
      }
    };

    const loadGame = async (saveId: string) => {
      servers.disconnect();
      fadeBackingForWarp();
      setSuspended(true);
      try {
        const world = await restoreGame(saveId);
        install(world, false);
        checkUnlocks(world);
      } catch (error) {
        console.error("Loading failed:", error);
        openMenu();
      }
    };

    let startedPaused = false;
    const servers = createServerSession(serverStorage || localStorage, connectServer, {
      status(value) {
        serverStatusRef.current = value;
        setServerStatus(value);
      },
      pause() {
        pauseRef.current = true;
        setPaused(true);
        suspendAudio();
      },
      ready(world) {
        connectWorld(world);
        showWorld(world);
        setSuspended(false);
        setInitial(false);
        setSaveStatus(undefined);
        // An embedded preview starts paused. A pause during the handshake
        // belongs to the player and must carry over to the new connection.
        if (!startedPaused && pauseRef.current) world.metadata.network?.pause(true);
        else {
          pauseRef.current = false;
          setPaused(false);
        }
      },
    });
    const joinServer = (address: string, username?: string) => {
      if (!activeWorld.current) return;
      startedPaused = pauseRef.current;
      ensureAudio();
      servers.join(activeWorld.current, address, username);
    };
    return { connectWorld, createMenu, openMenu, generate, joinServer, disconnectServer: servers.disconnect };
  });

  const [current, setCurrent] = useState(() => {
    if (!createInitialWorld)
      return { ecs: actions.createMenu(), key: 0, boot: true, preset };

    const world = createInitialWorld();
    actions.connectWorld(world);
    return { ecs: world, key: 0, boot: false };
  });
  const { ecs } = current;
  // A hosted warp replaces the level inside the same replica. Drop the
  // previous scene's entity references just as we do for a local load.
  const level = ecs.metadata.gameEntity.LEVEL.name;
  const transfer = ecs.metadata.network?.loading;
  const refreshLevel = useCallback((reset?: boolean) => {
    const changed = reset && ecs.metadata.gameEntity.LEVEL.name !== level;
    if (changed || transfer !== ecs.metadata.network?.loading)
      setCurrent((previous) => previous.ecs === ecs
        ? { ...previous, key: previous.key + (changed ? 1 : 0) }
        : previous);
  }, [ecs, level, transfer]);
  useWorldListener(ecs, ecs.metadata.network ? refreshLevel : undefined);

  useEffect(() => {
    if (!current.boot) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    // Paint the loading text before starting synthesis, including its fallback.
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(async () => {
        await loadSounds(
          {
            move: Object.values(classDefinitions).map(({ stats }) =>
              getHasteInterval(ecs, heroBaseHaste + stats.haste)
            ),
            open: [(frameHeight - 1) * popupDelay],
          },
          (current, total) => {
            if (!cancelled) setLoading(soundsLoading(current, total));
          }
        );
        if (cancelled) return;
        const start = current.preset?.level ?? initialLevel;
        setLoading(worldLoading(levelConfig[start].name));
        timer = setTimeout(() => {
          void actions.generate(ecs, { level: start }, current.preset);
        }, 0);
      }, 0);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [actions, ecs, current.boot, current.preset]);

  useEffect(
    () => () => {
      stopMusic();
      activeWorld.current = undefined;
      generation.current?.abort();
    },
    []
  );
  useEffect(() => {
    activeWorld.current = ecs;
  }, [ecs]);

  useEffect(() => {
    if (!persistent || paused || suspended || transfer || ecs.metadata.network) return;
    const timer = setInterval(() => {
      if (activeWorld.current !== ecs || pauseRef.current || suspendedRef.current ||
          ecs.metadata.network || !canSave(ecs)) return;
      void storeGame(ecs).catch(error => console.error("Saving failed:", error));
    }, 10000);
    return () => clearInterval(timer);
  }, [ecs, paused, persistent, suspended, transfer]);

  const saveGame = useCallback((afterPaint = true, delay = 0, clean = true) => {
    if (pendingSave.current) {
      if (!afterPaint || clean) pendingSave.current(clean);
      return;
    }
    if (ecs.metadata.network || suspendedRef.current || !canSave(ecs)) return;

    setSaveStatus({ saving: true });
    const request = ++saveNumber.current;
    const write = (upgrade = false) => {
      if (pendingSave.current !== write) return;
      pendingSave.current = undefined;
      storeGame(ecs, clean || upgrade).then(
        (save) => {
          if (activeWorld.current === ecs && request === saveNumber.current) setSaveStatus({ saving: false, name: save.name });
        },
        (error) => {
          console.error("Saving failed:", error);
          if (activeWorld.current === ecs && request === saveNumber.current) setSaveStatus({ saving: false, failed: true });
        }
      );
    };
    pendingSave.current = write;
    // Let the existing saving indicator paint before starting the handoff.
    if (afterPaint && !document.hidden) requestAnimationFrame(() => setTimeout(write, delay));
    else write();
  }, [ecs]);

  const handlePause = useCallback(
    (action: React.SetStateAction<boolean>, background = false) => {
      const newPause =
        typeof action === "function" ? action(pauseRef.current) : action;

      if (!newPause && (
        suspendedRef.current || getResumeError(activeWorld.current, serverStatusRef.current)
      )) return;
      ecs.metadata.initial = false;
      ecs.metadata.network?.pause(newPause);

      // toggle sound and save when pausing
      if (newPause) {
        suspendAudio();
        if (!pauseRef.current || (background && pendingSave.current)) saveGame(!background, pauseSaveDelay, false);
      } else {
        pendingSave.current?.();
        ensureAudio();
      }

      setPaused(newPause);
      pauseRef.current = newPause;
    },
    [setPaused, pauseRef, ecs, saveGame]
  );

  const openMenu = useCallback(() => {
    saveGame(false, 0, false);
    actions.openMenu();
    handlePause(false);
  }, [saveGame, actions, handlePause]);

  const context = useMemo(
    () => ({
      ecs,
      suspended: suspended || !!transfer,
      setSuspended,
      paused,
      setPaused: handlePause,
      initial,
      setInitial,
      flipped,
      setFlipped,
      saveStatus,
      saveGame,
      openMenu,
      joinServer: persistent ? actions.joinServer : undefined,
      serverStatus,
    }),
    [
      ecs,
      transfer,
      suspended,
      setSuspended,
      paused,
      handlePause,
      initial,
      flipped,
      saveStatus,
      saveGame,
      openMenu,
      actions.joinServer,
      persistent,
      serverStatus,
    ]
  );

  useEffect(() => {
    if (
      (process.env.REACT_APP_ALIVE_CHEATS !== "true" && process.env.NODE_ENV !== "test") ||
      !TEST_MODE || ecs.metadata.network
    ) return;
    const aliveChat = (line = "") => {
      const hero = ecs.getEntities([PLAYER, POSITION])[0];
      if (hero && !isDead(ecs, hero)) return submitChat(ecs, hero, line);
    };
    window.aliveChat = aliveChat;
    return () => {
      if (window.aliveChat === aliveChat) delete window.aliveChat;
    };
  }, [ecs]);

  useEffect(
    () => () => {
      actions.disconnectServer();
    },
    [actions]
  );

  // expose utilities to world metadata
  useEffect(() => {
    ecs.metadata.dimensions = dimensions;
  }, [ecs.metadata, dimensions]);

  return (
    <WorldProvider value={context}>
      <LoadingContext.Provider value={transfer ? worldLoading(levelConfig[transfer].name) : suspended ? loading : undefined}>
        <Fragment key={current.key}>{children}</Fragment>
      </LoadingContext.Provider>
    </WorldProvider>
  );
}
