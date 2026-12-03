import { useWorld } from "../interface/hooks";
import { aspectRatio } from "../interface/dimensions";
import { useDimensions } from "../../components/Dimensions";
import { sceneLayout, SceneName } from "../../wiki/sceneDefinitions";
import BrowserPreview from "./BrowserPreview";

export default function FeaturePreview({
  name,
  children,
}: React.PropsWithChildren<{ name: SceneName | "servers"; shadows: boolean }>) {
  const { ecs, paused, suspended } = useWorld();
  const dimensions = useDimensions();
  if (!ecs) return null;
  const comparison = name === "comparison";
  const cellHeight = comparison
    ? 32
    : Math.min(32, Math.floor(dimensions.screenWidth / (33 * aspectRatio)));
  const cellWidth = cellHeight * aspectRatio;
  return (
    <div className="ClientTerminal">
      <BrowserPreview
        interactiveSession={name === "servers"}
        world={ecs}
        columns={
          comparison
            ? 11
            : Math.max(33, Math.floor(dimensions.screenWidth / cellWidth))
        }
        rows={sceneLayout(name === "servers" ? "game" : name).rows}
        cellWidth={cellWidth}
        cellHeight={cellHeight}
        sceneOnly={comparison}
        paused={paused || suspended}
      />
      {children}
    </div>
  );
}
