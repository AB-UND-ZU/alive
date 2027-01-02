export const createSaveWorker = () => typeof Worker === "undefined"
  ? undefined
  : new Worker(new URL("./save.worker.ts", import.meta.url));
