import { writing } from "../../engine/changes";
import "./index.css";
import { useCallback, useState } from "react";
import { LEVEL } from "../../engine/components/level";
import Paused from "../Paused";
import { useDimensions } from "../Dimensions";
import Row from "../Row";
import { colors } from "../../game/assets/colors";
import { overscanRows } from "../Dimensions/sizing";
import { createText } from "../../game/assets/ui";
import { getActiveViewable, useWorld } from "../../renderers/interface/hooks";
import { getCameraMotion, sampleMotion } from "../../engine/motion";
import { getClickable } from "../../engine/systems/click";
import { isInPopup } from "../../engine/systems/popup";
import { TEST_MODE } from "../../engine/utils";
import { normalize } from "../../game/math/std";
import BrowserRenderer from "../../renderers/browser";

export const frameColor = colors.silver;

export default function Terminal({
  children,
  shadows = true,
}: React.PropsWithChildren<{ shadows?: boolean }>) {
  const dimensions = useDimensions();
  const { ecs, paused, suspended } = useWorld();

  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  const preparingMap =
    !ready && ecs?.metadata.gameEntity[LEVEL]?.name === "LEVEL_ISLAND";

  const clickTitle = (event: React.MouseEvent<HTMLElement>) => {
    const level = ecs?.metadata.gameEntity[LEVEL];
    if (
      TEST_MODE ||
      level?.name !== "LEVEL_MENU" ||
      !ecs ||
      paused ||
      suspended
    )
      return;
    const hero = ecs.getEntity(["PLAYER"]);
    if (hero && isInPopup(ecs, hero)) return;
    const view = getActiveViewable(ecs.getEntities(["VIEWABLE", "POSITION"]));
    if (!view) return;
    const motion = getCameraMotion(ecs);
    const camera = motion
      ? sampleMotion(motion, ecs.metadata.renderTime)
      : view.POSITION;
    const rect = event.currentTarget.getBoundingClientRect();
    const position = {
      x: normalize(
        Math.round(
          camera.x +
            (event.clientX - rect.left - rect.width / 2) / dimensions.cellWidth
        ),
        level.size
      ),
      y: normalize(
        Math.round(
          camera.y +
            (event.clientY - rect.top - rect.height / 2) / dimensions.cellHeight
        ),
        level.size
      ),
    };
    const block = getClickable(ecs, position);
    if (
      block?.FOG?.visibility === "visible" &&
      block.CLICKABLE &&
      block.SPRITE &&
      !block.SEQUENCABLE &&
      !block.COVERABLE
    ) {
      writing(block.CLICKABLE).clicked = true;
    }
  };

  return (
    <main className="Terminal" onClick={clickTitle}>
      <div className="LeftEdge">
        {Array.from({ length: dimensions.renderedRows - overscanRows + 1 }).map(
          (_, index) => (
            <Row key={index} cells={createText("│", frameColor)} />
          )
        )}
      </div>
      {ecs && (
        <BrowserRenderer
          world={ecs}
          columns={dimensions.renderedColumns}
          rows={dimensions.renderedRows}
          cellWidth={dimensions.cellWidth}
          cellHeight={dimensions.cellHeight}
          paused={suspended || (paused && !ecs.metadata.multiplayer)}
          shadows={shadows}
          onReady={preparingMap ? onReady : undefined}
        />
      )}
      <div className="RightEdge">
        {Array.from({ length: dimensions.renderedRows - overscanRows + 1 }).map(
          (_, index) => (
            <Row key={index} cells={createText("│", frameColor)} />
          )
        )}
      </div>
      {children}
      <Paused preparingMap={preparingMap} />
    </main>
  );
}
