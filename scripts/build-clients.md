# Client Builds

`npm run build` builds three independent clients:

| Renderer | Output            | Pages URL          |
| -------- | ----------------- | ------------------ |
| ThreeJS  | `build/`          | `/alive/`          |
| HTML     | `build/html/`     | `/alive/html/`     |
| Terminal | `build/terminal/` | `/alive/terminal/` |

`REACT_APP_RENDERER` selects the renderer at compile time. Each build has its own entry files, lazy chunks and asset paths. The build checks webpack's emitted chunks for the selected renderer and rejects other renderers or ThreeJS dependencies in HTML or Terminal; the check does not need source maps.

Both `npm run build` and `npm run build:ci` run `tsc --noEmit` once, before webpack starts, and then build the selected clients in order. Pass `-- --renderer html` to either command for an HTML-only build. `BUILD_PATH` changes the output root; `PUBLIC_URL` changes the public root. `build:client` runs the underlying CRA build for a single renderer.

`build:ci` disables source maps and webpack's compilation cache, sets `parallelism: 1`, and runs the JavaScript and CSS minifiers without worker pools. Each Node process it launches uses a 704 MiB V8 old-space limit, which is not an aggregate RAM cap; use a container memory limit for the full process tree. If CI has already run `npm run lint` separately, use `DISABLE_ESLINT_PLUGIN=true` on the build command to avoid running lint again inside webpack.

Each client gets a `preview.html` shell for the same renderer. The wiki is built separately into `build/wiki/`. Browser tests serve this combined layout so client links and preview assets use the same folder structure as Pages.
