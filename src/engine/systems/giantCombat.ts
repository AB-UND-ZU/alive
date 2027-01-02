import { writing } from "../changes";
import type { SpriteRef } from "../components/sprite";
import { previewBounds, previewRows } from "../../game/assets/halfBlocks";
import { unitDefinitions } from "../../game/balancing/units";
import { characterHeight, characterWidth, composeCharacterPixels } from "../../components/Row/characters";
import { colors } from "../../game/assets/colors";
import { slashCorner, slashSide } from "../../game/assets/templates/particles";
import { customSprite, spriteRef } from "../../game/assets/spriteIds";
import { none, spikes, warnOff, warnOn } from "../../game/assets/sprites";
import { getFacingLayers, rage } from "../../game/assets/ui";
import { giantRingCells, giantRingSites } from "../../game/levels/glacier/giant";
import { giantRingRadii, isInsideGiantArena } from "../../game/levels/glacier/rooms";
import { findPath, relativeOrientations } from "../../game/math/path";
import { combine, range, signedDistance } from "../../game/math/std";
import { choice, random } from "../decisions";
import { entities } from "..";
import { getEmptyCastable } from "../components/castable";
import { Orientation, orientations, orientationPoints } from "../components/orientable";
import { Position } from "../components/position";
import { Sequence, SlashSequence, SlashSweep, SpellSequence } from "../components/sequencable";
import { World } from "../ecs";
import { presentationSprites } from "../presentation";
import { TypedEntity } from "../entities";
import { getClosestPlayer } from "../players";
import { getLimbs, isDead } from "./damage";
import { setGiantCharge } from "./giantTowers";
import { shootHoming } from "./homing";
import { chargeSlash, getWarningStep } from "./magic";
import { disposeEntity, registerEntity } from "./map";
import { isLimbWalkable } from "./movement";
import { rerenderEntity } from "./renderer";
import { createSequence, getSequence } from "./sequence";
import { castSpell } from "./trigger";

type RevivedFight = {
  center: Position;
  fountains: number[];
  heals: Record<number, number>;
  nextSpikes: number;
  nextStep?: number;
  nextBlast: number;
  nextSlash: number;
  chargeAt?: number;
  slash?: number;
  blasts?: number;
  walkAt?: number;
};

const at = (first: Position, second: Position) =>
  first.x === second.x && first.y === second.y;

function warnGiantRing(world: World, giant: TypedEntity, center: Position, radius: number) {
  const spawners = giantRingSites(center, radius);
  const cast = entities.createSpell(world, {
    BELONGABLE: { faction: giant.BELONGABLE!.faction },
    CASTABLE: { ...getEmptyCastable(world, giant), true: 2, knock: 1, retrigger: 1, reproc: 1 },
    ORIENTABLE: {},
    POSITION: { ...center },
    RENDERABLE: { generation: 0 },
    SEQUENCABLE: { states: {} },
    SPRITE: none,
  });
  registerEntity(world, cast);
  const between = spawners.map((site, index) => {
    const next = spawners[(index + 1) % spawners.length];
    const angle = Math.atan2(site.x + next.x - 2 * center.x, center.y * 2 - site.y - next.y);
    return { x: Math.sin(angle), y: -Math.cos(angle) };
  });
  const path = giantRingCells(center, radius);
  const betweenCells = path.filter(point => !spawners.some(site => at(site, point)));
  const warnings = between.map(direction => betweenCells.reduce((best, point) => {
    const angle = (p: Position) => Math.atan2(p.x - center.x, center.y - p.y);
    const alignment = (p: Position) => direction.x * Math.sin(angle(p)) - direction.y * Math.cos(angle(p));
    return alignment(point) > alignment(best) ? point : best;
  }));
  const areas = path.map(position => {
      const tile = entities.createGround(world, {
        POSITION: position,
        FOG: { type: "float", visibility: "visible" },
        RENDERABLE: { generation: 0 },
        SPRITE: warnings.some(point => at(point, position)) ? warnOn : none,
      });
      registerEntity(world, tile);
      return world.getEntityId(tile);
    });
  createSequence<"spell", SpellSequence>(world, cast, "spell", "giantRingSpikes", {
    areas, duration: 5, range: radius, progress: -1,
    memory: { warnings: areas.filter((_, index) => warnings.some(point => at(point, path[index]))) },
  });
}

export const giantRingSpikes: Sequence<SpellSequence, "CASTABLE"> = (world, cast, state) => {
  const tick = world.metadata.gameEntity.REFERENCE.tick;
  const raised = state.elapsed - (4.25 * tick);
  const duration = state.args.duration * tick;
  const giant = world.getEntityById(cast.CASTABLE.caster);
  if (!world.metadata.presentation && (raised >= duration || !giant || isDead(world, giant))) {
    for (const id of state.args.areas) disposeEntity(world, world.assertById(id));
    writing(state.args);
    state.args.areas = [];
    return { finished: true, updated: true };
  }

  if (world.metadata.headless) {
    if (raised >= 0 && state.args.progress < 0) {
      writing(state.args);
      state.args.progress = 0;
      const castable = world.getEntityId(cast);
      for (const id of state.args.areas)
        world.addComponentToEntity(world.assertById(id), "EXERTABLE", { castable });
    }
    return { finished: false, updated: false };
  }
  const frame = Math.floor(raised / (tick / 4));
  const pose = raised >= 0
    ? Math.min(frame, 2, state.args.duration * 4 - 1 - frame)
    : state.elapsed >= 4 * tick ? -3 : -1 - Math.floor(state.elapsed / getWarningStep(world)) % 2;
  if (!world.metadata.presentation && pose === state.args.progress) return { finished: false, updated: false };
  writing(state.args);
  state.args.progress = pose;
  const sprite: SpriteRef = pose >= 0
    ? { id: spikes.id, amount: pose + 1 }
    : spriteRef(pose === -1 ? warnOn : pose === -2 ? warnOff : none);
  const castable = world.getEntityId(cast);
  const tiles: number[] = raised >= 0 ? state.args.areas : state.args.memory.warnings;
  for (const id of tiles) {
    const tile = world.getEntityByIdAndComponents(id, ["SPRITE", "RENDERABLE"]);
    if (!tile) continue;
    const previous = presentationSprites.get(tile) ?? tile.SPRITE;
    if (previous.id === sprite.id && previous.amount === sprite.amount) continue;
    if (world.metadata.presentation) presentationSprites.set(tile, sprite);
    else {
      writing(tile).SPRITE = sprite;
      if (raised >= 0 && !tile.EXERTABLE)
        world.addComponentToEntity(tile, "EXERTABLE", { castable });
    }
    rerenderEntity(world, tile);
  }
  return { finished: false, updated: false };
};

const diamondSide = slashSide.diamond.default;
const verticalStroke = composeCharacterPixels(getFacingLayers(diamondSide, "left"))
  .slice(characterWidth * 7, characterWidth * 8);
const horizontalStroke = composeCharacterPixels(getFacingLayers(diamondSide, "up"))
  .filter((_, index) => index % characterWidth === 4);
const trimStroke = (stroke: (string | undefined)[]) =>
  stroke.slice(stroke.findIndex(Boolean), stroke.findLastIndex(Boolean) + 1);
const slashColumns = trimStroke(verticalStroke);
const slashRows = trimStroke(horizontalStroke);
const cornerPixels = composeCharacterPixels(getFacingLayers(slashCorner.diamond.default, "up"));
const cornerLeft = verticalStroke.findIndex(Boolean);
const cornerTop = horizontalStroke.findIndex(Boolean);
const slashHalves = ["▀", "▄", "█"].map(char =>
  spriteRef(customSprite({ layers: [{ char, color: colors.aqua }] }))
);

const warningBounds = previewBounds([warnOn, warnOff]);
const scaledWarningOn = previewRows(warnOn, warningBounds, true);
const scaledWarningOff = previewRows(warnOff, warningBounds, true);
export const warningWidth = scaledWarningOn[0].length;
export const warningHeight = scaledWarningOn.length;
function giantSlashWarnings(origin: Position, limbs: TypedEntity[]): NonNullable<SlashSequence["warnings"]> {
  const left = Math.min(...limbs.map(part => part.POSITION!.x)) - origin.x;
  const right = Math.max(...limbs.map(part => part.POSITION!.x)) - origin.x;
  const top = Math.min(...limbs.map(part => part.POSITION!.y)) - origin.y;
  const bottom = Math.max(...limbs.map(part => part.POSITION!.y)) - origin.y;
  const middleX = Math.floor((left + right + 1 - warningWidth) / 2);
  const middleY = Math.floor((top + bottom + 1 - warningHeight) / 2);
  const anchors = [
    { x: left - warningWidth, y: middleY }, { x: middleX, y: top - warningHeight },
    { x: right + 1, y: middleY }, { x: middleX, y: bottom + 1 },
  ];
  return anchors.flatMap(giantWarningCells);
}

export function giantWarningCells(anchor: Position): NonNullable<SlashSequence["warnings"]> {
  return scaledWarningOn.flatMap((row, y) => row.flatMap((sprite, x) => {
    const other = scaledWarningOff[y][x];
    if (!sprite.layers.length && !other.layers.length) return [];
    return [{
      offset: { x: anchor.x + x, y: anchor.y + y },
      sprites: [spriteRef(sprite), spriteRef(other)],
    }];
  }));
}

function giantSlashSweep(origin: Position, limbs: TypedEntity[]): SlashSweep[] {
  const body = limbs.map(limb => ({
    x: limb.POSITION!.x - origin.x,
    y: limb.POSITION!.y - origin.y,
  }));
  const giantBounds = previewBounds([unitDefinitions.giantBoss.sprite])!;
  const slashGap = {
    left: giantBounds.left + characterWidth - 1 - verticalStroke.findLastIndex(Boolean),
    right: characterWidth + cornerLeft - giantBounds.right - 1,
    top: giantBounds.top + characterHeight - 1 - horizontalStroke.findLastIndex(Boolean),
    bottom: characterHeight + cornerTop - giantBounds.bottom - 1,
  };
  const left = Math.min(...body.map(point => point.x)) - slashColumns.length - slashGap.left;
  const right = Math.max(...body.map(point => point.x)) + slashColumns.length + slashGap.right;
  const topPixel = 2 * Math.min(...body.map(point => point.y)) - slashRows.length - slashGap.top;
  const bottomPixel = 2 * Math.max(...body.map(point => point.y)) + 1 + slashRows.length + slashGap.bottom;
  const top = Math.floor(topPixel / 2);
  const bottom = Math.floor(bottomPixel / 2);
  const edges = [
    ...range(0, bottom).map(y => ({ x: right, y })),
    ...range(left, right - 1).reverse().map(x => ({ x, y: bottom })),
    ...range(top, bottom - 1).reverse().map(y => ({ x: left, y })),
    ...range(left + 1, right).map(x => ({ x, y: top })),
    ...range(top + 1, -1).map(y => ({ x: right, y })),
  ];
  const distance = (a: Position, b: Position) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const nearest = (point: Position, points: Position[]) =>
    points.reduce((best, candidate, index) => distance(point, candidate) < distance(point, points[best]) ? index : best, 0);
  const sweep: (SlashSweep & { order: number })[] = [];
  const exposed: Position[] = [];

  for (const y of range(top, bottom)) for (const x of range(left, right)) {
    const offset = { x, y };
    if (body.some(part => at(part, offset))) continue;
    exposed.push(offset);
    const xInset = Math.min(x - left, right - x);
    const pixel = (half: number) => {
      const yInset = Math.min(2 * y + half - topPixel, bottomPixel - 2 * y - half);
      if (yInset < 0) return false;
      if (xInset < slashColumns.length && yInset < slashRows.length)
        return !!cornerPixels[(cornerTop + yInset) * characterWidth + cornerLeft + xInset];
      return !!(slashColumns[xInset] || slashRows[yInset]);
    };
    const halves = Number(pixel(0)) + 2 * Number(pixel(1));
    writing(sweep);
    if (halves) sweep.push({ offset, sprite: slashHalves[halves - 1], areas: [], order: nearest(offset, edges) });
  }
  writing(sweep);
  sweep.sort((a, b) => a.order - b.order);
  const offsets = sweep.map(part => part.offset);
  for (const point of exposed) writing(sweep[nearest(point, offsets)].areas).push(point);
  return sweep;
}

export function updateRevivedGiant(
  world: World, giant: TypedEntity<"POSITION" | "MOVABLE">, memory: RevivedFight, generation: number
) {
  const hero = world.metadata.warpPlayer
    ? getClosestPlayer(world, giant.POSITION, [], position => isInsideGiantArena(memory.center, position))
    : world.getEntity(["POSITION", "PLAYER"]);
  if (!hero || isDead(world, hero)) return;
  const game = world.metadata.gameEntity;
  const level = game.LEVEL;
  const origin = giant.POSITION;
  const limbs = getLimbs(world, giant);
  const carrier = world.getEntityId(giant);

  if (generation >= memory.nextSpikes) {
    warnGiantRing(world, giant, memory.center, choice(...giantRingRadii));
    writing(memory);
    memory.nextSpikes = generation + random(20, 30);
  }
  if (giant.STATS!.hp < giant.STATS!.maxHp) {
    for (const id of memory.fountains) {
      const fountain = world.getEntityByIdAndComponents(id, ["POSITION"]);
      if (!fountain || isDead(world, fountain) || world.getEntityById(memory.heals[id])) continue;
      const disc = shootHoming(world, fountain, {
        type: "healDisc", target: carrier, positions: [origin], ttl: 60,
      });
      writing(disc.CASTABLE).heal = 10;
      writing(memory.heals)[id] = world.getEntityId(disc);
    }
  }

  if (memory.slash !== undefined) {
    if (memory.chargeAt !== undefined && generation >= memory.chargeAt) {
      setGiantCharge(world, giant, false);
      writing(memory);
      delete memory.chargeAt;
    }
    const attack = world.getEntityById(memory.slash);
    if (attack && getSequence(world, attack, "slash")) return;
    writing(memory);
    delete memory.slash;
    memory.walkAt = generation + 3;
    setGiantCharge(world, giant, true, rage);
    return;
  }
  if (memory.walkAt !== undefined) {
    if (generation < memory.walkAt) return;
    writing(memory);
    delete memory.walkAt;
    setGiantCharge(world, giant, false);
  }

  if (memory.chargeAt !== undefined) {
    if (generation < memory.chargeAt) return;
    if (memory.blasts === 2) {
      writing(memory);
      delete memory.chargeAt;
      delete memory.blasts;
      memory.nextBlast = generation + random(12, 18);
      memory.walkAt = generation + 3;
      setGiantCharge(world, giant, true, rage);
      return;
    }
    const mouth = combine(level.size, origin, { x: 0, y: -1 });
    const aim = relativeOrientations(world, mouth, hero.POSITION)[0] ?? "down";
    if (!memory.blasts) setGiantCharge(world, giant, false);
    const blast = castSpell(world, giant, { ITEM: {
      carrier, bound: true, amount: 1, spell: "blast", material: "diamond",
    } }, aim, { origin: mouth });
    const { args } = getSequence(world, blast, "spell")!;
    writing(args);
    args.range *= 2;
    args.duration *= 2;
    writing(args.memory).speed = 3;
    writing(memory);
    memory.blasts = (memory.blasts ?? 0) + 1;
    memory.chargeAt = generation + (memory.blasts === 1 ? 3 : 2);
    return;
  }

  const nearby = limbs.some(({ POSITION }) =>
    Math.max(Math.abs(signedDistance(POSITION!.x, hero.POSITION.x, level.size)),
      Math.abs(signedDistance(POSITION!.y, hero.POSITION.y, level.size))) <= 2
  );
  if (memory.chargeAt === undefined && nearby && generation >= memory.nextSlash) {
    const cast = chargeSlash(world, giant, { ITEM: {
      carrier, bound: true, amount: 1, skill: "slash", material: "diamond",
    } }, false, {
      sweep: giantSlashSweep(origin, limbs),
      warnings: giantSlashWarnings(origin, limbs),
      windup: 7 * game.REFERENCE.tick,
    });
    if (cast) {
      writing(memory);
      memory.slash = world.getEntityId(cast);
      memory.chargeAt = generation + 7;
      memory.nextSlash = generation + random(50, 65);
      setGiantCharge(world, giant, true);
      return;
    }
  }
  if (generation >= memory.nextBlast) {
    writing(memory);
    memory.chargeAt = generation + 3;
    setGiantCharge(world, giant, true, rage);
    return;
  }

  if (generation < (memory.nextStep ?? 0)) return;
  writing(memory);
  memory.nextStep = generation + 3;
  const target = hero.POSITION;
  const stepFrom = (position: Position, facing: Orientation) =>
    combine(level.size, position, orientationPoints[facing]);
  const contact = orientations.find(facing =>
    limbs.some(limb => at(stepFrom(limb.POSITION!, facing), target))
  );
  const direct = contact ?? relativeOrientations(world, origin, target).find(facing =>
    limbs.every(limb => isLimbWalkable(world, limb, stepFrom(limb.POSITION!, facing)))
  );
  if (direct) {
    writing(giant.MOVABLE).orientations = [direct];
    return;
  }

  const path = findPath(level.walkable, origin, target, false, false, undefined, (x, y) =>
    limbs.every(limb => isLimbWalkable(world, limb, combine(level.size, { x, y }, {
      x: signedDistance(origin.x, limb.POSITION!.x, level.size),
      y: signedDistance(origin.y, limb.POSITION!.y, level.size),
    }))) ? 1 : 0
  );
  if (path.length) writing(giant.MOVABLE).orientations = relativeOrientations(world, origin, path[0], 1);
}
