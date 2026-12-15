const assert = require("node:assert/strict");

const verifyRenderer = (compilation, renderer, cheats = false) => {
  const sources = new Set();
  const visited = new Set();
  const visitModule = (module) => {
    if (visited.has(module)) return;
    visited.add(module);
    if (module.resource) sources.add(module.resource.replaceAll("\\", "/"));
    for (const nested of module.modules || []) visitModule(nested);
  };
  const visitCompilation = (result) => {
    for (const chunk of result.chunks)
      for (const module of result.chunkGraph.getChunkModulesIterable(chunk))
        visitModule(module);
    for (const child of result.children) visitCompilation(child);
  };
  visitCompilation(compilation);

  const paths = [...sources];
  if (
    !cheats &&
    paths.some((file) =>
      /\/game\/assets\/(commands|commandItems|kitCommand|kitItems)\.tsx?$/.test(file)
    )
  )
    throw new Error(`${renderer} build includes cheat commands`);
  const includes = (name) => paths.some((file) => file.includes(`/src/renderers/${name}/`));
  if (!includes(renderer))
    throw new Error(`${renderer} build does not contain its renderer`);
  for (const other of ["three-js", "html", "terminal"])
    if (other !== renderer && includes(other))
      throw new Error(`${renderer} build includes ${other}`);
  if (
    renderer !== "three-js" &&
    paths.some((file) =>
      /\/node_modules\/(three\/|three-stdlib\/|@react-three\/|@react-spring\/three\/)/.test(file)
    )
  )
    throw new Error(`${renderer} build includes ThreeJS dependencies`);
};

const configureClientWebpack = (config, { renderer, lowMemory, preview, cheats }) => {
  config.plugins = config.plugins.filter(
    (plugin) => !/^ForkTsChecker/.test(plugin.constructor.name)
  );
  if (renderer) config.plugins.push({
    apply(compiler) {
      compiler.hooks.afterCompile.tap("AliveRendererIsolation", (compilation) => {
        // Child compilers inherit this tap; validate them with the root graph.
        if (compilation.compiler !== compiler || compilation.errors.length)
          return;
        try {
          verifyRenderer(compilation, renderer, cheats);
        } catch (error) {
          compilation.errors.push(error);
        }
      });
    },
  });
  // Share modules even when the page and its workers use different exports.
  config.optimization.splitChunks = { usedExports: false };
  if (!lowMemory) return config;
  config.parallelism = 1;
  config.devtool = false;
  config.cache = false;
  for (const name of ["TerserPlugin", "CssMinimizerPlugin"]) {
    const plugin = config.optimization.minimizer.find(
      (candidate) => candidate.constructor.name === name
    );
    assert.ok(plugin?.options && "parallel" in plugin.options, name);
    plugin.options.parallel = false;
    // Keep Terser's parser, mangling and formatting, but skip the expensive
    // compression pass for previews. Release output keeps CRA's defaults.
    if (preview && name === "TerserPlugin")
      plugin.options.minimizer.options.compress = false;
  }
  return config;
};

module.exports = { configureClientWebpack, verifyRenderer };

if (require.main === module && process.argv.includes("--raw")) {
  process.env.BABEL_ENV = process.env.NODE_ENV = "production";
  require("react-scripts/config/env");
  require("./build-output.cjs").assertBuildOutput(process.env.BUILD_PATH);
  require("react-scripts/scripts/build");
} else if (require.main === module) {
  // Adapt CRA's config in this child only; keep CRA's build and output logic.
  process.env.BABEL_ENV = process.env.NODE_ENV = "production";
  require("react-scripts/config/env");
  require("./build-output.cjs").assertBuildOutput(process.env.BUILD_PATH);
  const configPath = require.resolve("react-scripts/config/webpack.config");
  const createConfig = require(configPath);
  require.cache[configPath].exports = (mode) =>
    configureClientWebpack(createConfig(mode), {
      renderer: process.env.REACT_APP_WIKI === "true" ? undefined : process.env.REACT_APP_RENDERER,
      lowMemory: process.argv.includes("--low-memory"),
      preview: process.env.REACT_APP_PREVIEW === "true",
      cheats: process.env.REACT_APP_ALIVE_CHEATS === "true",
    });
  require("react-scripts/scripts/build");
}
