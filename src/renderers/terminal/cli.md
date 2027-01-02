# Native terminal entry point

A Node worker runs the shared level generator and sends the completed snapshot to the terminal session. `runTerminal` connects stdin, stdout, resize events,
the event-driven clock and filesystem saves to the terminal React renderer.
See [Terminal renderer](./index.md) for commands and keys.

Pause, Resume, Menu and Save use the same engine save and level callbacks.
Save errors remain visible in the pause overlay. Loading attaches a fresh
input controller and frame clock to the restored world. The viewport dimensions
are shared with the renderer so camera framing and terminal bounds agree.

The in-game Servers portal lists saved addresses and connects through the shared WebSocket client. A saved reconnect token restores the same character; new unnamed clients receive the in-game name prompt. Tokens are written atomically to `$XDG_DATA_HOME/alive/servers.json`, defaulting to `~/.local/share/alive/servers.json`. Remote sessions disable local saves and run only presentation frames. Menu disconnects and restores the local menu. The in-game Servers portal uses these same callbacks.

`emitTerminalKeys` uses a 50 ms Escape decoder timeout: a bare Escape closes promptly while split arrow-key sequences are still recognized.

`--frames` emits ANSI on a TTY and plain text when redirected. `--color` and
`--plain` override that choice. `--test` enables the engine's test commands when `ALIVE_CHEATS=true`.

Interactive audio uses native Web Audio, playing the normal game sounds on the host machine. Pause mutes the shared gain; quitting releases the audio device.

The build wrapper bundles this entry point to a temporary directory and
removes the bundle on exit. Node keeps localStorage in `terminal.storage` beside `terminal.save`,
so erasing the save preserves unlocked classes. Browser CSS is omitted. The wrapper leaves jsfxr
external for its CommonJS initialization, and native Web Audio external so it
can load its platform binary.

Before opening the interactive screen, the client preloads the same sound catalog as the browser, including class movement speeds and popup timing. First-use playback does not need to synthesize these sounds.

Sound preparation draws the music-note glyph and catalog progress inside the native frame before input starts. It does not print a separate line into the terminal scrollback.
