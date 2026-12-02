export const createSoundWorker = (kind: "effects" | "music" = "effects") =>
  typeof Worker === "undefined"
    ? undefined
    : kind === "music"
    ? new Worker(new URL("../music/music.worker.ts", import.meta.url))
    : new Worker(new URL("./synthesis.worker.ts", import.meta.url));
