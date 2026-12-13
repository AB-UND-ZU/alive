# Client Builds

`npm run build` builds three independent clients:

| Renderer | Output            | Site route  |
| -------- | ----------------- | ------------ |
| ThreeJS  | `build/`          | `/`          |
| HTML     | `build/html/`     | `/html/`     |
| Terminal | `build/terminal/` | `/terminal/` |

`REACT_APP_RENDERER` selects the renderer at compile time. Each build has its own entry files, lazy chunks and asset paths. The build checks webpack's emitted chunks for the selected renderer and rejects other renderers or ThreeJS dependencies in HTML or Terminal; the check does not need source maps.

Both `npm run build` and `npm run build:ci` run `tsc --noEmit` once, before webpack starts, and then build the selected clients in order. Pass `-- --renderer html` to either command for an HTML-only build. `BUILD_PATH` selects a directory under the dedicated build output roots; `PUBLIC_URL` changes the public root. `build:client` runs the underlying CRA build for a single renderer.

`build:ci` disables source maps and webpack's compilation cache, sets `parallelism: 1`, and runs the JavaScript and CSS minifiers without worker pools. Each Node process it launches uses a 704 MiB V8 old-space limit, which is not an aggregate RAM cap; use a container memory limit for the full process tree. If CI has already run `npm run lint` separately, use `DISABLE_ESLINT_PLUGIN=true` on the build command to avoid running lint again inside webpack.

A complete site adds `build/wiki/` and the preview entry pages used by the wiki.

## Preview and release

- `npm run build:preview:three-js`, `npm run build:preview:html`, `npm run build:preview:terminal`, and `npm run build:preview:wiki` each build one entry into `.preview-build/<target>/`. Open `/`, `/html/`, `/terminal/`, or `/wiki/` respectively. These are isolated artifacts: do not replace a complete hosted site with one. To test links and embedded scenes across entries, use `npm run build:preview` (`.preview-build/site/`). The shared HTML template adds `noindex, nofollow` only for preview builds; no deployment recipe needs to rewrite the output. This is not access control.
- GitHub's Preview builds workflow compares the checked-out tree with the base commit and emits only affected entries as separate artifacts. An unknown base or an input shared by all entries selects all four. `node scripts/preview-targets.mjs <base> [head]` shows the same selection locally. The source change can also affect the wiki: renderer TypeScript contributes to generated wiki references.
- `npm run ci:check` checks types, lint and build/wiki tooling without a browser. `npm run ci:release` runs those checks, covers the ordinary and slow Jest suites, builds a single release using normal webpack settings, tests it in Chromium, and verifies wiki reloads in a separate dev server. Run `npm run test:generation` manually when needed; no automatic workflow invokes it.
- CI installs locked npm dependencies and Chromium before invoking `ci:release`; use `sh scripts/install-browser.sh --with-deps` only on images lacking its system libraries. On a prepared builder with CPU and RAM headroom, `ALIVE_CI_WORKERS=2 npm run ci:release` runs the same Jest and browser tests with up to two workers per phase. It does not change coverage thresholds or parallelize the dev server. Release paths default to the site root. The release output is `build/` (or `BUILD_PATH=release`). Use `npm run ci:release:throttled` on a smaller builder to run the same gate with the low-memory compiler settings for all four entries. Browser tests serve that output without building it. Publish only after the release gate passes for the same commit, and never publish a sound-stub fixture or partial preview as production.

On a Node 24 managed builder, the full preview recipe is `npm ci --no-audit --no-fund && npm run build:preview`; publish `.preview-build/site`. For root production use `npm ci --no-audit --no-fund && sh scripts/install-browser.sh --with-deps && BUILD_PATH=release npm run ci:release` and publish `release` only after success.

Pushes to `main` and `ci/release/**` run the release checks. The gate’s
29-minute deadline starts after dependency and browser setup.

Pushing a version tag such as `v1.4.0` runs the same gate at the tagged
commit and packages a GitHub Release. The workflow verifies the tag’s commit
before publishing, and checks the uploaded files against the local copies.
A failed upload or verification leaves the release in draft.

The Three.js ZIP supplies the root of the site. Extract the HTML,
Web Terminal, and wiki ZIPs under `html/`, `terminal/`, and `wiki/`
respectively, preserving their contents. The Node terminal ZIP runs
separately with Node.js 24 and its bundled lockfile.
`release-assets.json` records the tag, source commit, and SHA-256 of each ZIP.

The site is hosted at [alive.game](https://alive.game/). GitHub Pages
publishes only the legacy homepage redirect.
