import type { Level } from "../../../engine/components/level";
import type { TypedEntity } from "../../../engine/entities";

// Sample the rendered color at the origin of the most recent title ripple.
export const lastTitleBlock = new WeakMap<Level, TypedEntity<"SPRITE">>();
