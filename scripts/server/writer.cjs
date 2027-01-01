const { parentPort, workerData } = require("node:worker_threads");
const { commit } = require("./checkpoint.cjs");

const { traverse } = require("../../src/engine/saveGraph.ts");
let pending, cpu, traversal;
parentPort.on("message", async message => {
  try {
    if (message.headers) {
      cpu = process.threadCpuUsage?.();
      const { data, parent, headers } = message;
      traversal = traverse(headers);
      pending = { data, graph: { parent, headers, pages: traversal.pages } };
    } else if (message.end) {
      const { data, graph } = pending;
      traversal = pending = undefined;
      const result = await commit(workerData, data, graph);
      if (cpu) result.cpu = process.threadCpuUsage(cpu);
      parentPort.postMessage({ result });
      return;
    } else traversal.receive(message);
    parentPort.postMessage({ pull: traversal.pull() });
  } catch (error) {
    pending = undefined;
    parentPort.postMessage({ error: error.message });
  }
});
