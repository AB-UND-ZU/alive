# Server persistence and credentials

The file selected by `ALIVE_SERVER_SAVE` is a manifest. Its sibling files hold a complete base and subsequent immutable segments. To back up a server, stop it cleanly and copy the manifest and all files sharing its name prefix. Keep the files together when restoring.

The persistence worker reads bounded pages from the [authority](../../src/engine/journal.md). It validates graph links, uses V8 serialization, writes a private temporary file, syncs it and renames it. It checks the stored bytes before atomically publishing a new manifest and syncs directory changes on supported filesystems. A clean checkpoint replaces the chain. Only then can the old files be removed. Missing segments, corrupt bytes or invalid parents stop recovery.

`createCredential` returns a public random account ID, a 256-bit random bearer token and its SHA-256 hash. Return the token only to its owner during account creation. Persist only the ID and hash alongside that account's character binding, never the raw token or the server's account table in a world snapshot. `verifyCredential` validates the bounded token format and compares hashes with a constant-time comparison. Possessing an entity ID or another account's token is insufficient.

The server stores accounts and the hosted world together. On startup it checks the shape of the data before restoring the world. A transient server skips this step.

Run `npm run test:server` for native Node simulation and persistence tests. Temporary test files are created outside the repository and removed afterward.
