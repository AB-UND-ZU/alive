const earlyGear = ["sword", "potion 10 wood hp"];
const earlyTool = "axe|shovel|hook";
const ammo = ["charge 10", "arrow 10"];
const supplies = ["roast 10", "cod 10", "wood 10"];

export const builtInKits = {
  bandit_boss: [...earlyGear, "xp 7", "level 1", "apple 3", "banana 2", "coin 6"],
  island_spawn: [
    ...earlyGear, "xp 0", "level 2", "apple 5", "banana 2", "shroom 5",
    "sapling 5", "wood 3", "iron 1", "coin 10",
  ],
  ilex_boss: [
    "sword", "level 3", earlyTool, "compass", "spell", "potion 10 wood hp",
    "potion 10 wood mp", "mp 99", "salmon 3", "pike 3", "grain 3", "worm 3",
    "wood 3", "iron 2", "coin 30",
  ],
  oak_boss: [
    "level 4", "sword 1 iron", "compass", earlyTool, "spell", "skill", ...ammo,
    "potion 20 wood hp", "potion 10 wood mp", "bread 10", "herb 10", "wood 5",
    "iron 3", "coin 100",
  ],
  fire_nomad: [
    "level 5", "sword 1 iron", "compass", "spell 1 iron earth", "skill 1 iron",
    "pickaxe", ...ammo, "boots|torch|map", earlyTool, "potion 10 iron hp",
    "potion 10 iron mp", "golem 3", ...supplies, "iron 5", "coin 250",
  ],
  worm_boss: [
    "level 6", "sword 1 gold earth", "compass", "spell 1 iron", "skill 1 iron", "pickaxe 1 iron",
    "jewelry", ...ammo, "boots|torch 1 iron", earlyTool, "potion 20 iron hp",
    "potion 10 iron mp", ...supplies, "iron 10", "gold 3", "coin 500",
  ],
  giant_boss: [
    "level 7", "sword 1 gold", "shield 1 gold", "wave 1 iron fire",
    "slash 1 iron", "charge 20", "potion 20 iron hp", "potion 10 iron mp",
  ],
  glacier_igloo: [
    "level 8", "sword 1 diamond earth|fire", "compass", "spell 1 gold earth|fire",
    "skill 1 gold", "pickaxe 1 iron", "jewelry 1 iron air", ...ammo, "boots|torch 1 iron",
    "pickaxe 1 iron", "axe 1 iron", "hammer", "shovel|hook", "potion 20 gold hp",
    "potion 10 gold mp", ...supplies, "iron 10", "gold 3", "diamond 1", "coin 1000",
  ],
};
