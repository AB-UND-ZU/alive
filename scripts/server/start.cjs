const { parseAdmins } = require("./administration.cjs");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir, homedir, networkInterfaces } = require("node:os");
const path = require("node:path");
const { buildServer } = require("./build.cjs");
const { createGameServer } = require("./transport.cjs");

(async () => {
  const args = process.argv.slice(2);
  const transient = args.includes("--transient");
  const adminIds = parseAdmins(args.filter((arg) => arg !== "--transient"));
  const host = process.env.HOST || (transient ? "127.0.0.1" : "0.0.0.0");
  if (transient && (host !== "127.0.0.1" || adminIds.length))
    throw new Error("Transient servers require IPv4 loopback and no admins");
  const directory = await mkdtemp(path.join(tmpdir(), "alive-server-"));
  let server;
  try {
    const outfile = path.join(directory, "engine.cjs");
    await buildServer({
      stdin: {
        contents: `export {createHost} from "./src/engine/network/host";
        export {parseClientMessage} from "./src/engine/network/protocol";
        export {createCommandLedger} from "./src/engine/network/commandLedger";
        export {createBudget} from "./src/engine/network/commandSession";
        export {encodeWireState} from "./src/engine/network/codec";`,
        resolveDir: path.resolve(__dirname, "../.."),
        loader: "ts",
      },
      outfile,
    });
    const file = transient ? undefined : path.resolve(
      process.env.ALIVE_SERVER_SAVE ||
        path.join(homedir(), ".alive", "server.save")
    );
    server = await createGameServer({
      engine: require(outfile),
      adminIds,
      onPlayer: ({ id, username }) =>
        console.log(`Player: ${username} (${id})`),
      file,
      host,
      port: Number(process.env.PORT || 3001),
      transient,
      wireVersion: 2,
    });
    console.log(`Alive server: ws://${transient ? "127.0.0.1" : "localhost"}:${server.address.port}`);
    if (transient) console.log("Transient session: no server save");
    else {
      for (const addresses of Object.values(networkInterfaces()))
        for (const address of addresses || [])
          if (address.family === "IPv4" && !address.internal)
            console.log(`LAN: ws://${address.address}:${server.address.port}`);
      console.log(`Server save: ${file}`);
    }
    let closing = false;
    const close = async () => {
      if (closing) return;
      closing = true;
      try {
        await server.close();
        await rm(directory, { recursive: true, force: true });
      } catch (error) {
        console.error(error);
        process.exitCode = 1;
      }
    };
    process.once("SIGINT", close);
    process.once("SIGTERM", close);
  } catch (error) {
    await server?.close();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
