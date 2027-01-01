const { parentPort, workerData } = require("node:worker_threads");
const { commit } = require("./checkpoint.cjs");

let pending, cpu;
parentPort.on("message", async message => {
  try {
    if (message.headers) {
      cpu = process.threadCpuUsage?.();
      const { data, parent, headers } = message;
      pending = { data, graph: { parent, headers, pages: [] } };
    } else if (message.end) {
      const { data, graph } = pending;
      pending = undefined;
      const result = await commit(workerData, data, graph);
      if (cpu) result.cpu = process.threadCpuUsage(cpu);
      parentPort.postMessage({ result });
      return;
    } else pending.graph.pages.push(message);
    parentPort.postMessage({ pull: true });
  } catch (error) {
    pending = undefined;
    parentPort.postMessage({ error: error.message });
  }
});
