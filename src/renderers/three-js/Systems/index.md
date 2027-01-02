# Systems Renderer

Starts the solo [game clock](../../interface/clock.md) while the world is running and stops it during a solo pause or level load. A remote replica advances its presentation clock even behind the pause screen. The server runs gameplay systems.

The same component renders entities around the viewpoint and applies screen shake after new damage. Loading a hero seeds the damage counter, so old hits do not shake a restored game. A viewpoint jump resets overscan immediately.

Shadow casters come from circular visibility traces at the hero's cell and its four cardinal neighbors. This prepares blockers before animated movement reaches the next cell, including frames before React commits the new position. The combined footprint is cached until the hero, position, light radius or opaque geometry changes. Unrelated generations and blocked input reuse it. Camera bounds still use `useOverscan`; shadow selection keeps no movement history.
