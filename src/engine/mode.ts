import type { World } from "./ecs";
import type { Entity } from "./entities";
import { PLAYER } from "./components/player";
import { getLocalPlayer } from "./players";
import { TEST_MODE } from "./utils";

export const isRemote = (world?: World | null) =>
  !!world?.metadata.network && !world.metadata.network.local;

export const isMultiplayer = (world: World) =>
  world.metadata.role === "authority" || world.metadata.role === "speculative" ||
  !!world.metadata.warpPlayer || isRemote(world);

export const isTestMode = (world: World, player?: Partial<Entity>) =>
  isMultiplayer(world)
    ? !!(player ?? getLocalPlayer(world, []))?.[PLAYER]?.admin
    : TEST_MODE;
