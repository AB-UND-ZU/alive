# Testing renderer

`createTestingRenderer(world)` preserves the historical 30 Hz cadence for frame-indexed comparisons. `step(frames)` advances that number of fixed updates. Use the [game clock](../interface/clock.md) for tests of scheduled play and event timing.

The deterministic helpers in `src/testing/harness.ts` use this adapter for game rules, interactions and timing tests. Tests of Three.js object placement and browser UI use their corresponding rendering helpers.
