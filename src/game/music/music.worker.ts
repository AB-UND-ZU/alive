import { musicLayers } from "./synthesis";
import { musicLayerLoader } from "./catalog";

globalThis.onmessage = async () => {
  try {
    const load = await musicLayerLoader();
    for (const name of musicLayers) {
      const layer = await load(name);
      globalThis.postMessage(layer, {
        transfer: Array.from(new Set(layer.channels.map((channel) => channel.buffer))),
      });
    }
    globalThis.postMessage(null);
  } catch {
    globalThis.postMessage(false);
  }
};
