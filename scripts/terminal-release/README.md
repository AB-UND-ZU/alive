# Alive for Node.js

Install Node.js 24. On Linux, audio uses JACK or PipeWire with JACK support.
Open a UTF-8 terminal with at least 33 columns and 24 rows.

From the extracted directory, run:

```sh
npm ci
npm start
```

Use arrows or WASD to move, Enter to interact, and Ctrl-C to save and exit.
Saves live in `$XDG_DATA_HOME/alive/`, or `~/.local/share/alive/` by default.

To print one frame without opening an interactive session, run
`npm start -- --frames 1 --plain`. See [Terminal controls](https://alive.game/wiki/development/renderers/terminal/index.html).
