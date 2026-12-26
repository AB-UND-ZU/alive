# Alive

[![npm](https://img.shields.io/npm/v/alive.game?style=flat-square&logo=npm)](https://www.npmjs.com/package/alive.game)
[![Release](https://img.shields.io/github/v/release/AB-UND-ZU/alive?style=flat-square&logo=github)](https://github.com/AB-UND-ZU/alive/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/AB-UND-ZU/alive/release-check.yml?branch=main&style=flat-square&label=build)](https://github.com/AB-UND-ZU/alive/actions/workflows/release-check.yml)
[![License](https://img.shields.io/github/license/AB-UND-ZU/alive?style=flat-square)](https://github.com/AB-UND-ZU/alive/blob/main/LICENSE)

A browser adventure game made from layered DOS characters and sixteen terminal colors. Built with TypeScript, React, Three.js, and an entity component system.

Available here: [https://alive.game/](https://alive.game/)

[![PLAY](https://raw.githubusercontent.com/AB-UND-ZU/alive/main/media/play.png)](https://alive.game/) [![WIKI](https://raw.githubusercontent.com/AB-UND-ZU/alive/main/media/wiki.png)](https://alive.game/wiki/)

Alternative renderers: [`<HTML/>`](https://alive.game/html/), [`C:\>TERMINAL`](https://alive.game/terminal/)

![Alive title screen](https://raw.githubusercontent.com/AB-UND-ZU/alive/main/media/game.png)

## Play with Node.js

Use Node.js 24 or later. Run `npx alive.game` or `npx alive.game terminal` to play in your terminal.

```sh
npx alive.game
npx alive.game terminal

npx alive.game browser
npx alive.game browser --renderer=threejs

npx alive.game browser --renderer=html

npx alive.game browser --renderer=terminal

npx alive.game wiki
```

The browser defaults to `--renderer=threejs`. It serves the game locally at
`http://127.0.0.1:4183`. Press Ctrl-C to stop the server. The wiki opens online.

## Run from source

```sh
npm ci
npm start
```

The default renderer uses Three.js. Open `http://localhost:3000/html/` for the HTML/SVG renderer, with the same controls and fog of war but no lighting or shadows.

Open `http://localhost:3000/terminal/` for the web Terminal client. It uses a simplified character grid and keyboard controls, with fog of war but no lighting or shadows.

```sh
npm run terminal
```

The terminal renderer also runs over SSH. Use UTF-8 and true color, with at least 33 columns and 24 rows. Ctrl-C saves and exits. See [terminal controls and saves](https://github.com/AB-UND-ZU/alive/blob/main/src/renderers/terminal/index.md).

## Local-network multiplayer

Run the dedicated authoritative host and browser app in separate terminals:

```sh
npm run server
npm start
```

The server prints its LAN WebSocket address and listens on port 3001 by default. Open the game on port 3000, use the in-game **Servers** portal, and enter `localhost:3001` or the printed LAN address. New players create a character through the shared menu's portal. Use separate browser profiles for separate players.

`HOST` and `PORT` configure the server listener; `ALIVE_SERVER_SAVE` selects its save file (default `~/.alive/server.save`). The server stores all characters and worlds. Each browser stores its own reconnect key per server address. Use a local HTTP game address with plain LAN WebSockets; HTTPS pages require a WSS server.

This initial co-op version shares world and quest progress, grants the same quest rewards to every character, and keeps each player's controls and dialogs private. Clients preview movement on the character’s turn clock and keep dialog navigation local. The server decides every outcome. See [multiplayer](src/wiki/content/multiplayer.md), [host implementation](src/engine/network/host.md), and [player input](src/engine/network/input.md).

All clients, including the native terminal, connect through the in-game **Servers** portal. Select **(Add server)**, enter the URL and choose a username when asked. Saved addresses can be entered or erased; erasing an address deletes its reconnect credentials and leaves the character orphaned on the server. Native terminal credentials are stored separately from browser credentials.

## Read and preview the wiki

Player wiki lives in [src/wiki/content/](https://github.com/AB-UND-ZU/alive/blob/main/src/wiki/content/index.md). Technical notes live beside the source files they explain. Both appear as separate chapters in the generated site.

```sh
npm run wiki:dev
```

Open http://127.0.0.1:4173. Edits rebuild and reload the preview automatically. `npm run wiki:build` writes a static site to `.wiki-build/`. See [wiki tools](https://github.com/AB-UND-ZU/alive/blob/main/src/wiki/index.md) for Markdown authoring, imported examples, browser checks, and GitHub Pages deployment.

Wiki builds and previews reuse the committed minimap snapshot. Run `npm run wiki:minimap` only when you want to regenerate it, then review and commit `src/wiki/minimap.json`.

## Static builds and downloads

`npm run build` writes the three browser clients to `build/`. Use
`npm run ci:release` to check and build the full site, including the wiki.
Serve the resulting site with `python3 -m http.server 8000 --directory build`.

Push a tag matching the package version (for example, `v1.1.0`) to publish a release.
Tagged builds are published as [GitHub Releases](https://github.com/AB-UND-ZU/alive/releases).
Each release includes four web ZIPs, a standalone Node.js terminal ZIP,
and a SHA-256 inventory. The release workflow also packs the terminal and
three browser clients into `alive.game` and publishes stable versions to npm
after the GitHub release succeeds. Patch releases share the save format and Updates
history entry of their major/minor release. The Updates list shows the full
build version, release date, and active client.

## Development

Run `npm run hooks` once after cloning to enable the pre-commit lint check.

Start with the [development guidelines](https://github.com/AB-UND-ZU/alive/blob/main/AGENTS.md). Check assumptions against the code, tests or running game. Find the closest example in the code and Development wiki, then make the smallest change that fits the local style. Build every visible game and wiki element from existing DOS characters and stacked sprites. Never add custom CSS or new rendering machinery.

Verify the affected behavior in your worktree. Follow the [merge checks](https://github.com/AB-UND-ZU/alive/blob/main/AGENTS.md#verification) when integrating into local `main`. The [game test guide](https://github.com/AB-UND-ZU/alive/blob/main/src/testing/harness.md) shows how to run one feature file.

## Version bumps

Update `version` and `releaseDate` in `package.json` for every release. Patch releases reuse the existing title images and screenshot.

For major and minor releases only, run `npm run media:titles` to regenerate the transparent `media/title-*.png` images. Requires ImageMagick 7 (`magick`). The script uses the bundled DOS font, game colors, and cell proportions.

For those releases, also capture a fresh [in-game title screen](https://raw.githubusercontent.com/AB-UND-ZU/alive/main/media/game.png) with the new version visible. Wait until the opening visibility animation finishes and the movement hint is fully drawn. Capture a frame with no snow particle covering the hero. Save it as `media/game.png` alongside the other media assets, and inspect both the screenshot and regenerated title images.
