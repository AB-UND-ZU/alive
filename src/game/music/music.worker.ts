import { musicLayers, renderLayer } from "./synthesis";

globalThis.onmessage = () => {
  for (const name of musicLayers) {
    const layer = renderLayer(name);
    globalThis.postMessage(layer, {
      transfer: layer.channels.map((channel) => channel.buffer),
    });
  }
  globalThis.postMessage(null);
};
