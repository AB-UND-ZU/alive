import type { TypedEntity } from "../entities";

export type Shadowable = { shape: "ground" | "slot" | "both" };

export const SHADOWABLE = "SHADOWABLE";

export const groundShadow: Shadowable = { shape: "ground" };
export const objectShadow: Shadowable = { shape: "slot" };
export const unitSlotShadow: Shadowable = { shape: "both" };

export const getUnitShadow = (entity: TypedEntity) =>
  entity.SPRITE && (entity.FOG?.type === "unit" || entity.NPC) && !entity.LIQUID && !entity.LOOTABLE
    ? groundShadow
    : undefined;
