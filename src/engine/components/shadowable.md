# Shadowable

Selects the small footprint drawn under an entity. The shared [entity renderer](../../renderers/interface/segments.md) draws it behind the body and skips it in water.

The ground shape fits actors, projectiles, and loose drops. The slot shape masks the surface behind larger objects such as chests and remains. A unit can use both, with the slot directly behind the body. Wall and building shadows come from the occlusion data in [Light](light.md).
<!-- source-types -->

## Shadowable

```ts src/engine/components/shadowable.ts
export type Shadowable = { shape: "ground" | "slot" | "both" };
```
