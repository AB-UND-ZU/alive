import score from "./alive.json";
import { MusicLayer, MusicSamples, renderLayer } from "./synthesis";

// Bump when music synthesis or the packed format changes.
const revision = 1;

type GzipStream = new (format: "gzip") => ReadableWritablePair<Uint8Array, Uint8Array>;

export async function musicLayerLoader() {
  const { CompressionStream, DecompressionStream } = globalThis as typeof globalThis & {
    CompressionStream?: GzipStream;
    DecompressionStream?: GzipStream;
  };
  if (!CompressionStream || !DecompressionStream) return renderLayer;
  let cache: Cache;
  let fingerprint: string;
  try {
    cache = await caches.open("alive-sounds");
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(score))
    );
    fingerprint = `${revision}-${new Uint8Array(digest).join(".")}`;
  } catch {
    return renderLayer;
  }

  return async (name: MusicLayer): Promise<MusicSamples> => {
    const key = `/__alive__/music/${name}`;
    try {
      const stored = await cache.match(key);
      if (stored?.body && stored.headers.get("X-Alive-Music") === fingerprint) {
        const { rate, count, pan } = JSON.parse(stored.headers.get("X-Alive-Layer") || "{}");
        const decoded = new Response(stored.body.pipeThrough(new DecompressionStream("gzip")));
        const data = new Float32Array(await decoded.arrayBuffer());
        if ((count === 1 || count === 2) && rate > 0 && data.length && data.length % count === 0) {
          const length = data.length / count;
          const channels = Array.from({ length: count }, (_, i) =>
            data.subarray(i * length, (i + 1) * length)
          );
          return { name, rate, channels, pan };
        }
      }
    } catch {
      // An unreadable layer can be regenerated independently.
    }

    const layer = renderLayer(name);
    const { channels, rate, pan } = layer;
    try {
      const encoded = new Blob(channels).stream().pipeThrough(new CompressionStream("gzip"));
      await cache.put(key, new Response(encoded, {
        headers: {
          "X-Alive-Music": fingerprint,
          "X-Alive-Layer": JSON.stringify({ rate, count: channels.length, pan }),
        },
      }));
    } catch {
      // Playback still works when storage is unavailable or full.
    }
    return layer;
  };
}
