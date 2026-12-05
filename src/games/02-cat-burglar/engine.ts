import type { AmcInputState } from '../../types/amc';
import { CAT_HEIGHT, CAT_WIDTH, FLOOR_Y, WORLD_HEIGHT, getNightDefinition } from './levels';
import type {
  BreakableItem,
  CatBurglarWorld,
  CatSoundEvent,
  DustMote,
  EncumbranceStats,
  FlashlightCone,
  FoodItem,
} from './types';

export const BASE_RUN_SPEED = 146;
export const SNEAK_SPEED_RATIO = 0.46;
export const BASE_JUMP_VY = -512;
export const RISE_GRAVITY = 1280;
export const FALL_GRAVITY = 1640;
export const COYOTE_TIME = 0.12;
export const JUMP_BUFFER_TIME = 0.13;
export const DROP_THROUGH_TIME = 0.22;
export const MAX_LIVES = 3;

export function getEncumbranceStats(carriedWeight: number): EncumbranceStats {
  const clamped = Math.max(0, carriedWeight);
  const speedScale = Math.max(0.5, 1 - clamped * 0.11);
  const jumpScale = Math.max(0.84, 1 - clamped * 0.032);
  let tier: 0 | 1 | 2 | 3 = 0;
  if (clamped >= 3.6) {
    tier = 3;
  } else if (clamped >= 2.2) {
    tier = 2;
  } else if (clamped >= 0.8) {
    tier = 1;
  }
  return { speedScale, jumpScale, tier };
}

export function getHaulMultiplier(count: number): number {
  if (count <= 1) return 1;
  if (count === 2) return 1.5;
  if (count === 3) return 2.2;
  return 3.0;
}

export function getFlashlightCone(world: CatBurglarWorld): FlashlightCone {
  const { door, homeowner } = world;
  const doorOpensLeft = door.x > world.worldWidth * 0.6;
  const originX = doorOpensLeft ? door.x + door.w * 0.22 : door.x + door.w * 0.78;
  const originY = door.y + 42;
  const aimX = homeowner.beamX;
  const aimY = world.floorY - 10;
  const axisAngle = Math.atan2(aimY - originY, aimX - originX);

  return {
    active: homeowner.phase === 'searching',
    originX,
    originY,
    aimX,
    aimY,
    axisAngle,
    halfAngle: 0.145,
    maxRange: Math.max(540, world.worldWidth * 0.88),
    doorOpensLeft,
  };
}

export function projectFlashlightRay(
  originX: number,
  originY: number,
  angle: number,
  floorY: number,
  worldWidth: number,
  maxRange: number
): { x: number; y: number; dist: number; hitFloor: boolean } {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let bestT = maxRange;
  let hitFloor = false;

  if (sin > 1e-4) {
    const tFloor = (floorY - originY) / sin;
    if (tFloor > 0 && tFloor < bestT) {
      bestT = tFloor;
      hitFloor = true;
    }
  } else if (sin < -1e-4) {
    const tCeil = (18 - originY) / sin;
    if (tCeil > 0 && tCeil < bestT) {
      bestT = tCeil;
      hitFloor = false;
    }
  }

  if (cos > 1e-4) {
    const tRight = (worldWidth - originX) / cos;
    if (tRight > 0 && tRight < bestT) {
      bestT = tRight;
      hitFloor = false;
    }
  } else if (cos < -1e-4) {
    const tLeft = -originX / cos;
    if (tLeft > 0 && tLeft < bestT) {
      bestT = tLeft;
      hitFloor = false;
    }
  }

  return {
    x: originX + cos * bestT,
    y: originY + sin * bestT,
    dist: bestT,
    hitFloor,
  };
}

export function isPointInFlashlight(
  world: CatBurglarWorld,
  px: number,
  py: number
): boolean {
  const cone = getFlashlightCone(world);
  if (!cone.active) return false;
  const dx = px - cone.originX;
  const dy = py - cone.originY;
  const dist = Math.hypot(dx, dy);
  if (dist < 10 || dist > cone.maxRange) return false;

  const angle = Math.atan2(dy, dx);
  let diff = angle - cone.axisAngle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  if (Math.abs(diff) > cone.halfAngle * 0.92) return false;

  const hit = projectFlashlightRay(
    cone.originX,
    cone.originY,
    angle,
    world.floorY + 2,
    world.worldWidth,
    cone.maxRange
  );
  return dist <= hit.dist + 6;
}

function createDustMotes(worldWidth: number): DustMote[] {
  const motes: DustMote[] = [];
  for (let i = 0; i < 26; i += 1) {
    const seed = (i * 97 + 31) % 1000;
    motes.push({
      x: (seed / 1000) * worldWidth,
      y: 34 + ((i * 53) % 260),
      r: 1.1 + (i % 3) * 0.55,
      vx: -4 + (i % 5) * 2.2,
      vy: 3 + (i % 4) * 1.4,
      alpha: 0.22 + (i % 4) * 0.12,
      phase: i * 0.9,
    });
  }
  return motes;
}

function buildNightWorld(
  night: number,
  score: number,
  bestScore: number,
  lives: number
): CatBurglarWorld {
  const def = getNightDefinition(night);
  const difficultyBoost = Math.floor((Math.max(1, night) - 1) / 4);
  const foods: FoodItem[] = def.foods.map((item, idx) => ({
    ...item,
    points: item.points + difficultyBoost * 40,
    originX: item.x,
    originY: item.y,
    status: 'placed',
    bobPhase: idx * 1.15,
  }));

  const breakables: BreakableItem[] = def.breakables.map((item) => ({
    ...item,
    vx: 0,
    vy: 0,
    angle: 0,
    angularVel: 0,
    wobbleEnergy: 0,
    wobblePhase: 0,
    state: 'resting',
  }));

  const facing: 1 | -1 = def.spawnX > def.worldWidth * 0.5 ? -1 : 1;

  return {
    status: 'playing',
    night: Math.max(1, Math.floor(night)),
    theme: def.theme,
    worldWidth: def.worldWidth,
    worldHeight: WORLD_HEIGHT,
    floorY: FLOOR_Y,
    score,
    bestScore: Math.max(bestScore, score),
    lives,
    maxLives: MAX_LIVES,
    quota: def.quota,
    bankedCount: 0,
    carriedIds: [],
    carriedWeight: 0,
    noise: 0,
    cameraX: Math.max(0, def.spawnX - 180),
    shakeTimer: 0,
    shakeMag: 0,
    hitstopTimer: 0,
    nightClearTimer: 0,
    gameOverTimer: 0,
    elapsed: 0,
    skeletonDebug: false,
    cat: {
      x: def.spawnX,
      y: FLOOR_Y,
      vx: 0,
      vy: 0,
      w: CAT_WIDTH,
      h: CAT_HEIGHT,
      facing,
      grounded: true,
      coyoteTimer: COYOTE_TIME,
      jumpBufferTimer: 0,
      dropThroughTimer: 0,
      sneaking: false,
      crouching: false,
      isHidden: false,
      inHideout: false,
      invulnTimer: 0,
      squashX: 1,
      squashY: 1,
      runCycle: 0,
      tailPhase: 0,
      blinkTimer: 2.6,
      prevAirVy: 0,
      startledTimer: 0,
    },
    door: { ...def.door },
    hideout: { ...def.hideout },
    windows: def.windows.map((w) => ({ ...w })),
    curtains: def.curtains.map((c) => ({ ...c })),
    platforms: def.platforms.map((p) => ({ ...p })),
    foods,
    breakables,
    homeowner: {
      phase: 'sleeping',
      timer: 0,
      doorOpen: 0,
      beamX: def.door.x + def.door.w * 0.5,
      beamDir: def.door.x < def.worldWidth * 0.5 ? 1 : -1,
      beamWidth: 88,
      sweepSpeed: Math.min(265, 168 + (Math.max(1, night) - 1) * 14),
      alertCount: 0,
    },
    particles: [],
    waves: [],
    popups: [],
    motes: createDustMotes(def.worldWidth),
    soundQueue: [],
  };
}

export function createCatBurglarWorld(night = 1, bestScore = 0): CatBurglarWorld {
  return buildNightWorld(night, 0, bestScore, MAX_LIVES);
}

function pushSound(world: CatBurglarWorld, evt: CatSoundEvent): void {
  world.soundQueue.push(evt);
}

function addNoise(world: CatBurglarWorld, amount: number, x?: number, y?: number, color?: string): void {
  if (amount <= 0) return;
  world.noise = Math.min(100, world.noise + amount);
  if (x !== undefined && y !== undefined && amount >= 7) {
    world.waves.push({
      x,
      y,
      radius: 8,
      maxRadius: Math.min(130, 26 + amount * 1.9),
      color: color ?? (amount >= 30 ? '#FB7185' : '#FBBF24'),
      alpha: Math.min(0.95, 0.35 + amount * 0.014),
    });
  }
}

function spawnDust(world: CatBurglarWorld, x: number, y: number, count: number): void {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.PI + (i / Math.max(1, count - 1)) * Math.PI;
    const speed = 22 + ((i * 19) % 34);
    world.particles.push({
      x: x + (i - count / 2) * 3,
      y: y - 2,
      vx: Math.cos(angle) * speed,
      vy: -14 - (i % 3) * 12,
      size: 2.5 + (i % 3) * 1.1,
      color: '#CBD5E1',
      alpha: 0.55,
      life: 0.32 + (i % 3) * 0.08,
      maxLife: 0.45,
      rot: 0,
      vRot: 0,
      kind: 'dust',
    });
  }
}

function spawnSparkles(world: CatBurglarWorld, x: number, y: number, color: string, count: number): void {
  for (let i = 0; i < count; i += 1) {
    const a = (Math.PI * 2 * i) / count + 0.3;
    const spd = 48 + (i % 3) * 28;
    world.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd - 32,
      size: 2.8 + (i % 2) * 1.4,
      color,
      alpha: 1,
      life: 0.48 + (i % 3) * 0.1,
      maxLife: 0.65,
      rot: a,
      vRot: 6,
      kind: 'sparkle',
    });
  }
}

function spawnShards(world: CatBurglarWorld, item: BreakableItem): void {
  for (let i = 0; i < 14; i += 1) {
    const spread = -110 + (i / 13) * 220;
    const lift = -90 - (i % 4) * 36;
    world.particles.push({
      x: item.x + (i % 3 - 1) * 4,
      y: world.floorY - 4,
      vx: spread + item.vx * 0.25,
      vy: lift,
      size: 3 + (i % 4) * 1.1,
      color: i % 3 === 0 ? '#FFFFFF' : item.tint,
      alpha: 1,
      life: 0.85 + (i % 4) * 0.18,
      maxLife: 1.35,
      rot: i * 0.7,
      vRot: (i % 2 === 0 ? 1 : -1) * (8 + (i % 4) * 3),
      kind: 'shard',
    });
  }
}

function addPopup(world: CatBurglarWorld, x: number, y: number, text: string, color: string, scale = 1): void {
  world.popups.push({
    x,
    y,
    vy: -36,
    text,
    color,
    life: 1.05,
    maxLife: 1.05,
    scale,
  });
}

function recalcCarriedWeight(world: CatBurglarWorld): void {
  let total = 0;
  for (const food of world.foods) {
    if (food.status === 'carried') {
      total += food.weight;
    }
  }
  world.carriedWeight = Math.round(total * 100) / 100;
}

function isCatInHideout(world: CatBurglarWorld): boolean {
  const { cat, hideout } = world;
  const nearFloor = Math.abs(cat.y - world.floorY) <= 6;
  const insideX = cat.x >= hideout.x + 4 && cat.x <= hideout.x + hideout.w - 4;
  return nearFloor && insideX;
}

function isCatInCurtainShadow(world: CatBurglarWorld): boolean {
  const { cat, curtains } = world;
  if (!cat.grounded || !cat.crouching) {
    return false;
  }
  for (const zone of curtains) {
    if (cat.x >= zone.x && cat.x <= zone.x + zone.w) {
      return true;
    }
  }
  return false;
}

function triggerCaught(world: CatBurglarWorld): void {
  world.lives = Math.max(0, world.lives - 1);
  world.hitstopTimer = 0.22;
  world.shakeTimer = 0.34;
  world.shakeMag = 7.5;
  world.cat.startledTimer = 0.65;
  pushSound(world, 'caught');
  spawnSparkles(world, world.cat.x, world.cat.y - 16, '#FB7185', 10);

  if (world.carriedIds.length > 0) {
    for (const food of world.foods) {
      if (food.status === 'carried') {
        food.status = 'placed';
        food.x = food.originX;
        food.y = food.originY;
      }
    }
    world.carriedIds = [];
    world.carriedWeight = 0;
  }

  if (world.lives <= 0) {
    world.status = 'gameover';
    world.gameOverTimer = 0.45;
    world.bestScore = Math.max(world.bestScore, world.score);
    return;
  }

  world.cat.x = world.hideout.x + world.hideout.w * 0.5;
  world.cat.y = world.floorY;
  world.cat.vx = 0;
  world.cat.vy = -120;
  world.cat.grounded = false;
  world.cat.invulnTimer = 2.4;
  world.homeowner.phase = 'calming';
  world.homeowner.timer = 0.7;
  world.noise = 14;
}

function updateBreakables(world: CatBurglarWorld, dt: number): void {
  const { cat } = world;
  const catLeft = cat.x - cat.w * 0.45;
  const catRight = cat.x + cat.w * 0.45;
  const catTop = cat.y - cat.h;
  const catBottom = cat.y;

  for (const item of world.breakables) {
    if (item.state === 'shattered') {
      continue;
    }

    if (item.state === 'falling') {
      item.vy += FALL_GRAVITY * 0.78 * dt;
      item.x += item.vx * dt;
      item.y += item.vy * dt;
      item.angle += item.angularVel * dt;
      item.x = Math.max(12, Math.min(world.worldWidth - 12, item.x));

      if (item.y >= world.floorY) {
        item.y = world.floorY;
        item.state = 'shattered';
        item.vx = 0;
        item.vy = 0;
        world.hitstopTimer = 0.045;
        world.shakeTimer = 0.24;
        world.shakeMag = 5.5;
        addNoise(world, item.noiseImpact, item.x, world.floorY - 6, '#FB7185');
        spawnShards(world, item);
        pushSound(world, 'shatter');
        addPopup(world, item.x, world.floorY - 26, 'CRASH!', '#FDA4AF', 1.05);
      }
      continue;
    }

    if (item.state === 'wobbling') {
      item.wobblePhase += dt * 22;
      item.wobbleEnergy = Math.max(0, item.wobbleEnergy - dt * 0.48);
      item.angle = Math.sin(item.wobblePhase) * item.wobbleEnergy * 0.42;
      if (item.wobbleEnergy <= 0.02) {
        item.wobbleEnergy = 0;
        item.angle = 0;
        item.state = 'resting';
      }
    }

    const itemLeft = item.x - item.w * 0.5;
    const itemRight = item.x + item.w * 0.5;
    const itemTop = item.y - item.h;
    const itemBottom = item.y;

    const overlapping =
      catRight > itemLeft &&
      catLeft < itemRight &&
      catBottom > itemTop + 2 &&
      catTop < itemBottom - 2;

    if (!overlapping) {
      continue;
    }

    if (cat.sneaking && Math.abs(cat.vx) < 92 && Math.abs(cat.vy) < 40) {
      continue;
    }

    const pushDir: 1 | -1 =
      Math.abs(cat.vx) > 15 ? (cat.vx >= 0 ? 1 : -1) : cat.x <= item.x ? 1 : -1;
    const speed = Math.abs(cat.vx);
    const heavyDrop = !cat.grounded && cat.vy > 150;

    if (speed > 118 || heavyDrop || item.wobbleEnergy > 0.55) {
      item.state = 'falling';
      item.vx = pushDir * Math.max(58, speed * 0.52);
      item.vy = -105;
      item.angularVel = pushDir * 6.8;
      addNoise(world, 12, item.x, item.y - item.h * 0.5, '#FBBF24');
      pushSound(world, 'wobble');
    } else if (speed > 36 && item.wobbleEnergy < 0.35) {
      item.state = 'wobbling';
      item.wobbleEnergy = Math.min(0.95, item.wobbleEnergy + 0.62);
      item.wobblePhase = 0;
      item.x += pushDir * 7;
      addNoise(world, 9, item.x, item.y - item.h * 0.5, '#FBBF24');
      pushSound(world, 'wobble');

      if (item.x < item.shelfMinX + 4 || item.x > item.shelfMaxX - 4) {
        item.state = 'falling';
        item.vx = pushDir * 52;
        item.vy = -65;
        item.angularVel = pushDir * 5.8;
      }
    }
  }
}

function updateHomeowner(world: CatBurglarWorld, dt: number): void {
  const { homeowner, door, cat } = world;

  if (homeowner.phase === 'sleeping') {
    homeowner.doorOpen = Math.max(0, homeowner.doorOpen - dt * 3.2);
    if (world.noise >= 100) {
      homeowner.phase = 'creak';
      homeowner.timer = 1.15;
      homeowner.alertCount += 1;
      homeowner.beamX = door.x + door.w * 0.5;
      homeowner.beamDir = cat.x >= homeowner.beamX ? 1 : -1;
      pushSound(world, 'doorCreak');
    }
    return;
  }

  if (homeowner.phase === 'creak') {
    homeowner.doorOpen = Math.min(0.55, homeowner.doorOpen + dt * 0.6);
    homeowner.timer -= dt;
    if (homeowner.timer <= 0) {
      homeowner.phase = 'searching';
      homeowner.timer = 4.2;
      homeowner.doorOpen = 1;
      pushSound(world, 'awake');
    }
    return;
  }

  if (homeowner.phase === 'searching') {
    homeowner.doorOpen = Math.min(1, homeowner.doorOpen + dt * 3);
    homeowner.timer -= dt;
    homeowner.beamX += homeowner.beamDir * homeowner.sweepSpeed * dt;
    const minX = 48;
    const maxX = world.worldWidth - 48;
    if (homeowner.beamX <= minX) {
      homeowner.beamX = minX;
      homeowner.beamDir = 1;
    } else if (homeowner.beamX >= maxX) {
      homeowner.beamX = maxX;
      homeowner.beamDir = -1;
    }

    const inBeam = isPointInFlashlight(world, cat.x, cat.y - cat.h * 0.5);

    if (inBeam && !cat.isHidden && cat.invulnTimer <= 0) {
      triggerCaught(world);
      return;
    }

    if (homeowner.timer <= 0) {
      homeowner.phase = 'calming';
      homeowner.timer = 0.65;
      world.noise = 16;
      world.score += 100;
      world.bestScore = Math.max(world.bestScore, world.score);
      pushSound(world, 'evade');
      addPopup(world, cat.x, cat.y - 36, '+100', '#60A5FA', 1.0);
    }
    return;
  }

  if (homeowner.phase === 'calming') {
    homeowner.doorOpen = Math.max(0, homeowner.doorOpen - dt * 1.8);
    homeowner.timer -= dt;
    if (homeowner.timer <= 0) {
      homeowner.phase = 'sleeping';
      homeowner.doorOpen = 0;
    }
  }
}

function updateParticlesAndEffects(world: CatBurglarWorld, dt: number): void {
  for (let i = world.particles.length - 1; i >= 0; i -= 1) {
    const p = world.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      world.particles.splice(i, 1);
      continue;
    }
    if (p.kind === 'shard') {
      p.vy += 680 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
      if (p.y >= world.floorY - 2) {
        p.y = world.floorY - 2;
        p.vy *= -0.32;
        p.vx *= 0.62;
        p.vRot *= 0.5;
      }
    } else {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
    }
    p.alpha = Math.max(0, p.life / p.maxLife);
  }

  for (let i = world.waves.length - 1; i >= 0; i -= 1) {
    const w = world.waves[i];
    w.radius += (w.maxRadius - w.radius) * Math.min(1, dt * 6.5) + 42 * dt;
    w.alpha = Math.max(0, (1 - w.radius / w.maxRadius) * 0.85);
    if (w.radius >= w.maxRadius) {
      world.waves.splice(i, 1);
    }
  }

  for (let i = world.popups.length - 1; i >= 0; i -= 1) {
    const pop = world.popups[i];
    pop.life -= dt;
    pop.y += pop.vy * dt;
    pop.vy *= 0.94;
    if (pop.life <= 0) {
      world.popups.splice(i, 1);
    }
  }

  for (const mote of world.motes) {
    mote.phase += dt * 1.1;
    mote.x += (mote.vx + Math.sin(mote.phase) * 3) * dt;
    mote.y += mote.vy * dt;
    if (mote.y > world.floorY - 8) {
      mote.y = 32;
    }
    if (mote.x < 8) {
      mote.x = world.worldWidth - 8;
    } else if (mote.x > world.worldWidth - 8) {
      mote.x = 8;
    }
  }
}

export function stepCatBurglar(
  world: CatBurglarWorld,
  dt: number,
  input: AmcInputState
): void {
  const safeDt = Math.min(Math.max(dt, 0), 0.05);
  world.elapsed += safeDt;

  if (world.status === 'gameover') {
    world.gameOverTimer = Math.max(0, world.gameOverTimer - safeDt);
    updateParticlesAndEffects(world, safeDt);
    const wantsRestart =
      input.justPressed.a ||
      input.justPressed.start ||
      input.justPressed.up ||
      input.justPressed.action;
    if (world.gameOverTimer <= 0 && wantsRestart) {
      const fresh = createCatBurglarWorld(1, world.bestScore);
      Object.assign(world, fresh);
    }
    return;
  }

  if (input.justPressed.select) {
    world.skeletonDebug = !world.skeletonDebug;
    pushSound(world, 'pause');
  }

  if (input.justPressed.start) {
    world.status = world.status === 'paused' ? 'playing' : 'paused';
    pushSound(world, 'pause');
    return;
  }

  if (world.status === 'paused') {
    return;
  }

  if (world.nightClearTimer > 0) {
    world.nightClearTimer = Math.max(0, world.nightClearTimer - safeDt);
    updateParticlesAndEffects(world, safeDt);
    if (world.nightClearTimer <= 0 || (world.nightClearTimer < 1.05 && input.justPressed.a)) {
      const keepDebug = world.skeletonDebug;
      const next = buildNightWorld(world.night + 1, world.score, world.bestScore, world.lives);
      next.skeletonDebug = keepDebug;
      Object.assign(world, next);
    }
    return;
  }

  if (world.shakeTimer > 0) {
    world.shakeTimer = Math.max(0, world.shakeTimer - safeDt);
  }

  if (world.hitstopTimer > 0) {
    world.hitstopTimer = Math.max(0, world.hitstopTimer - safeDt);
    updateParticlesAndEffects(world, safeDt * 0.25);
    return;
  }

  const { cat } = world;
  const enc = getEncumbranceStats(world.carriedWeight);

  cat.invulnTimer = Math.max(0, cat.invulnTimer - safeDt);
  cat.dropThroughTimer = Math.max(0, cat.dropThroughTimer - safeDt);
  cat.startledTimer = Math.max(0, cat.startledTimer - safeDt);

  cat.blinkTimer -= safeDt;
  if (cat.blinkTimer <= -0.14) {
    cat.blinkTimer = 2.4 + (Math.sin(world.elapsed * 3.1) + 1) * 1.4;
  }

  const moveDir = (input.held.right ? 1 : 0) - (input.held.left ? 1 : 0);
  const jumpPressed = input.justPressed.a || input.justPressed.up;
  const jumpHeld = input.held.a || input.held.up;
  const sneakHeld = input.held.b;
  const downHeld = input.held.down;

  if (moveDir !== 0) {
    cat.facing = moveDir > 0 ? 1 : -1;
  }

  cat.sneaking = sneakHeld;
  cat.crouching = (downHeld || (sneakHeld && moveDir === 0)) && cat.grounded;

  if (
    cat.grounded &&
    (downHeld || sneakHeld) &&
    input.justPressed.a &&
    cat.y < world.floorY - 2
  ) {
    cat.dropThroughTimer = DROP_THROUGH_TIME;
    cat.grounded = false;
    cat.coyoteTimer = 0;
    cat.vy = 52;
  } else if (jumpPressed) {
    cat.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else {
    cat.jumpBufferTimer = Math.max(0, cat.jumpBufferTimer - safeDt);
  }

  if (cat.grounded) {
    cat.coyoteTimer = COYOTE_TIME;
  } else {
    cat.coyoteTimer = Math.max(0, cat.coyoteTimer - safeDt);
  }

  const maxSpeed =
    BASE_RUN_SPEED *
    enc.speedScale *
    (cat.sneaking ? SNEAK_SPEED_RATIO : cat.crouching ? 0.35 : 1);

  if (moveDir !== 0) {
    const targetVx = moveDir * maxSpeed;
    const reversing = cat.vx !== 0 && Math.sign(cat.vx) !== moveDir;
    const accel = cat.grounded ? (reversing ? 2250 : 1480) : 1080;
    if (cat.vx < targetVx) {
      cat.vx = Math.min(targetVx, cat.vx + accel * safeDt);
    } else if (cat.vx > targetVx) {
      cat.vx = Math.max(targetVx, cat.vx - accel * safeDt);
    }
  } else {
    const friction = cat.grounded ? 1420 : 320;
    if (Math.abs(cat.vx) <= friction * safeDt) {
      cat.vx = 0;
    } else {
      cat.vx -= Math.sign(cat.vx) * friction * safeDt;
    }
  }

  if (cat.jumpBufferTimer > 0 && cat.coyoteTimer > 0) {
    cat.vy = BASE_JUMP_VY * enc.jumpScale;
    cat.grounded = false;
    cat.coyoteTimer = 0;
    cat.jumpBufferTimer = 0;
    cat.squashX = 0.78;
    cat.squashY = 1.26;
    spawnDust(world, cat.x, cat.y, 4);
    pushSound(world, 'jump');
  }

  if (!jumpHeld && cat.vy < -150) {
    cat.vy *= 0.56;
  }

  const gravity = cat.vy < 0 ? RISE_GRAVITY : FALL_GRAVITY;
  cat.vy = Math.min(720, cat.vy + gravity * safeDt);

  const prevY = cat.y;
  cat.x += cat.vx * safeDt;
  cat.y += cat.vy * safeDt;

  const halfW = cat.w * 0.5;
  if (cat.x < halfW + 6) {
    cat.x = halfW + 6;
    cat.vx = Math.max(0, cat.vx);
  } else if (cat.x > world.worldWidth - halfW - 6) {
    cat.x = world.worldWidth - halfW - 6;
    cat.vx = Math.min(0, cat.vx);
  }

  const wasGrounded = cat.grounded;
  if (!wasGrounded) {
    cat.prevAirVy = Math.max(cat.prevAirVy, cat.vy);
  }
  cat.grounded = false;

  if (cat.vy >= 0 && cat.dropThroughTimer <= 0) {
    for (const plat of world.platforms) {
      const withinX = cat.x + halfW - 4 >= plat.x && cat.x - halfW + 4 <= plat.x + plat.w;
      if (withinX && prevY <= plat.y + 4 && cat.y >= plat.y) {
        cat.y = plat.y;
        cat.vy = 0;
        cat.grounded = true;
        break;
      }
    }
  }

  if (cat.y >= world.floorY) {
    cat.y = world.floorY;
    cat.vy = 0;
    cat.grounded = true;
  }

  if (!wasGrounded && cat.grounded) {
    const impact = cat.prevAirVy;
    cat.prevAirVy = 0;
    const heavyRatio = 1 + world.carriedWeight * 0.16;
    if (impact > 340) {
      cat.squashX = 1.28;
      cat.squashY = 0.74;
      const landNoise = cat.sneaking ? 4 : Math.round(((impact - 280) / 28) * heavyRatio);
      if (landNoise >= 10) {
        addNoise(world, Math.min(24, landNoise), cat.x, cat.y, '#FBBF24');
        pushSound(world, 'landHeavy');
      } else {
        pushSound(world, 'landSoft');
      }
      spawnDust(world, cat.x, cat.y, 6);
    } else {
      cat.squashX = 1.14;
      cat.squashY = 0.88;
      pushSound(world, 'landSoft');
      spawnDust(world, cat.x, cat.y, 3);
    }
  }

  cat.squashX += (1 - cat.squashX) * Math.min(1, safeDt * 14);
  cat.squashY += (1 - cat.squashY) * Math.min(1, safeDt * 14);

  const speedAbs = Math.abs(cat.vx);
  if (cat.grounded && speedAbs > 12) {
    cat.runCycle += safeDt * (6 + speedAbs * 0.065);
    if (!cat.sneaking && world.homeowner.phase === 'sleeping') {
      const stepNoise = (2.2 + world.carriedWeight * 1.15) * safeDt;
      addNoise(world, stepNoise);
    }
  } else {
    cat.runCycle *= 0.86;
  }
  cat.tailPhase += safeDt * (cat.sneaking ? 2.8 : 4.2 + speedAbs * 0.015);

  for (const food of world.foods) {
    if (food.status !== 'placed') continue;
    const dx = cat.x - food.x;
    const dy = (cat.y - cat.h * 0.5) - (food.y - 10);
    if (dx * dx + dy * dy <= 24 * 24) {
      food.status = 'carried';
      world.carriedIds.push(food.id);
      recalcCarriedWeight(world);
      pushSound(world, 'pickup');
      spawnSparkles(world, food.x, food.y - 10, '#FDE047', 7);
      addPopup(world, food.x, food.y - 22, `+${food.points}`, '#FDE047', 0.92);
    }
  }

  cat.inHideout = isCatInHideout(world);
  const inCurtain = isCatInCurtainShadow(world);
  cat.isHidden =
    (cat.inHideout && (speedAbs < 42 || cat.crouching || cat.sneaking)) || inCurtain;

  if (cat.inHideout && world.carriedIds.length > 0 && cat.grounded) {
    const count = world.carriedIds.length;
    const mult = getHaulMultiplier(count);
    let baseSum = 0;
    for (const food of world.foods) {
      if (food.status === 'carried') {
        food.status = 'banked';
        baseSum += food.points;
      }
    }
    const earned = Math.round(baseSum * mult);
    world.bankedCount += count;
    world.carriedIds = [];
    world.carriedWeight = 0;
    world.score += earned;
    world.bestScore = Math.max(world.bestScore, world.score);
    pushSound(world, 'bank');
    spawnSparkles(world, world.hideout.x + world.hideout.w * 0.5, world.floorY - 18, '#C084FC', 12);
    const label = mult > 1 ? `+${earned} x${mult}` : `+${earned}`;
    addPopup(world, world.hideout.x + world.hideout.w * 0.5, world.floorY - 34, label, '#E9D5FF', 1.12);

    if (world.bankedCount >= world.quota) {
      const clearBonus = 250 + world.night * 50;
      world.score += clearBonus;
      world.bestScore = Math.max(world.bestScore, world.score);
      world.nightClearTimer = 1.65;
      world.homeowner.phase = 'sleeping';
      world.homeowner.doorOpen = 0;
      world.noise = 0;
      pushSound(world, 'nightClear');
      spawnSparkles(world, cat.x, cat.y - 24, '#FDE047', 16);
      addPopup(world, cat.x, cat.y - 46, `+${clearBonus}`, '#FDE047', 1.25);
      return;
    }
  }

  updateBreakables(world, safeDt);
  updateHomeowner(world, safeDt);

  if (world.homeowner.phase === 'sleeping' && world.noise < 100) {
    const quietDecay = cat.inHideout ? 24 : cat.sneaking || speedAbs < 12 ? 11.5 : 4.5;
    world.noise = Math.max(0, world.noise - quietDecay * safeDt);
  }

  updateParticlesAndEffects(world, safeDt);
}

export function serializeCatBurglar(world: CatBurglarWorld): Record<string, unknown> {
  return {
    night: world.night,
    score: world.score,
    bestScore: world.bestScore,
    lives: world.lives,
    bankedCount: world.bankedCount,
    noise: Math.round(world.noise),
    catX: Math.round(world.cat.x),
    catY: Math.round(world.cat.y),
    foods: world.foods.map((f) => ({ id: f.id, status: f.status })),
    breakables: world.breakables.map((b) => ({ id: b.id, state: b.state, x: Math.round(b.x) })),
  };
}

export function deserializeCatBurglar(
  world: CatBurglarWorld,
  data: Record<string, unknown>
): boolean {
  if (typeof data.night !== 'number' || typeof data.score !== 'number') {
    return false;
  }
  const safeNight = Math.max(1, Math.min(99, Math.floor(data.night)));
  const safeScore = Math.max(0, Math.floor(data.score));
  const safeBest = typeof data.bestScore === 'number' ? Math.max(safeScore, Math.floor(data.bestScore)) : safeScore;
  const safeLives =
    typeof data.lives === 'number' ? Math.max(1, Math.min(MAX_LIVES, Math.floor(data.lives))) : MAX_LIVES;

  const rebuilt = buildNightWorld(safeNight, safeScore, safeBest, safeLives);

  if (typeof data.noise === 'number') {
    rebuilt.noise = Math.max(0, Math.min(95, data.noise));
  }
  if (typeof data.catX === 'number') {
    rebuilt.cat.x = Math.max(24, Math.min(rebuilt.worldWidth - 24, data.catX));
  }
  if (typeof data.catY === 'number') {
    rebuilt.cat.y = Math.max(60, Math.min(FLOOR_Y, data.catY));
  }

  if (Array.isArray(data.foods)) {
    const statusMap = new Map<string, string>();
    for (const entry of data.foods) {
      if (entry && typeof entry === 'object' && 'id' in entry && 'status' in entry) {
        const rec = entry as { id: unknown; status: unknown };
        if (typeof rec.id === 'string' && typeof rec.status === 'string') {
          statusMap.set(rec.id, rec.status);
        }
      }
    }
    rebuilt.carriedIds = [];
    rebuilt.bankedCount = 0;
    for (const food of rebuilt.foods) {
      const savedStatus = statusMap.get(food.id);
      if (savedStatus === 'banked' || savedStatus === 'carried' || savedStatus === 'placed') {
        food.status = savedStatus;
        if (savedStatus === 'carried') rebuilt.carriedIds.push(food.id);
        if (savedStatus === 'banked') rebuilt.bankedCount += 1;
      }
    }
    recalcCarriedWeight(rebuilt);
  }

  if (Array.isArray(data.breakables)) {
    const stateMap = new Map<string, { state: string; x?: number }>();
    for (const entry of data.breakables) {
      if (entry && typeof entry === 'object' && 'id' in entry && 'state' in entry) {
        const rec = entry as { id: unknown; state: unknown; x?: unknown };
        if (typeof rec.id === 'string' && typeof rec.state === 'string') {
          stateMap.set(rec.id, {
            state: rec.state,
            x: typeof rec.x === 'number' ? rec.x : undefined,
          });
        }
      }
    }
    for (const b of rebuilt.breakables) {
      const saved = stateMap.get(b.id);
      if (saved && saved.state === 'shattered') {
        b.state = 'shattered';
        b.y = FLOOR_Y;
      }
      if (saved && saved.x !== undefined) {
        b.x = Math.max(b.shelfMinX, Math.min(b.shelfMaxX, saved.x));
      }
    }
  }

  Object.assign(world, rebuilt);
  return true;
}
