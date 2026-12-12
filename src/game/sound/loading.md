# Sound loading

The menu waits for the finite sound catalog to finish loading. The catalog includes every listed preset variant and all four seeds, with duplicate synthesis parameters removed. Startup supplies class movement intervals and the popup opening duration from the existing game data, so footsteps and opening a menu do not require synthesis on their first use. One dedicated worker loads the catalog and transfers its sample buffers back to the main thread for Web Audio playback. The worker terminates before loading completes.

On a secure origin (HTTPS or HTTP on loopback, such as `http://127.0.0.1`), the worker stores the generated catalog in one Cache Storage entry. A table of sample counts precedes the original 32-bit floating-point samples. The worker checks a fingerprint of the ordered synthesis parameters and the catalog revision before reusing the entry. Bump the revision in `catalog.ts` when changing the synthesis algorithm, jsfxr version or binary format. A missing or unreadable entry is regenerated. If the browser denies storage, the generated samples still reach playback.

Unsupported, blocked or failed workers load the same cached catalog on the main thread and yield between synthesis batches on a miss. The catalog promise is shared across callers, so returning to the menu reuses the loaded buffers. Playback does not start background synthesis.

Sounds use the original 44,100 Hz sample rate and oversampling, retaining the high-frequency detail lost at 22,050 Hz. Waveform generation, gain and silent-tail trimming are unchanged. Sounds with additional synthesis parameters outside the catalog are cached on first use.

`createWorker.ts` is a browser bootstrap: Webpack resolves its `import.meta.url` when bundling the worker. Jest mocks this adapter, and its CommonJS coverage instrumentation cannot parse that module URL syntax, so the adapter is explicitly excluded from Istanbul coverage. `loading.test.ts` covers worker messages, termination, failure and fallback. The sound-worker browser test starts with no stored catalog, checks that the real worker synthesizes and stores the samples, then changes one stored sample and checks that the next page load returns the changed bytes.

Jest gameplay tests inspect `playedSounds`. Playback and loading tests use one-sample buffers. Catalog tests use small, known samples to check cache hits, invalidation and storage failures. Waveform tests opt into jsfxr.

Playwright tests exercise the production bundle. The default interaction fixture skips expensive audio synthesis at the worker message boundary and leaves other workers, including level generation, alone. Native audio tests opt out of that shortcut. The Sounds page test seeds randomness for the Move button click and checks the samples that Web Audio actually schedules. Run the browser audio checks over HTTPS or loopback HTTP so Cache Storage and sample hashing are available.
