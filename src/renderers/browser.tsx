import { ComponentType, lazy, LazyExoticComponent, Suspense } from "react";
import type { RendererProps } from "./interface/types";
import { clientRenderer } from "./interface/platform";

let Renderer: LazyExoticComponent<ComponentType<RendererProps>>;
if (
  process.env.NODE_ENV === "development" ||
  process.env.REACT_APP_WIKI === "true"
) {
  Renderer =
    clientRenderer() === "html"
      ? lazy(() => import("./html"))
      : lazy(() => import("./three-js"));
} else if (process.env.REACT_APP_RENDERER === "html") {
  Renderer = lazy(() => import("./html"));
} else {
  Renderer = lazy(() => import("./three-js"));
}

export default function BrowserRenderer(props: RendererProps) {
  return (
    <Suspense fallback={null}>
      <Renderer {...props} />
    </Suspense>
  );
}
