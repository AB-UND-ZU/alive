import { Restorable, RESTORABLE } from "./components/restorable";
import { World } from ".";
import { Actionable, ACTIONABLE } from "./components/actionable";
import { Attackable, ATTACKABLE } from "./components/attackable";
import { Behaviour, BEHAVIOUR } from "./components/behaviour";
import { Belongable, BELONGABLE } from "./components/belongable";
import { Burnable, BURNABLE, BURNABLE_COMBUSTED } from "./components/burnable";
import { Collectable, COLLECTABLE } from "./components/collectable";
import { COLLIDABLE, Collidable } from "./components/collidable";
import { Displacable, DISPLACABLE } from "./components/displacable";
import { Droppable, DROPPABLE, DROPPABLE_PENDING } from "./components/droppable";
import { Enterable, ENTERABLE } from "./components/enterable";
import { Equippable, EQUIPPABLE } from "./components/equippable";
import { Focusable, FOCUSABLE } from "./components/focusable";
import { Fog, FOG } from "./components/fog";
import { Identifiable, IDENTIFIABLE } from "./components/identifiable";
import { Immersible, IMMERSIBLE } from "./components/immersible";
import { Inventory, INVENTORY } from "./components/inventory";
import { Item, ITEM } from "./components/item";
import { Level, LEVEL, LevelName } from "./components/level";
import { Liquid, LIQUID } from "./components/liquid";
import { Light, LIGHT } from "./components/light";
import { Lockable, LOCKABLE } from "./components/lockable";
import { Lootable, LOOTABLE } from "./components/lootable";
import { Melee, MELEE } from "./components/melee";
import { Movable, MOVABLE } from "./components/movable";
import { Npc, NPC } from "./components/npc";
import { Orientable, ORIENTABLE } from "./components/orientable";
import { Particle, PARTICLE } from "./components/particle";
import { Player, PLAYER } from "./components/player";
import { Position, POSITION } from "./components/position";
import { Projectile, PROJECTILE } from "./components/projectile";
import { Pushable, PUSHABLE } from "./components/pushable";
import { Reference, REFERENCE } from "./components/reference";
import { Renderable, RENDERABLE } from "./components/renderable";
import { Revivable, REVIVABLE } from "./components/revivable";
import { Sequencable, SEQUENCABLE, SEQUENCABLE_ACTIVE } from "./components/sequencable";
import { Soul, SOUL } from "./components/soul";
import { Spawnable, SPAWNABLE } from "./components/spawnable";
import { Spikable, SPIKABLE } from "./components/spikable";
import { SpriteRef, SPRITE } from "./components/sprite";
import { getUnitShadow, Shadowable, SHADOWABLE } from "./components/shadowable";
import { Stats, STATS } from "./components/stats";
import { Swimmable, SWIMMABLE } from "./components/swimmable";
import { Tameable, TAMEABLE } from "./components/tameable";
import { Tooltip, TOOLTIP } from "./components/tooltip";
import { Trackable, TRACKABLE } from "./components/trackable";
import { Viewable, VIEWABLE } from "./components/viewable";
import { Castable, CASTABLE } from "./components/castable";
import { Affectable, AFFECTABLE } from "./components/affectable";
import { Exertable, EXERTABLE } from "./components/exertable";
import { Fragment, FRAGMENT } from "./components/fragment";
import { Structurable, STRUCTURABLE } from "./components/structurable";
import { Tempo, TEMPO } from "./components/tempo";
import { Layer, LAYER } from "./components/layer";
import { Popup, POPUP } from "./components/popup";
import { Freezable, FREEZABLE } from "./components/freezable";
import { Rechargable, RECHARGABLE } from "./components/rechargable";
import { Warpable, WARPABLE } from "./components/warpable";
import { Clickable, CLICKABLE } from "./components/clickable";
import { Coverable, COVERABLE } from "./components/coverable";
import { Harvestable, HARVESTABLE } from "./components/harvestable";
import { Conditionable, CONDITIONABLE } from "./components/conditionable";
import { Homing, HOMING } from "./components/homing";
import { Shootable, SHOOTABLE } from "./components/shootable";
import { Vanishable, VANISHABLE } from "./components/vanishable";
import { Bumpable, BUMPABLE } from "./components/bumpable";
import { Poi, POI } from "./components/poi";
import { Blockable, BLOCKABLE } from "./components/blockable";
import { Hookable, HOOKABLE } from "./components/hookable";
import { Baitable, BAITABLE } from "./components/baitable";
import { Fishable, FISHABLE } from "./components/fishable";
import { Farmable, FARMABLE } from "./components/farmable";
import { Refillable, REFILLABLE } from "./components/refillable";
import { Brewable, BREWABLE } from "./components/brewable";
import { Craftable, CRAFTABLE } from "./components/craftable";
import { Forgable, FORGABLE } from "./components/forgable";
import { Mountable, MOUNTABLE } from "./components/mountable";
import { Remainable, REMAINABLE } from "./components/remainable";
import { Buildable, BUILDABLE } from "./components/buildable";

export type Entity = Record<LevelName, {}> & {
  [ACTIONABLE]: Actionable;
  [AFFECTABLE]: Affectable;
  [ATTACKABLE]: Attackable;
  [BAITABLE]: Baitable;
  [BEHAVIOUR]: Behaviour;
  [BELONGABLE]: Belongable;
  [BLOCKABLE]: Blockable;
  [BREWABLE]: Brewable;
  [BUILDABLE]: Buildable;
  [BUMPABLE]: Bumpable;
  [BURNABLE]: Burnable;
  [BURNABLE_COMBUSTED]: true;
  [CASTABLE]: Castable;
  [CLICKABLE]: Clickable;
  [COLLECTABLE]: Collectable;
  [COLLIDABLE]: Collidable;
  [CONDITIONABLE]: Conditionable;
  [COVERABLE]: Coverable;
  [DISPLACABLE]: Displacable;
  [DROPPABLE]: Droppable;
  [DROPPABLE_PENDING]: true;
  [ENTERABLE]: Enterable;
  [EQUIPPABLE]: Equippable;
  [EXERTABLE]: Exertable;
  [FARMABLE]: Farmable;
  [FISHABLE]: Fishable;
  [FOCUSABLE]: Focusable;
  [FOG]: Fog;
  [CRAFTABLE]: Craftable;
  [FORGABLE]: Forgable;
  [FRAGMENT]: Fragment;
  [FREEZABLE]: Freezable;
  [HARVESTABLE]: Harvestable;
  [HOMING]: Homing;
  [HOOKABLE]: Hookable;
  [IDENTIFIABLE]: Identifiable;
  [IMMERSIBLE]: Immersible;
  [INVENTORY]: Inventory;
  [ITEM]: Item;
  [LAYER]: Layer;
  [LEVEL]: Level;
  [LIQUID]: Liquid;
  [LIGHT]: Light;
  [LOCKABLE]: Lockable;
  [LOOTABLE]: Lootable;
  [MELEE]: Melee;
  [MOUNTABLE]: Mountable;
  [MOVABLE]: Movable;
  [NPC]: Npc;
  [ORIENTABLE]: Orientable;
  [PARTICLE]: Particle;
  [PLAYER]: Player;
  [POI]: Poi;
  [POPUP]: Popup;
  [POSITION]: Position;
  [PROJECTILE]: Projectile;
  [PUSHABLE]: Pushable;
  [RECHARGABLE]: Rechargable;
  [REFERENCE]: Reference;
  [REFILLABLE]: Refillable;
  [REMAINABLE]: Remainable;
  [RENDERABLE]: Renderable;
  [RESTORABLE]: Restorable;
  [REVIVABLE]: Revivable;
  [SEQUENCABLE]: Sequencable;
  [SEQUENCABLE_ACTIVE]: true;
  [SHOOTABLE]: Shootable;
  [SHADOWABLE]: Shadowable;
  [SOUL]: Soul;
  [SPAWNABLE]: Spawnable;
  [SPIKABLE]: Spikable;
  [SPRITE]: SpriteRef;
  [STATS]: Stats;
  [STRUCTURABLE]: Structurable;
  [SWIMMABLE]: Swimmable;
  [TEMPO]: Tempo;
  [TAMEABLE]: Tameable;
  [TOOLTIP]: Tooltip;
  [TRACKABLE]: Trackable;
  [VANISHABLE]: Vanishable;
  [VIEWABLE]: Viewable;
  [WARPABLE]: Warpable;
};

// create a typed entity from component names
export type TypedEntity<C extends keyof Entity = never> = Pick<Entity, C> &
  Partial<Entity>;

export const hasComponent = <C extends keyof Entity>(
  entity: TypedEntity,
  component: C
): entity is TypedEntity<C> => component in entity;

// A dynamic owner can acquire components after it was first looked up.
export function requireComponent<C extends keyof Entity>(entity: TypedEntity, key: C): Entity[C] {
  const value = entity[key];
  if (value === undefined) throw new Error(`Missing component "${key}"`);
  return value as Entity[C];
}

// Preserve the component contract when an entity is stored by numeric ID.
declare const referencedEntity: unique symbol;
export type EntityId<E extends TypedEntity> = number & { readonly [referencedEntity]: E };
export type ReferencedEntity<I extends number> = I extends EntityId<infer E> ? E : TypedEntity;

// allow creating entity factories for a given subset of components
const entityFactory = <T extends keyof Entity>(
  components: T[],
  { attachLevel } = { attachLevel: true }
) => {
  type EntityData = { [K in T]: Entity[K] } & { [SHADOWABLE]?: Shadowable };

  return (world: World, data: EntityData): TypedEntity<T> => {
    const entity = world.createEntity();

    components.forEach((component) => {
      const componentData = (data as Pick<Entity, T>)[component];
      world.addComponentToEntity(entity, component, componentData);
    });

    const shadow = data[SHADOWABLE] ?? getUnitShadow(entity);
    if (shadow) world.addComponentToEntity(entity, SHADOWABLE, shadow);

    if (attachLevel && world.metadata.gameEntity[LEVEL].name) {
      world.addComponentToEntity(
        entity,
        world.metadata.gameEntity[LEVEL].name,
        {}
      );
    }

    return entity as TypedEntity<T>;
  };
};

export const createAnchor = entityFactory([
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createAoe = entityFactory([EXERTABLE, POSITION]);

export const createEffect = entityFactory([EXERTABLE, ORIENTABLE, POSITION]);

export const createArea = entityFactory([POSITION, TEMPO]);

export const createAura = entityFactory([
  EXERTABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createBait = entityFactory([
  BAITABLE,
  BUMPABLE,
  FOG,
  LIGHT,
  POSITION,
  RENDERABLE,
  SPRITE,
  SWIMMABLE,
]);

export const createBarrier = entityFactory([
  BLOCKABLE,
  COLLIDABLE,
  FOG,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createBoat = entityFactory([
  BUMPABLE,
  COLLIDABLE,
  DISPLACABLE,
  FOG,
  MOUNTABLE,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createBoss = entityFactory([
  ACTIONABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  CLICKABLE,
  COLLIDABLE,
  EQUIPPABLE,
  FOG,
  FRAGMENT,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  RECHARGABLE,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STATS,
  STRUCTURABLE,
  SWIMMABLE,
  TOOLTIP,
  VANISHABLE,
]);

export const createBox = entityFactory([
  AFFECTABLE,
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  DISPLACABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LAYER,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  SWIMMABLE,
  TOOLTIP,
  STATS,
]);

export const createBlock = entityFactory([
  CLICKABLE,
  COLLIDABLE,
  FOG,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createBrewing = entityFactory([
  DROPPABLE,
  HARVESTABLE,
  BREWABLE,
  BURNABLE,
  COLLIDABLE,
  LAYER,
  LOOTABLE,
  FOG,
  INVENTORY,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
]);

export const createBuilding = entityFactory([
  FOG,
  POSITION,
  RENDERABLE,
  STRUCTURABLE,
  VIEWABLE,
]);

export const createCactus = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  BURNABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  SPIKABLE,
  STATS,
]);

export const createCascade = entityFactory([
  BELONGABLE,
  CASTABLE,
  FRAGMENT,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STRUCTURABLE,
]);

export const createChest = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  DROPPABLE,
  FOG,
  INVENTORY,
  LAYER,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  TOOLTIP,
]);

export const createCompass = entityFactory([
  ITEM,
  ORIENTABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TRACKABLE,
]);

export const createContainer = entityFactory([
  FOG,
  HOOKABLE,
  INVENTORY,
  LAYER,
  LOOTABLE,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  SWIMMABLE,
]);

export const createCounter = entityFactory([RENDERABLE]);

export const createCrafting = entityFactory([
  DROPPABLE,
  HARVESTABLE,
  CRAFTABLE,
  COLLIDABLE,
  LAYER,
  FOG,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
]);

export const createDamage = entityFactory([
  BELONGABLE,
  EXERTABLE,
  CASTABLE,
  FRAGMENT,
  POSITION,
  ORIENTABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createDecoration = entityFactory([
  FOG,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createDeposit = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  COLLIDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STATS,
]);

export const createDialog = entityFactory([
  FOG,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createDoor = entityFactory([
  ENTERABLE,
  FOG,
  LIGHT,
  LOCKABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
]);

export const createDormant = entityFactory([
  ACTIONABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  CLICKABLE,
  COLLIDABLE,
  DROPPABLE,
  EQUIPPABLE,
  FOG,
  HOOKABLE,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  REMAINABLE,
  RECHARGABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
  TOOLTIP,
]);

export const createDrop = entityFactory([
  FOG,
  HOOKABLE,
  INVENTORY,
  LAYER,
  LOOTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  SWIMMABLE,
]);

export const createElite = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  EQUIPPABLE,
  FOG,
  FRAGMENT,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  RECHARGABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  STRUCTURABLE,
  SWIMMABLE,
  TOOLTIP,
  VANISHABLE,
]);

export const createEntry = entityFactory([
  FOG,
  LIGHT,
  LOCKABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createExtremity = entityFactory([
  ACTIONABLE,
  BUMPABLE,
  COLLIDABLE,
  DROPPABLE,
  EXERTABLE,
  FOG,
  FRAGMENT,
  LAYER,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
]);

export const createFacade = entityFactory([
  ENTERABLE,
  FOG,
  LAYER,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createFibre = entityFactory([
  ORIENTABLE,
  PARTICLE,
  RENDERABLE,
  SPRITE,
]);

export const createFire = entityFactory([
  BURNABLE,
  FOG,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createFloat = entityFactory([
  FOG,
  POSITION,
  RENDERABLE,
  SPRITE,
  ORIENTABLE,
]);

export const createFloor = entityFactory([
  FOG,
  LAYER,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createForging = entityFactory([
  DROPPABLE,
  HARVESTABLE,
  COLLIDABLE,
  LAYER,
  FOG,
  FORGABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
]);

export const createFountain = entityFactory([
  COLLIDABLE,
  FOG,
  FRAGMENT,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STRUCTURABLE,
]);

export const createFrame = entityFactory([RENDERABLE, REFERENCE]);

export const createFurniture = entityFactory([
  COLLIDABLE,
  FOG,
  LAYER,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createGame = entityFactory([LEVEL, RENDERABLE, REFERENCE], {
  attachLevel: false,
});

export const createGate = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  BURNABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LOCKABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STATS,
  TOOLTIP,
]);

export const createGranite = entityFactory([
  COLLIDABLE,
  FOG,
  LIGHT,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createGround = entityFactory([FOG, POSITION, RENDERABLE, SPRITE]);

export const createHabitat = entityFactory([
  BEHAVIOUR,
  FISHABLE,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createHalo = entityFactory([
  ACTIONABLE,
  BELONGABLE,
  BUMPABLE,
  EQUIPPABLE,
  INVENTORY,
  LAYER,
  LIGHT,
  MOVABLE,
  PLAYER,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SOUL,
  SPAWNABLE,
  SPRITE,
  VIEWABLE,
]);

export const createHero = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  COLLECTABLE,
  CONDITIONABLE,
  DROPPABLE,
  EQUIPPABLE,
  FOG,
  INVENTORY,
  LAYER,
  LIGHT,
  MELEE,
  MOVABLE,
  ORIENTABLE,
  PLAYER,
  POSITION,
  PUSHABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPAWNABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
  TOOLTIP,
  VIEWABLE,
]);

export const createHighlight = entityFactory([
  FOCUSABLE,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TRACKABLE,
]);

export const createHoming = entityFactory([
  BELONGABLE,
  CASTABLE,
  EXERTABLE,
  FOG,
  HOMING,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createIce = entityFactory([
  FOG,
  FREEZABLE,
  POSITION,
  RENDERABLE,
  SPRITE,
  TEMPO,
]);

export const createItem = entityFactory([ITEM, RENDERABLE, SPRITE]);

export const createLeaves = entityFactory([
  BUMPABLE,
  BURNABLE,
  COLLIDABLE,
  FOG,
  FRAGMENT,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createLever = entityFactory([
  CLICKABLE,
  COLLIDABLE,
  FOG,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
]);

export const createLimb = entityFactory([
  ACTIONABLE,
  BUMPABLE,
  COLLIDABLE,
  DROPPABLE,
  FOG,
  FRAGMENT,
  LAYER,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
]);

export const createLoot = entityFactory([
  FOG,
  INVENTORY,
  LAYER,
  LOOTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  SWIMMABLE,
]);

export const createMarker = entityFactory([FOG, POI, POSITION, RENDERABLE]);

export const createMine = entityFactory([
  COLLIDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  LIGHT,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createMiniature = entityFactory([
  BEHAVIOUR,
  FOG,
  HOOKABLE,
  INVENTORY,
  LAYER,
  LOOTABLE,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  SWIMMABLE,
]);

export const createMob = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  DROPPABLE,
  EQUIPPABLE,
  FOG,
  HOOKABLE,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  RECHARGABLE,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
  TOOLTIP,
]);

export const createMountain = entityFactory([
  COLLIDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  LIGHT,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createObject = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  BURNABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LAYER,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
]);

export const createOre = entityFactory([
  COLLIDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LIGHT,
  LOOTABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createOrganic = entityFactory([
  BUMPABLE,
  BURNABLE,
  COLLIDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createPalisade = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  COLLIDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LAYER,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SWIMMABLE,
  SPRITE,
  STATS,
]);

export const createParticle = entityFactory([PARTICLE, RENDERABLE, SPRITE]);

export const createPaving = entityFactory([
  DROPPABLE,
  HARVESTABLE,
  FOG,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TEMPO,
]);

export const createPin = entityFactory([POSITION]);

export const createPlant = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  BURNABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
]);

export const createPlate = entityFactory([
  COLLIDABLE,
  ENTERABLE,
  FOG,
  LIGHT,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
]);

export const createPlot = entityFactory([
  BUILDABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  STATS,
  SPRITE,
]);

export const createPond = entityFactory([
  FOG,
  FRAGMENT,
  ORIENTABLE,
  POSITION,
  REFILLABLE,
  RENDERABLE,
  SPRITE,
]);

export const createPort = entityFactory([
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LOCKABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  STATS,
  SPRITE,
]);

export const createPortal = entityFactory([
  COLLIDABLE,
  FOG,
  LAYER,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  TOOLTIP,
  WARPABLE,
]);

export const createProcessor = entityFactory([
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
]);

export const createRemains = entityFactory([
  DROPPABLE,
  FOG,
  HARVESTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createRoaming = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  CASTABLE,
  EQUIPPABLE,
  EXERTABLE,
  FOG,
  FRAGMENT,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  RECHARGABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  STRUCTURABLE,
  SWIMMABLE,
  TOOLTIP,
  VANISHABLE,
]);

export const createRoom = entityFactory([
  LIGHT,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  VIEWABLE,
]);

export const createRoot = entityFactory([
  BUMPABLE,
  BURNABLE,
  COLLIDABLE,
  DROPPABLE,
  FOG,
  FRAGMENT,
  HARVESTABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  STRUCTURABLE,
]);

export const createSegment = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  COLLIDABLE,
  DROPPABLE,
  EXERTABLE,
  FOG,
  FRAGMENT,
  LAYER,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  STATS,
  SPRITE,
]);

export const createShot = entityFactory([
  BELONGABLE,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  PROJECTILE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createSign = entityFactory([
  ATTACKABLE,
  BURNABLE,
  BELONGABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  INVENTORY,
  LAYER,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  TOOLTIP,
]);

export const createSnow = entityFactory([
  CLICKABLE,
  COVERABLE,
  FOG,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createSoil = entityFactory([
  FARMABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createSpawner = entityFactory([
  BEHAVIOUR,
  BELONGABLE,
  FOG,
  LAYER,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createSpell = entityFactory([
  BELONGABLE,
  CASTABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createSplash = entityFactory([
  FOG,
  LIQUID,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createStructure = entityFactory([
  FOG,
  POSITION,
  RENDERABLE,
  STRUCTURABLE,
]);

export const createSword = entityFactory([
  ITEM,
  ORIENTABLE,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createTeleport = entityFactory([
  COLLIDABLE,
  LIGHT,
  POSITION,
  RENDERABLE,
]);

export const createTerrain = entityFactory([
  COLLIDABLE,
  FOG,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createTombstone = entityFactory([
  FOG,
  LAYER,
  POSITION,
  RENDERABLE,
  REVIVABLE,
  SEQUENCABLE,
  SPRITE,
  SWIMMABLE,
  TOOLTIP,
]);

export const createTornado = entityFactory([
  BELONGABLE,
  CASTABLE,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createTotem = entityFactory([
  AFFECTABLE,
  ATTACKABLE,
  BELONGABLE,
  BUMPABLE,
  CASTABLE,
  COLLIDABLE,
  DISPLACABLE,
  DROPPABLE,
  EXERTABLE,
  FOG,
  LAYER,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
]);

export const createTower = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  DROPPABLE,
  EQUIPPABLE,
  FOG,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  RECHARGABLE,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
  TOOLTIP,
]);

export const createTransient = entityFactory([
  FOG,
  MOVABLE,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createTumbleweed = entityFactory([
  ATTACKABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  BURNABLE,
  DROPPABLE,
  FOG,
  INVENTORY,
  MOVABLE,
  ORIENTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
]);

export const createUse = entityFactory([
  FOG,
  POPUP,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
  VIEWABLE,
]);

export const createViewpoint = entityFactory([POSITION, RENDERABLE, VIEWABLE]);

export const createVillager = entityFactory([
  ACTIONABLE,
  AFFECTABLE,
  ATTACKABLE,
  BEHAVIOUR,
  BELONGABLE,
  BUMPABLE,
  COLLECTABLE,
  DROPPABLE,
  EQUIPPABLE,
  FOG,
  INVENTORY,
  LAYER,
  MELEE,
  MOVABLE,
  NPC,
  ORIENTABLE,
  POSITION,
  REMAINABLE,
  RENDERABLE,
  SEQUENCABLE,
  SHOOTABLE,
  SPRITE,
  STATS,
  SWIMMABLE,
  TOOLTIP,
]);

export const createWall = entityFactory([
  COLLIDABLE,
  ENTERABLE,
  FOG,
  LAYER,
  LIGHT,
  POSITION,
  RENDERABLE,
  SPRITE,
]);

export const createWater = entityFactory([
  FOG,
  FREEZABLE,
  IMMERSIBLE,
  POSITION,
  REFILLABLE,
  RENDERABLE,
  SPRITE,
  TEMPO,
]);

export const createWeeds = entityFactory([
  BURNABLE,
  DROPPABLE,
  FOG,
  HARVESTABLE,
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  SPRITE,
]);

export const createWorld = entityFactory([
  POSITION,
  RENDERABLE,
  SEQUENCABLE,
  VIEWABLE,
]);
