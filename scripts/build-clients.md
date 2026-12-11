# Client Builds

`npm run build` builds three independent clients:

| Renderer | Output            | Pages URL          |
| -------- | ----------------- | ------------------ |
| ThreeJS  | `build/`          | `/alive/`          |
| HTML     | `build/html/`     | `/alive/html/`     |
| Terminal | `build/terminal/` | `/alive/terminal/` |

`REACT_APP_RENDERER` selects the renderer at compile time. Each build has its own entry files, lazy chunks and asset paths. The build checks webpack's emitted chunks for the selected renderer and rejects other renderers or ThreeJS dependencies in HTML or Terminal; the check does not need source maps.

Both `npm run build` and `npm run build:ci` run `tsc --noEmit` once, before webpack starts, and then build the selected clients in order. Pass `-- --renderer html` to either command for an HTML-only build. `BUILD_PATH` selects a directory under the dedicated build output roots; `PUBLIC_URL` changes the public root. `build:client` runs the underlying CRA build for a single renderer.

`build:ci` disables source maps and webpack's compilation cache, sets `parallelism: 1`, and runs the JavaScript and CSS minifiers without worker pools. Each Node process it launches uses a 704 MiB V8 old-space limit, which is not an aggregate RAM cap; use a container memory limit for the full process tree. If CI has already run `npm run lint` separately, use `DISABLE_ESLINT_PLUGIN=true` on the build command to avoid running lint again inside webpack.

Each client gets a `preview.html` shell for the same renderer. A complete site also contains `build/wiki/`.

## Preview and release

- `npm run build:preview:three-js`, `npm run build:preview:html`, `npm run build:preview:terminal`, and `npm run build:preview:wiki` each build one entry into `.preview-build/<target>/`. Open `/`, `/html/`, `/terminal/`, or `/wiki/` respectively. These are isolated artifacts: do not replace a complete hosted site with one. To test links and embedded scenes across entries, use `npm run build:preview` (`.preview-build/site/`). The shared HTML template adds `noindex, nofollow` only for preview builds; no deployment recipe needs to rewrite the output. This is not access control.
- GitHub's Preview builds workflow compares the checked-out tree with the base commit and emits only affected entries as separate artifacts. An unknown base or an input shared by all entries selects all four. `node scripts/preview-targets.mjs <base> [head]` shows the same selection locally. The source change can also affect the wiki: renderer TypeScript contributes to generated wiki references.
- `npm run ci:check` checks types, lint and build/wiki tooling without a browser. `npm run ci:release` runs those checks, covers the ordinary and slow Jest suites, builds a single low-memory release, tests it in Chromium, and verifies wiki reloads in a separate dev server. Run `npm run test:generation` manually when needed; no automatic workflow invokes it.
- CI installs locked npm dependencies and Chromium before invoking `ci:release`; use `sh scripts/install-browser.sh --with-deps` only on images lacking its system libraries. On a prepared builder with CPU and RAM headroom, `ALIVE_CI_WORKERS=2 npm run ci:release` runs the same Jest and browser tests with up to two workers per phase. It does not change coverage thresholds or parallelize the dev server. `PUBLIC_URL=/alive` selects GitHub Pages; use `/` for root hosting. The release output is `build/` (or `BUILD_PATH=release`). Browser tests serve that output without building it. Publish only after the release gate passes for the same commit, and never publish a sound-stub fixture or partial preview as production.

On a Node 24 managed builder, the full preview recipe is `npm ci --no-audit --no-fund && npm run build:preview`; publish `.preview-build/site`. For root production use `npm ci --no-audit --no-fund && sh scripts/install-browser.sh --with-deps && BUILD_PATH=release npm run ci:release` and publish `release` only after success.

A push to `ci/release/**` runs the same GitHub Pages gate without publishing. The gate's 29-minute deadline starts after dependency and browser setup; only `main` can publish the checked artifact.
