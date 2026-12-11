# Castable

Describes a spell’s damage, effects, range, caster, and hit tracking.

[Trigger](../systems/trigger.md) creates casts. [Magic](../systems/magic.md) applies them to targets; [Damage](../systems/damage.md) supplies damage and relationship checks.

| Field      | Meaning                                                                     |
| ---------- | --------------------------------------------------------------------------- |
| `caster`   | Entity ID used for ownership and faction checks.                            |
| `affected` | Per-target hit history for this cast; shared by its area cells.             |
<!-- source-types -->

## DamageType

```ts src/engine/components/castable.ts
export type DamageType = "melee" | "magic" | "true";
```

## MarkerType

```ts src/engine/components/castable.ts
export type MarkerType = DamageType | "heal";
```

## EffectType

```ts src/engine/components/castable.ts
export type EffectType = "burn" | "freeze" | "heal";
```

## ProcStats

```ts src/engine/components/castable.ts
export type ProcStats = { drain: number; flux: number; knock: number };
```

## BuffStats

```ts src/engine/components/castable.ts
export type BuffStats = {
  addHaste: number;
  addPower: number;
  addArmor: number;
  addWisdom: number;
  addResist: number;
};
```

## AbilityStats

```ts src/engine/components/castable.ts
export type AbilityStats = {
  delay: number;
  duration: number;
  range: number;
  retrigger: number;
  reproc: number;
};
```

## Castable

```ts src/engine/components/castable.ts
export type Castable = {
  [K in DamageType]: number;
} & {
  [K in EffectType]: number;
} & ProcStats &
  BuffStats & {
    caster: number;
    cascade?: number;
    burstBurn?: number;
    outwardKnock?: boolean;
    silent?: boolean;
    retrigger: number;
    reproc: number;
    forceAffecting: boolean;
    affected: Record<
      string,
      { generation: number; delta: number; frame?: number }
    >;
  };
```
