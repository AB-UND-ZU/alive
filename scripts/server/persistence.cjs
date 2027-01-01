const {
  randomBytes,
  randomUUID,
  createHash,
  timingSafeEqual,
} = require("node:crypto");
const { Worker } = require("node:worker_threads");
const checkpoint = require("./checkpoint.cjs");

const hash = (token) => createHash("sha256").update(token).digest("hex");
exports.createCredential = () => {
  const token = randomBytes(32).toString("base64url");
  return { id: randomUUID(), token, hash: hash(token) };
};
exports.verifyCredential = (expectedHash, token) => {
  if (
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    typeof expectedHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(expectedHash)
  )
    return false;
  return timingSafeEqual(
    Buffer.from(expectedHash, "hex"),
    Buffer.from(hash(token), "hex")
  );
};

// Standalone store for complete records. Hosted saves always use the worker.
exports.createPersistence = file => {
  let pending = Promise.resolve();
  return {
    save(data) {
      const detached = structuredClone(data);
      pending = pending.catch(() => {}).then(() => checkpoint.commit(file, detached));
      return pending;
    },
    async load() {
      await pending.catch(() => {});
      return checkpoint.load(file);
    },
  };
};

exports.createWriter = file => {
  let worker, abort;
  const write = (capture, parent) => new Promise((resolve, reject) => {
    const { cuts, data } = capture;
    const headers = cuts.map(cut => cut.header);
    let realm = 0, cursor, released = false;
    let handoffMs = 0, longestPageMs = 0, pages = 0;
    const release = () => {
      if (!released) for (const cut of cuts) cut.finish();
      released = true;
    };
    const finish = (error, result) => {
      if (abort !== fail) return;
      abort = undefined;
      release();
      worker?.removeListener("message", message);
      if (error) {
        const old = worker;
        worker = undefined;
        void old?.terminate();
        reject(error);
      } else resolve({ ...result, handoffMs, longestPageMs, pages });
    };
    const fail = error => finish(error);
    function message(reply) {
      if (reply.error) return fail(new Error(reply.error));
      if (reply.result) return finish(null, reply.result);
      try {
        const started = performance.now();
        while (realm < cuts.length) {
          cursor ??= cuts[realm].read();
          const rows = [];
          let done = false;
          while (rows.length < 384) {
            const item = cursor.next();
            if (item.done) { done = true; break; }
            rows.push(item.value);
            if (!(rows.length % 32) && performance.now() - started > 0.65) break;
          }
          if (rows.length) worker.postMessage({ realm, rows });
          if (done) { realm++; cursor = undefined; }
          if (rows.length) {
            const elapsed = performance.now() - started;
            handoffMs += elapsed;
            longestPageMs = Math.max(longestPageMs, elapsed);
            pages++;
            return;
          }
        }
        release();
        worker.postMessage({ end: true });
      } catch (error) { fail(error); }
    }
    abort = fail;
    try {
      if (!worker) {
        const thread = new Worker(require.resolve("./writer.cjs"), { workerData: file });
        worker = thread;
        thread.on("error", error => { if (worker === thread) abort?.(error); });
        thread.on("exit", code => {
          if (worker !== thread) return;
          worker = undefined;
          abort?.(new Error("Save worker exited: " + code));
        });
      }
      worker.on("message", message);
      worker.postMessage({ data, headers, parent });
    } catch (error) { fail(error); }
  });
  return {
    write,
    async close() {
      const thread = worker;
      if (abort) abort(new Error("Save worker stopped"));
      else if (thread) await thread.terminate();
    },
  };
};
