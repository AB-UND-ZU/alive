# Renderer interface

The engine owns entities, rules, fog visibility and animation time. Renderers read that state and present the same game through their own React host. Lighting and shadows are optional presentation features; fog visibility remains part of the game.

The [simulation clock](clock.md) runs solo inputs and game deadlines independently of display refresh. Renderers sample animations at `metadata.renderTime`. A solo pause stops game time.

`collectScene(world, viewport, castableQuadrants)` enumerates the cells around the viewpoint, including motion overscan, wrapped map copies and projectiles. Keep the projectile quadrant record across frames so a moving projectile does not jump between wrapped copies. A targeted storm can contribute a wrapped copy of its anchor even when the anchor is off screen: the confirmed drop offsets decide which copies are needed. The renderer does not choose where a drop lands or when it changes the terrain. Ambient flakes and rain are separate presentation. Renderers decide how to present each returned entity and its fog state.

The testing renderer exposes the same clock and `step(frames)`. It starts without the browser's initial update so each requested step advances exactly once. Logic tests can run the world without mounting React, WebGL or a visual renderer. Tests of visual placement, controls and host rendering remain with the corresponding renderer.

## Shared data

`dimensions.ts` owns cell proportions and viewport calculations without React. Browser sizing supplies the screen dimensions; imports without a browser use an 80 by 24 character screen. `platform.ts` exposes touch detection without requiring `window`.

Keyboard layout and package version text live in `game/assets/keyboard.ts` and `game/assets/version.ts`. Engine code imports these data modules rather than the browser keyboard or world components. `segments.ts` owns sprite composition and draw heights shared by renderers. Motion configuration still uses spring types, with no runtime Three.js import.
