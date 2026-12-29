# Server persistence and credentials

`createPersistence(file)` stores server-owned data with V8 structured serialization, preserving shared objects, cycles and infinite stat caps. It captures data synchronously, orders writes, flushes a private temporary file, and atomically renames that file over the previous save. The dedicated server lends terrain grids and records with scalar fields to the synchronous serializer for the duration of a simulation step. This avoids copying them twice. Nested entity references and built-in signs still use the snapshot substitutions. A failed serialization leaves the previous durable save untouched. Load failures propagate; corrupt data must never silently create a replacement world.

`createCredential` returns a public random account ID, a 256-bit random bearer token and its SHA-256 hash. Return the token only to its owner during account creation. Persist only the ID and hash alongside that account's character binding, never the raw token or the server's account table in a world snapshot. `verifyCredential` validates the bounded token format and compares hashes with a constant-time comparison. Possessing an entity ID or another account's token is insufficient.

The server stores accounts and the hosted world together. On startup it checks the shape of the data before restoring the world. A transient server skips this step.

Run `npm run test:server` for native Node simulation and persistence tests. Temporary test files are created outside the repository and removed afterward.
