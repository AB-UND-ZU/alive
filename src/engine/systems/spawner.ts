import { colors } from "../../game/assets/colors";
import { spawnerPulse } from "../../game/assets/sprites";
import { createText, rage } from "../../game/assets/ui";
import { queueMessage } from "../../game/assets/utils";
import { play } from "../../game/sound";
import { World } from "../ecs";
import { TypedEntity } from "../entities";

export const spawnerCountdownTicks = 12;

export function showSpawnerCountdown(world: World, entity: TypedEntity, remaining: number) {
  if (remaining < 0 || remaining > spawnerCountdownTicks) return;
  if (remaining % 4 === 0)
    play(world, entity, "countdown", { variant: remaining === 0 ? 2 : 1 });
  queueMessage(world, entity, {
    line: remaining === 0 ? [rage] :
      remaining % 4 === 0 ? createText(`${remaining / 4}`, colors.red) : [spawnerPulse],
    orientation: "up",
    fast: false,
    delay: 0,
  });
}
