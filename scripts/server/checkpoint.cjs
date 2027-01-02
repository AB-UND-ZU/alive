const { createHash, randomUUID } = require("node:crypto");
const { mkdir, open, readFile, rename, rm } = require("node:fs/promises");
const path = require("node:path");
const { serialize, deserialize } = require("node:v8");
const { restoreGraphs } = require("../../src/engine/saveGraph.ts");

const checksum = bytes => createHash("sha256").update(bytes).digest("hex");

async function replace(file, bytes) {
  const temporary = file + "." + randomUUID() + ".tmp";
  let handle;
  try {
    handle = await open(temporary, "wx", 0o600);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporary, file);
  } finally {
    await handle?.close();
    await rm(temporary, { force: true });
  }
}

async function syncDirectory(file) {
  if (process.platform === "win32") return;
  const directory = await open(path.dirname(file), "r");
  try { await directory.sync(); }
  finally { await directory.close(); }
}

async function manifest(file) {
  let bytes;
  try { bytes = await readFile(file); }
  catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  const root = deserialize(bytes);
  if (!Array.isArray(root?.chain) || !root.chain.length ||
      checksum(JSON.stringify(root.chain)) !== root.digest)
    throw new Error("Invalid save manifest");
  return root.chain;
}

const filename = (file, entry) => {
  if (!/^[a-f0-9-]{36}$/.test(entry.name)) throw new Error("Invalid save filename");
  return file + "." + entry.name;
};

async function readSegment(file, entry) {
  const bytes = await readFile(filename(file, entry));
  if (checksum(bytes) !== entry.digest) throw new Error("Corrupt save segment");
  const result = deserialize(bytes);
  if (result.commit !== entry.commit) throw new Error("Invalid save commit");
  return result;
}

async function load(file) {
  const chain = await manifest(file);
  if (!chain) return;
  const segments = [];
  let last;
  for (const entry of chain) {
    last = await readSegment(file, entry);
    if (last.graph) segments.push(last.graph);
  }
  if (!segments.length && chain.length === 1) return last.data;
  if (segments.length !== chain.length) throw new Error("Incomplete save chain");
  const snapshots = restoreGraphs(segments);
  const { accounts, progress, realms } = last.data;
  if (realms.length !== snapshots.length) throw new Error("Missing saved realm");
  return { accounts, world: {
    ...progress,
    realms: realms.map((realm, i) => ({ ...realm, snapshot: snapshots[i] })),
  } };
}

// Only the manifest names committed segments. A crash before its replacement
// leaves an unreferenced file, never a partially updated world or account.
async function commit(file, data, graph, boundary = () => {}) {
  await mkdir(path.dirname(file), { recursive: true });
  const previous = await manifest(file) || [];
  const prior = previous.at(-1)?.commit ?? 0;
  const incremental = graph && graph.parent !== null;
  if (incremental && graph.parent !== prior) throw new Error("Stale save parent");
  const commit = prior + 1;
  if (graph) graph.commit = commit;
  const start = performance.now();
  const bytes = serialize({ data, graph, commit });
  const encoded = performance.now();
  const entry = { name: randomUUID(), commit, digest: checksum(bytes) };
  const chain = incremental ? [...previous, entry] : [entry];
  const target = filename(file, entry);
  let published = false;
  try {
    await boundary("beforeSegment");
    await replace(target, bytes);
    await syncDirectory(file);
    await boundary("afterSegment");
    // The worker validated roots and followed every newly assigned link as
    // pages arrived. Verify the bytes without allocating a second world here.
    if (checksum(await readFile(target)) !== entry.digest)
      throw new Error("Checkpoint verification failed");
    const root = serialize({ chain, digest: checksum(JSON.stringify(chain)) });
    await boundary("beforeManifest");
    await replace(file, root);
    published = true;
    await syncDirectory(file);
    await boundary("afterManifest");
    if (!incremental) for (const old of previous)
      await rm(filename(file, old), { force: true }).catch(error => console.error("Save cleanup failed", error));
    return { commit, bytes: bytes.length + root.length, encodeMs: encoded - start,
      storageMs: performance.now() - encoded, segments: chain.length };
  } finally {
    if (!published) await rm(target, { force: true });
  }
}

module.exports = { load, commit };
