# Development guidelines

Alive is a browser adventure game built with TypeScript, React, Three.js and an entity component system (ECS).

## Work in the local style

- Inspect the surrounding code, relevant tests and Development wiki first. Find a working example of the same behavior and follow its helpers, naming, formatting and structure.
- Identify the smallest change that satisfies the request. Reuse existing helpers, factories, sprites and balancing data. Introduce a helper only when it simplifies the implementation.
- **Every visible element in the game and wiki must use the existing DOS characters and stacked text sprites.** This includes controls, text, borders, highlights and masks. Use the existing palette, half-blocks and UI components. Never add custom CSS, glyphs, fonts, shapes, clipping, drawing primitives or rendering machinery.
- Keep game rules in the engine or balancing files. Explain why only when the code needs it. Use plain English in wiki and UI text.
- Verify assumptions against the code, tests or running game before acting on them or stating them in a reply.

## Repository contents

- Keep temporary scripts, profiling experiments, benchmark bundles, investigation screenshots and research reports outside the repository and its worktrees, for example in a task directory under `/tmp`. Do not commit them.
- Keep only maintained game code, media, wiki content, implementation documentation and required build/test tooling in the repository. Remove investigation artifacts from earlier work when cleaning up.

## Verification

**Before starting work**, rebase your worktree branch onto the latest local `main` with `git rebase main`.

**During development**, each agent works independently in its own worktree. Before committing, run only the checks for the affected behavior. Reserve broad suites for integration. The pre-commit hook lints staged source files only.

- Run a single Jest file with `npm test -- --watchAll=false --runInBand --runTestsByPath <file>` or lint a file with `npx --no-install eslint <file> --max-warnings=0`. Run `npm run typecheck` separately when types or module boundaries change.
- Run a focused Playwright spec with `PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 npm run wiki:test:browser -- <spec>`. Use a preview that serves the routes that spec needs. The browser runner never builds a site; omit `PLAYWRIGHT_BASE_URL` to serve prebuilt files instead. Use `npm run wiki:test:reload` only for development reload behavior.
- Build just the affected preview with `npm run build:preview:<target>` (`three-js`, `html`, `terminal` or `wiki`). Use `npm run build:preview` when you need all entries and cross-links. These commands do not run the test suites.

- Test observable features and relevant failure cases. Update existing tests when behavior changes. A manual check can cover a small behavior adjustment. Record the steps and result.
- The user runs persistent game and wiki servers in their own worktree terminal. Reuse a running preview for that worktree when available. If a check needs a temporary server, stop it and its child processes as soon as the check ends, including after failure or interruption. Only leave a server running when the user explicitly asks. Leave servers started by others alone.
- For visual changes, capture a reference and inspect the result on desktop and a small screen, including the affected interaction states.
- For prose and link edits, read the changed text and follow its links. For wiki pages, check the page in the local preview and verify any changed source metadata.

**When merging to local `main`**, rebase onto the current `main`, resolve conflicts, then run the applicable checks once on the rebased tree, in order:

1. For game code or game tests, run `npm run check:fast`, then `npm run test:slow`.
2. If level generation or its fixtures changed, manually run `npm run test:generation`. It is never part of automatic CI.
3. If the change affects the published site, build and test the affected entries. Use `npm run ci:release` for the whole release gate, not separate checks plus a second site build.
4. Integrate with `git merge --ff-only`. If `main` advances, rebase again and recheck what the new base affects.
5. After merging, clean up your worktree and verify that `git status --short` is empty. Preserve any unrelated changes.

Prose-only merges use the text and link checks above. Main CI runs all non-generation game tests with coverage, tool checks and wiki browser checks before publishing. Report the checks run and any limits.

## Find the right place

- `src/engine/components/`: component data and types.
- `src/engine/systems/`: game rules. System order is set in `src/engine/ecs.ts`.
- `src/bindings/creation.ts`: cell legend and entity creation.
- `src/game/balancing/`: class stats, equipment, recipes and resource data.
- `src/game/assets/`: layered character sprites, colors, text and sequences.
- `src/game/levels/`: menu, tutorial dungeon and generated island.
- `src/components/`: React rendering and controls.
- `src/testing/`: existing deterministic world and rendering helpers. Prefer these for game feature tests.

## Saved data

- When a change affects existing games, compare the last released save with the current factory. Check what the snapshot stores, including popup deals and text, quest targets, equipment, AI and timers.
- Put each conversion in the prepared next release file, `src/game/saves/upgrades/<version>.ts`. Register the file in `src/game/saves/upgrades.ts` and run it only during that upgrade. Preserve player progress, stock and entity references. Test a released save shape through upgrade and reload. See [Saved games](src/game/saves/index.md#upgrading-saves).
- When adding an upgrade, tell the user in chat which saved data will change and in which version. Keep the current package version unless a release is requested.
- Before pushing, check the outgoing changes for features with save upgrades. If the package version is still below an upgrade’s target, tell the user the upgrade will not run yet and ask whether to push anyway. Wait for explicit confirmation before pushing.

## Version bumps

- Update `version` and `releaseDate` in `package.json` for every release. Keep the existing title images and screenshot for patch releases.
- For major and minor releases only, regenerate the title images with `npm run media:titles` and capture a fresh in-game title-screen screenshot with the new version visible and save it as `media/game.png`. Wait until the opening visibility animation finishes and the movement hint is fully drawn. Capture a frame with no snow particle covering the hero. Keep it alongside the other media assets and preserve the README image link to it. Inspect the regenerated images and screenshot before finishing.

## Keep wiki current

- Put player-facing feature wiki in `src/wiki/content/` as Markdown.
- Put important implementation details beside the source file as `filename.md`, for example `src/engine/ecs.md` for `ecs.ts`.
- Use separate player and development chapters in the wiki UI.
- Check claims against current code and the game. Clearly identify unavailable or experimental features; do not present design plans as playable features.
- Reference interactive scenes with fenced `scene` blocks. Import game code or data in the scene implementation rather than copying rules or recipe tables.
- Match the game's DOS font, terminal palette, character sprites and box borders using simple HTML. Preserve keyboard access, readable contrast and responsive layouts.
- Rebuild `src/wiki/minimap.json` with `npm run wiki:minimap` only when explicitly requested. Normal builds and previews use the committed snapshot.
- See `src/wiki/index.md` for authoring, local preview and deployment.
