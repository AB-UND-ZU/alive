import type { Sprite } from "../../engine/components/sprite";
import { cameraSpring, getCameraMotion, getRenderedPosition, Motion } from "../../engine/motion";
import type { ConnectionStatus } from "../../engine/network/client";
import { selectViewable } from "../../engine/players";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { World as WorldType } from "../../engine";
import { RENDERABLE } from "../../engine/components/renderable";
import { PLAYER } from "../../engine/components/player";
import { Position, POSITION } from "../../engine/components/position";
import { getEntityGeneration } from "../../engine/systems/renderer";
import { REFERENCE } from "../../engine/components/reference";
import { VIEWABLE } from "../../engine/components/viewable";
import { signedDistance } from "../../game/math/std";
import { LEVEL } from "../../engine/components/level";
import { getBrightness } from "../../engine/presentation";
import { Entity, TypedEntity } from "../../engine/entities";
import { IDENTIFIABLE } from "../../engine/components/identifiable";

export type SaveStatus = { saving: boolean; name?: string; failed?: boolean };

export type WorldContext = {
  ecs: WorldType | null;
  initial: boolean;
  setInitial: React.Dispatch<React.SetStateAction<boolean>>;

  suspended: boolean;
  setSuspended: React.Dispatch<React.SetStateAction<boolean>>;
  paused: boolean;
  setPaused: (action: React.SetStateAction<boolean>, background?: boolean) => void;
  flipped: boolean;
  setFlipped: React.Dispatch<React.SetStateAction<boolean>>;
  saveStatus?: SaveStatus;
  saveGame: () => void;
  openMenu: () => void;
  joinServer?: (address: string, username?: string) => void;
  serverStatus?: ConnectionStatus;
};

const initialContext: WorldContext = {
  ecs: null,
  initial: true,
  setInitial: () => {},
  suspended: false,
  setSuspended: () => {},
  paused: false,
  setPaused: () => {},
  flipped: false,
  setFlipped: () => {},
  saveGame: () => {},
  openMenu: () => {},
};
export const LoadingContext = createContext<Sprite[] | undefined>(undefined);

const Context = createContext(initialContext);

export const WorldProvider = Context.Provider;

export const useWorld = () => useContext(Context);

// R3F mounts a second React tree, hence React.useId leads to duplicate IDs
let lastId = 0;

const generateId = () => {
  lastId += 1;
  return lastId;
};

const useId = () => {
  const id = useRef<number>();

  if (!id.current) {
    id.current = generateId();
  }

  return id.current;
};

export const useWorldListener = (
  world: WorldType,
  listener?: (reset?: boolean) => void
) => {
  const id = useId();
  useEffect(() => {
    if (!listener) return;
    world.metadata.listeners[id] = listener;
    return () => {
      delete world.metadata.listeners[id];
    };
  }, [world, listener, id]);
};

export const useRenderable = <C extends keyof Entity>(
  componentNames: C[],
  identifier?: string | number
) => {
  const { ecs } = useWorld();
  const id = useId();
  const pendingGeneration = useRef(-1);
  const [selection, setSelection] = useState<{
    world: WorldType;
    identifier?: string | number;
    entities: TypedEntity<"RENDERABLE" | C>[];
  }>();
  const select = useCallback(() => {
    if (!ecs) return [];
    if (typeof identifier === "number") {
      const selected = ecs.getEntityByIdAndComponents(identifier, [RENDERABLE, ...componentNames]);
      return selected ? [selected] : [];
    }
    return identifier
      ? (ecs
          .getEntities([RENDERABLE, IDENTIFIABLE, ...componentNames])
          .filter(entity => entity[IDENTIFIABLE].name === identifier) as TypedEntity<"RENDERABLE" | C>[])
      : ecs.getEntities([RENDERABLE, ...componentNames]);
  }, [ecs, identifier, componentNames]);
  const listener = useCallback(
    (reset = false) => {
      if (!ecs) return;
      const entities = select();
      const nextGeneration =
        entities.length === 0
          ? -1
          : entities.reduce(
              (total, entity) => total + getEntityGeneration(ecs, entity),
              0
            );

      if (reset || nextGeneration !== pendingGeneration.current) {
        pendingGeneration.current = nextGeneration;
        setSelection({ world: ecs, identifier, entities });
      }
    },
    [ecs, identifier, select]
  );

  // provide listener to ECS systems
  useEffect(() => {
    if (!ecs) return;

    ecs.metadata.listeners[id] = listener;
    if (selection?.world !== ecs || selection.identifier !== identifier) listener(true);

    return () => {
      delete ecs.metadata.listeners[id];
    };
  }, [id, ecs, listener, identifier, selection]);

  // A preview can become a private reader in the same render. Returning the
  // previous entity until the effect runs would briefly restore its old tab.
  return selection && selection.world === ecs && selection.identifier === identifier
    ? selection.entities
    : select();
};

export const useHero = () => {
  const { ecs } = useWorld();
  const players = useRenderable([PLAYER, POSITION]);
  const id = ecs?.metadata.localPlayerId;
  return (
    (id === undefined
      ? players[0]
      : players.find((player) => ecs?.getEntityId(player) === id)) || null
  );
};

export const useGame = () => {
  const { ecs } = useWorld();

  useRenderable([REFERENCE]);

  return ecs?.metadata.gameEntity;
};

export const getActiveViewable = selectViewable;

export const useViewable = () => {
  const { ecs } = useWorld();
  const viewables = useRenderable([VIEWABLE, POSITION]);
  return getActiveViewable(viewables, ecs || undefined);
};

const zeroFraction = { x: 0, y: 0 };
export const useViewpoint = () => {
  const { ecs } = useWorld();
  const renderedViewable = useViewable();
  // read world directly until renderables are listed, e.g. in loaded worlds
  const viewable =
    renderedViewable ||
    (ecs && getActiveViewable(ecs.getEntities([VIEWABLE, POSITION]), ecs));
  const level = ecs?.metadata.gameEntity[LEVEL]?.name;
  const camera = ecs ? getCameraMotion(ecs) : undefined;
  const committed = useRef<{
    position: Position;
    level?: string;
    camera?: Motion;
  }>();

  // start right at the viewpoint in new or loaded worlds
  const previous = committed.current;
  const jump =
    !previous || previous.level !== level || previous.camera !== camera;
  // Cull around the same target the camera spring follows.
  const rendered = viewable && getRenderedPosition(viewable);
  const x = rendered?.x;
  const y = rendered?.y;
  let position = previous?.position || { x: 0, y: 0 };

  if (ecs && x !== undefined && y !== undefined) {
    const size = ecs.metadata.gameEntity[LEVEL].size;
    const origin = jump ? camera || { x, y } : position;
    position = {
      x: Math.round(origin.x + signedDistance(origin.x, x, size)),
      y: Math.round(origin.y + signedDistance(origin.y, y, size)),
    };
  }

  useEffect(() => {
    if (x === undefined || y === undefined) return;
    committed.current = { position, level, camera };
  });

  return {
    position,
    jump,
    config: viewable?.[VIEWABLE].spring || cameraSpring,
    radius: getBrightness(ecs, viewable) || Infinity,
    fraction: viewable?.[VIEWABLE].fraction || zeroFraction,
    viewable,
  };
};

export function useOverscan(x: number, y: number, reset?: boolean) {
  const previous = useRef<Position | null>(null);
  const next = useRef<Position>({ x, y });

  if (!previous.current) {
    previous.current = next.current;
  }

  if (next.current.x !== x || next.current.y !== y) {
    previous.current = next.current;
    next.current = { x, y };
  }

  if (reset) {
    previous.current = { x, y };
    next.current = { x, y };
  }

  return {
    x: next.current.x - previous.current.x,
    y: next.current.y - previous.current.y,
  };
}
