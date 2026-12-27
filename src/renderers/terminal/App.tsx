import { isRemote } from "../../engine/mode";
import { useEffect } from "react";
import Dimensions, { useDimensions } from "../../components/Dimensions";
import World from "../../components/World";
import { useWorld } from "../interface/hooks";
import ClientPreview, { isClientPreview } from "../interface/ClientPreview";
import BrowserPreview from "./BrowserPreview";
import "../../index.css";
import "../../components/App/index.css";
import "./App.css";

function TerminalClient() {
  const { ecs, paused, suspended, setInitial, setPaused } = useWorld();
  const dimensions = useDimensions();
  const preview = isClientPreview();
  useEffect(() => {
    if (!suspended && !preview && !isRemote(ecs)) {
      setInitial(false);
      setPaused(false);
    }
  }, [ecs, suspended, preview, setInitial, setPaused]);
  if (!ecs) return null;
  const cellHeight = preview ? 32 : dimensions.cellHeight;
  const cellWidth = cellHeight * (9 / 16);
  return (
    <BrowserPreview
      world={ecs}
      columns={Math.max(1, Math.floor(dimensions.screenWidth / cellWidth))}
      rows={Math.max(
        1,
        Math.floor((dimensions.rows * dimensions.cellHeight) / cellHeight)
      )}
      cellWidth={cellWidth}
      cellHeight={cellHeight}
      paused={paused || suspended}
      interactiveSession
    />
  );
}

export default function App() {
  const preview = isClientPreview();
  return (
    <Dimensions
      options={{ visibleRows: 21 }}
      className={`App TerminalClientApp${
        preview ? " TerminalMenuPreview" : ""
      }`}
    >
      <World persistent={!preview}>
        <TerminalClient />
        {preview && <ClientPreview />}
      </World>
    </Dimensions>
  );
}
