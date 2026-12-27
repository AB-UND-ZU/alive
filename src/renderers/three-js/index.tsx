import { isRemote } from "../../engine/mode";
import { WorldProvider, useWorld } from "../interface/hooks";
import { DimensionsContext } from "../../components/Dimensions/sizing";
import { pixels } from "../interface/dimensions";
import { shadowFactor } from "../interface/segments";
import { Canvas } from "@react-three/fiber";
import { useEffect, useState } from "react";
import Camera from "./Camera";
import Systems from "./Systems";
import { InstanceRoot } from "./Entity/Instances";
import { LightingContext } from "./Entity/CoveredLight";
import ShadowCache from "./Entity/ShadowCache";
import type { RendererProps } from "../interface/types";

export { capabilities } from "./capabilities";

export default function ThreeJsRenderer({
  world,
  columns,
  rows,
  cellWidth,
  cellHeight,
  paused: pause,
  shadows = true,
  onReady,
}: RendererProps) {
  const context = useWorld();
  const network = !!world.metadata.network;
  const remote = isRemote(world);
  const paused = pause && !remote;
  const [foreground, setForeground] = useState(() => !document.hidden && (remote || document.hasFocus()));
  useEffect(() => {
    if (!network) return;
    const update = () => setForeground(!document.hidden && (remote || document.hasFocus()));
    update();
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [network, remote]);
  const aspectRatio = cellWidth / cellHeight;
  const dimensions = {
    ...world.metadata.dimensions,
    renderedColumns: columns,
    renderedRows: rows,
    cellWidth,
    cellHeight,
    pixelSize: cellHeight / pixels,
    aspectRatio,
    renderedDiagonal: Math.sqrt(columns ** 2 * aspectRatio + rows ** 2),
  };

  return (
    <WorldProvider value={{ ...context, ecs: world, paused }}>
      <DimensionsContext.Provider value={dimensions}>
        {/* State still applies in an inactive view; it doesn't need a continuous draw loop. */}
        <Canvas
          shadows={shadows ? "basic" : false}
          flat
          frameloop={network && (paused || context.suspended || !foreground) ? "demand" : "always"}
        >
          <LightingContext.Provider value={shadows}>
            <InstanceRoot />
            <ShadowCache />
            <ambientLight intensity={Math.PI * (shadows ? shadowFactor : 1)} />
            <Camera />
            <Systems onReady={onReady} />
          </LightingContext.Provider>
        </Canvas>
      </DimensionsContext.Provider>
    </WorldProvider>
  );
}
