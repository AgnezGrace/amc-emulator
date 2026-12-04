import { createWildlife, wildOccupies, playerWildContact, defeatWild, updateWildlife, serializeWildlife, restoreWildlife } from './wildlife';
import { hasAnyJustPressed, type AmcInputState } from '../../types/amc';
import { decidePreyMove } from './preyAi';
import type {
  ArenaRock,
  DifficultyProfile,
  FloatingScore,
  GridPoint,
  PreyAiTier,
  PreySpecies,
  SerpentParticle,
  SerpentSoundEvent,
  SerpentWorldState,
} from './types';

export { decidePreyMove };

export const GRID_SIZE = 20;
export const GRID_COLS = 20;
export const GRID_ROWS = 26;
export const MIN_SERPENT_LENGTH = 3;
export const LUNGE_DISTANCE = 3;
export const LUNGE_FLASH_SEC = 0.28;
export const LUNGE_COOLDOWN_SEC = 0.3;

const PARTICLE_POOL_SIZE = 112;
const FLOATING_SCORE_POOL_SIZE = 12;

export function stepSerpent(
  segments: readonly GridPoint[],
  dir: GridPoint,
  food: GridPoint,
  gridCols: number,
  gridRows: number = gridCols
): { segments: GridPoint[]; ate: boolean; collided: boolean } {
  const head = segments[0];
  const nextHead = { x: head.x + dir.x, y: head.y + dir.y };
  if (nextHead.x < 0 || nextHead.x >= gridCols || nextHead.y < 0 || nextHead.y >= gridRows) {
    return { segments: [...segments], ate: false, collided: true };
  }
  const ate = nextHead.x === food.x && nextHead.y === food.y;
  const bodyToCheck = ate ? segments : segments.slice(0, -1);
  if (bodyToCheck.some((seg) => seg.x === nextHead.x && seg.y === nextHead.y)) {
    return { segments: [...segments], ate: false, collided: true };
  }
  const nextSegments = [nextHead, ...bodyToCheck];
  return { segments: nextSegments, ate, collided: false };
}

export function nextRandom(world: SerpentWorldState): number {
  let t = (world.rngState + 0x6d2b79f5) | 0;
  world.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function computeDifficultyProfile(
  elapsedSec: number,
  eatenCount: number
): DifficultyProfile {
  const eatFactor = 1 - Math.exp(-Math.max(0, eatenCount) / 13.5);
  const timeFactor = 1 - Math.exp(-Math.max(0, elapsedSec) / 92);
  const intensity = Math.max(0, Math.min(1, eatFactor * 0.78 + timeFactor * 0.22));

  const aiTier: PreyAiTier =
    eatenCount >= 18 || intensity >= 0.8
      ? 4
      : eatenCount >= 12 || intensity >= 0.6
        ? 3
        : eatenCount >= 7 || intensity >= 0.38
          ? 2
          : eatenCount >= 3 || intensity >= 0.18
            ? 1
            : 0;

  const stepInterval = Number((0.168 - intensity * 0.076).toFixed(4));
  const senseRadius = Number((3.2 + intensity * 5.8).toFixed(2));
  const fleeIntervalSteps = aiTier === 0 ? 4 : aiTier <= 2 ? 3 : aiTier === 3 ? 2 : 1;
  const smartness = Number((0.26 + intensity * 0.72).toFixed(2));
  const maxRocks = eatenCount < 5 ? 0 : Math.min(6, Math.floor((eatenCount - 2) / 4));
  const rarePreyChance = Number((0.12 + intensity * 0.34).toFixed(2));

  return {
    intensity,
    aiTier,
    stepInterval,
    senseRadius,
    fleeIntervalSteps,
    smartness,
    maxRocks,
    rarePreyChance,
  };
}

function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

function isTileBlocked(
  x: number,
  y: number,
  segments: readonly GridPoint[],
  rocks: readonly ArenaRock[],
  gridCols: number,
  gridRows: number
): boolean {
  if (x < 0 || x >= gridCols || y < 0 || y >= gridRows) {
    return true;
  }
  for (let i = 0; i < segments.length; i += 1) {
    if (segments[i].x === x && segments[i].y === y) {
      return true;
    }
  }
  for (let i = 0; i < rocks.length; i += 1) {
    if (rocks[i].x === x && rocks[i].y === y) {
      return true;
    }
  }
  return false;
}

function createParticlePool(): SerpentParticle[] {
  const pool: SerpentParticle[] = [];
  for (let i = 0; i < PARTICLE_POOL_SIZE; i += 1) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.3,
      size: 2,
      color: '#E13660',
    });
  }
  return pool;
}

function createFloatingScorePool(): FloatingScore[] {
  const pool: FloatingScore[] = [];
  for (let i = 0; i < FLOATING_SCORE_POOL_SIZE; i += 1) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      text: '',
      life: 0,
      maxLife: 0.7,
      color: '#FFFFFF',
    });
  }
  return pool;
}

function emitParticles(
  world: SerpentWorldState,
  gx: number,
  gy: number,
  count: number,
  colors: readonly string[],
  speedMin: number,
  speedMax: number,
  sizeMin: number,
  sizeMax: number
): void {
  let spawned = 0;
  for (let i = 0; i < world.particles.length && spawned < count; i += 1) {
    const p = world.particles[i];
    if (p.active) continue;
    const angle = nextRandom(world) * Math.PI * 2;
    const speed = speedMin + nextRandom(world) * (speedMax - speedMin);
    p.active = true;
    p.x = gx + 0.5;
    p.y = gy + 0.5;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed;
    p.maxLife = 0.24 + nextRandom(world) * 0.28;
    p.life = p.maxLife;
    p.size = sizeMin + nextRandom(world) * (sizeMax - sizeMin);
    p.color = colors[Math.floor(nextRandom(world) * colors.length)] ?? '#FFFFFF';
    spawned += 1;
  }
}

function emitFloatingScore(
  world: SerpentWorldState,
  gx: number,
  gy: number,
  text: string,
  color: string
): void {
  for (let i = 0; i < world.floatingScores.length; i += 1) {
    const fs = world.floatingScores[i];
    if (!fs.active) {
      fs.active = true;
      fs.x = gx + 0.5;
      fs.y = gy + 0.35;
      fs.text = text;
      fs.maxLife = 0.72;
      fs.life = 0.72;
      fs.color = color;
      return;
    }
  }
}

function choosePreySpecies(world: SerpentWorldState, profile: DifficultyProfile): {
  species: PreySpecies;
  points: number;
} {
  if (world.eatenCount < 2) {
    return { species: 'mouse', points: 10 };
  }
  const roll = nextRandom(world);
  if (roll < profile.rarePreyChance * 0.48) {
    return { species: 'firefly', points: 35 };
  }
  if (roll < profile.rarePreyChance + 0.22) {
    return { species: 'frog', points: 20 };
  }
  return { species: 'mouse', points: 10 };
}

function spawnPrey(world: SerpentWorldState, fixedPoint?: GridPoint): void {
  const profile = computeDifficultyProfile(world.elapsedTime, world.eatenCount);
  const head = world.segments[0];
  let target = fixedPoint;

  if (!target) {
    const preferred: GridPoint[] = [];
    const fallback: GridPoint[] = [];
    for (let y = 0; y < world.gridRows; y += 1) {
      for (let x = 0; x < world.gridCols; x += 1) {
        if (isTileBlocked(x, y, world.segments, world.rocks, world.gridCols, world.gridRows) || wildOccupies(world, { x, y })) {
          continue;
        }
        const dist = manhattan(x, y, head.x, head.y);
        const pt = { x, y };
        if (dist >= 4) {
          preferred.push(pt);
        }
        fallback.push(pt);
      }
    }
    const pool = preferred.length > 0 ? preferred : fallback;
    if (pool.length > 0) {
      target = pool[Math.floor(nextRandom(world) * pool.length)];
    } else {
      target = { x: 11, y: 10 };
    }
  }

  const chosen = fixedPoint
    ? { species: 'mouse' as PreySpecies, points: 10 }
    : choosePreySpecies(world, profile);
  world.prey = {
    x: target.x,
    y: target.y,
    prevX: target.x,
    prevY: target.y,
    moveProgress: 1,
    species: chosen.species,
    facingX: -1,
    facingY: 0,
    fleeCooldown: Math.max(2, profile.fleeIntervalSteps),
    alerted: false,
    hopPhase: 0,
    points: chosen.points,
  };
}

function trySproutRock(world: SerpentWorldState, profile: DifficultyProfile): boolean {
  if (world.rocks.length >= profile.maxRocks) {
    return false;
  }
  const head = world.segments[0];
  const candidates: GridPoint[] = [];
  for (let y = 1; y < world.gridRows - 1; y += 1) {
    for (let x = 1; x < world.gridCols - 1; x += 1) {
      if (isTileBlocked(x, y, world.segments, world.rocks, world.gridCols, world.gridRows) || wildOccupies(world, { x, y })) {
        continue;
      }
      if (x === world.prey.x && y === world.prey.y) {
        continue;
      }
      if (manhattan(x, y, head.x, head.y) < 5) {
        continue;
      }
      const inForwardCorridor =
        (world.dir.x !== 0 && y === head.y && Math.sign(x - head.x) === world.dir.x) ||
        (world.dir.y !== 0 && x === head.x && Math.sign(y - head.y) === world.dir.y);
      if (inForwardCorridor) {
        continue;
      }
      const nearExistingRock = world.rocks.some(
        (r) => Math.abs(r.x - x) <= 2 && Math.abs(r.y - y) <= 2
      );
      if (nearExistingRock) {
        continue;
      }
      candidates.push({ x, y });
    }
  }

  if (candidates.length === 0) {
    return false;
  }
  const pick = candidates[Math.floor(nextRandom(world) * candidates.length)];
  world.rocks.push({
    x: pick.x,
    y: pick.y,
    telegraphTimer: 2.2,
    solid: false,
    seed: nextRandom(world),
  });
  return true;
}

function handlePreyCaptured(
  world: SerpentWorldState,
  lungeBonus: boolean,
  onSound?: (event: SerpentSoundEvent) => void
): void {
  const catchX = world.prey.x;
  const catchY = world.prey.y;
  const caughtSpecies = world.prey.species;
  world.eatenCount += 1;
  world.streak = world.streakTimer > 0 ? Math.min(4, world.streak + 1) : 1;
  world.streakTimer = 4.6;
  const basePoints = lungeBonus ? Math.round(world.prey.points * 1.5) : world.prey.points;
  const gained = basePoints * world.streak;
  world.score += gained;
  world.highScore = Math.max(world.highScore, world.score);
  world.digestPulse = 0;
  world.hitstopTimer = lungeBonus ? 0.052 : caughtSpecies === 'firefly' ? 0.048 : 0.032;
  world.shakeTrauma = Math.min(
    1,
    world.shakeTrauma + (lungeBonus ? 0.38 : caughtSpecies === 'firefly' ? 0.35 : 0.16)
  );

  const burstColors = lungeBonus
    ? ['#E13660', '#F45C7F', '#F8FAFC', '#C8204B']
    : caughtSpecies === 'firefly'
      ? ['#38BDF8', '#E2E8F0', '#FFFFFF', '#2DD4BF']
      : caughtSpecies === 'frog'
        ? ['#4ADE80', '#38BDF8', '#ECFDF5']
        : ['#E2E8F0', '#FDA4AF', '#FFFFFF'];

  emitParticles(
    world,
    catchX,
    catchY,
    lungeBonus ? 22 : caughtSpecies === 'firefly' ? 20 : 14,
    burstColors,
    1.5,
    4.8,
    1.8,
    3.9
  );
  const label = lungeBonus
    ? `⚡ +${gained}`
    : world.streak > 1
      ? `+${gained} ×${world.streak}`
      : `+${gained}`;
  emitFloatingScore(
    world,
    catchX,
    catchY,
    label,
    lungeBonus ? '#FDA4AF' : caughtSpecies === 'firefly' ? '#BAE6FD' : '#F8FAFC'
  );

  onSound?.(lungeBonus || caughtSpecies !== 'mouse' ? 'eatRare' : 'eat');

  const nextProfile = computeDifficultyProfile(world.elapsedTime, world.eatenCount);
  spawnPrey(world);
  if (world.eatenCount >= 5 && world.eatenCount % 4 === 1) {
    trySproutRock(world, nextProfile);
  }
}

export function activateLightningBoost(
  world: SerpentWorldState,
  onSound?: (event: SerpentSoundEvent) => void
): boolean {
  if (world.gameOver || world.boostCooldown > 0) {
    return false;
  }
  if (world.segments.length <= MIN_SERPENT_LENGTH) {
    world.boostDeniedFlash = 0.45;
    onSound?.('boostDenied');
    return false;
  }

  const activeDir = world.dirQueue.length > 0 ? world.dirQueue[0] : world.dir;
  const shortened = world.segments.slice(0, -1);

  const firstHead = {
    x: shortened[0].x + activeDir.x,
    y: shortened[0].y + activeDir.y,
  };
  const firstWildContact = playerWildContact(world, firstHead, true);
  const firstProbe = stepSerpent(
    shortened, activeDir,
    firstWildContact === 'bite' ? firstHead : world.prey,
    world.gridCols, world.gridRows
  );
  const firstHitsRock = world.rocks.some(
    (r) => r.solid && r.x === firstHead.x && r.y === firstHead.y
  );

  if (firstProbe.collided || firstHitsRock) {
    world.boostDeniedFlash = 0.45;
    onSound?.('boostDenied');
    return false;
  }

  if (world.dirQueue.length > 0) {
    world.dir = world.dirQueue.shift()!;
  }

  const lungeFrom: GridPoint = { ...world.segments[0] };
  const shedTail = world.segments[world.segments.length - 1];

  let currentSegments = shortened.map((p) => ({ ...p }));
  let atePrey = false;
  let hitWild = false;
  let stepsTaken = 0;

  for (let step = 0; step < LUNGE_DISTANCE; step += 1) {
    const nextHead = {
      x: currentSegments[0].x + world.dir.x,
      y: currentSegments[0].y + world.dir.y,
    };
    const hitsRock = world.rocks.some(
      (r) => r.solid && r.x === nextHead.x && r.y === nextHead.y
    );
    const contact = playerWildContact(world, nextHead, true);
    if (hitsRock) {
      break;
    }
    const res = stepSerpent(
      currentSegments,
      world.dir,
      contact === 'bite' ? nextHead : world.prey,
      world.gridCols,
      world.gridRows
    );
    if (res.collided) {
      break;
    }

    currentSegments = res.segments;
    stepsTaken += 1;

    emitParticles(
      world,
      nextHead.x,
      nextHead.y,
      4,
      ['#E13660', '#F45C7F', '#E2E8F0'],
      0.8,
      2.6,
      1.3,
      2.6
    );

    if (contact === 'bite') {
      hitWild = true;
      break;
    }
    if (res.ate) {
      atePrey = true;
      break;
    }
  }

  world.segments = currentSegments;
  world.prevSegments = currentSegments.map((p) => ({ ...p }));
  world.moveTimer = 0;
  world.moveProgress = 1;
  world.lungeFrom = lungeFrom;
  world.lungeTo = { ...world.segments[0] };
  world.lungeSteps = stepsTaken;
  world.lungeFlashTimer = LUNGE_FLASH_SEC;
  world.boostTimer = LUNGE_FLASH_SEC;
  world.boostDurationMax = LUNGE_FLASH_SEC;
  world.boostCooldown = LUNGE_COOLDOWN_SEC;
  world.shakeTrauma = Math.min(1, world.shakeTrauma + 0.24);

  emitParticles(
    world,
    shedTail.x,
    shedTail.y,
    14,
    ['#E13660', '#C8204B', '#7F1130', '#E2E8F0'],
    1.2,
    3.9,
    1.5,
    3.2
  );
  emitFloatingScore(world, shedTail.x, shedTail.y, '-1 ⚡', '#F45C7F');
  onSound?.('boost');
  if (hitWild) awardWildDefeat(world, onSound);

  if (atePrey) {
    handlePreyCaptured(world, true, onSound);
  }

  return true;
}

function awardWildDefeat(world: SerpentWorldState, onSound?: (event: SerpentSoundEvent) => void): void {
  const points = defeatWild(world);
  if (!points) return;
  world.score += points;
  world.digestPulse = 0;
  world.highScore = Math.max(world.score, world.highScore);
  world.shakeTrauma = Math.min(1, world.shakeTrauma + 0.22);
  const head = world.segments[0];
  emitFloatingScore(world, head.x, head.y, `+${points}`, '#DCE7F1');
  emitParticles(world, head.x, head.y, 12, ['#DCE7F1', '#94A3B8'], 1.2, 3.2, 1.4, 2.8);
  onSound?.('eatRare');
}

export function createSerpentWorld(highScore = 0, seed = 4219): SerpentWorldState {
  const startSegments: GridPoint[] = [
    { x: 7, y: 13 },
    { x: 6, y: 13 },
    { x: 5, y: 13 },
  ];
  const world: SerpentWorldState = {
    wildlife: createWildlife(seed),
    gridSize: GRID_COLS,
    gridCols: GRID_COLS,
    gridRows: GRID_ROWS,
    segments: startSegments.map((p) => ({ ...p })),
    prevSegments: startSegments.map((p) => ({ ...p })),
    dir: { x: 1, y: 0 },
    dirQueue: [],
    moveTimer: 0,
    moveProgress: 1,
    prey: {
      x: 13,
      y: 13,
      prevX: 13,
      prevY: 13,
      moveProgress: 1,
      species: 'mouse',
      facingX: -1,
      facingY: 0,
      fleeCooldown: 3,
      alerted: false,
      hopPhase: 0,
      points: 10,
    },
    rocks: [],
    score: 0,
    highScore: Math.max(0, Math.round(highScore)),
    eatenCount: 0,
    streak: 0,
    streakTimer: 0,
    elapsedTime: 0,
    digestPulse: -1,
    tonguePhase: 0,
    boostTimer: 0,
    boostDurationMax: LUNGE_FLASH_SEC,
    boostCooldown: 0,
    boostDeniedFlash: 0,
    lungeFlashTimer: 0,
    lungeFrom: null,
    lungeTo: null,
    lungeSteps: 0,
    panicHopCooldown: 0,
    hitstopTimer: 0,
    shakeTrauma: 0,
    gameOver: false,
    gameOverLock: 0,
    particles: createParticlePool(),
    floatingScores: createFloatingScorePool(),
    rngState: seed | 0,
  };
  spawnPrey(world, { x: 13, y: 13 });
  return world;
}

function enqueueDirection(world: SerpentWorldState, next: GridPoint): boolean {
  const last = world.dirQueue.length > 0 ? world.dirQueue[world.dirQueue.length - 1] : world.dir;
  if (last.x + next.x === 0 && last.y + next.y === 0) {
    return false;
  }
  if (last.x === next.x && last.y === next.y) {
    return false;
  }
  if (world.dirQueue.length < 2) {
    world.dirQueue.push(next);
    return true;
  }
  return false;
}

export function stepSerpentWorld(
  world: SerpentWorldState,
  dt: number,
  input: AmcInputState,
  onSound?: (event: SerpentSoundEvent) => void
): void {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);

  for (let i = 0; i < world.particles.length; i += 1) {
    const p = world.particles[i];
    if (!p.active) continue;
    p.life -= clampedDt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
    p.vx *= Math.max(0, 1 - clampedDt * 4.5);
    p.vy *= Math.max(0, 1 - clampedDt * 4.5);
  }

  for (let i = 0; i < world.floatingScores.length; i += 1) {
    const fs = world.floatingScores[i];
    if (!fs.active) continue;
    fs.life -= clampedDt;
    if (fs.life <= 0) {
      fs.active = false;
      continue;
    }
    fs.y -= clampedDt * 1.15;
  }

  world.shakeTrauma = Math.max(0, world.shakeTrauma - clampedDt * 2.4);
  world.boostCooldown = Math.max(0, world.boostCooldown - clampedDt);
  world.boostDeniedFlash = Math.max(0, world.boostDeniedFlash - clampedDt);
  if (world.lungeFlashTimer > 0) {
    world.lungeFlashTimer = Math.max(0, world.lungeFlashTimer - clampedDt);
    if (world.lungeFlashTimer === 0) {
      world.lungeFrom = null;
      world.lungeTo = null;
      world.lungeSteps = 0;
    }
  }

  if (world.gameOver) {
    world.gameOverLock = Math.max(0, world.gameOverLock - clampedDt);
    if (world.gameOverLock <= 0 && hasAnyJustPressed(input)) {
      const preservedBest = Math.max(world.highScore, world.score);
      const nextSeed = (world.rngState + 7919) | 0;
      const fresh = createSerpentWorld(preservedBest, nextSeed);
      Object.assign(world, fresh);
      onSound?.('restart');
    }
    return;
  }

  let queued = false;
  if (input.justPressed.up) queued = enqueueDirection(world, { x: 0, y: -1 }) || queued;
  if (input.justPressed.down) queued = enqueueDirection(world, { x: 0, y: 1 }) || queued;
  if (input.justPressed.left) queued = enqueueDirection(world, { x: -1, y: 0 }) || queued;
  if (input.justPressed.right) queued = enqueueDirection(world, { x: 1, y: 0 }) || queued;
  if (queued) {
    onSound?.('turn');
  }

  if (input.justPressed.action || input.justPressed.a) {
    activateLightningBoost(world, onSound);
  }

  if (world.hitstopTimer > 0) {
    world.hitstopTimer = Math.max(0, world.hitstopTimer - clampedDt);
    return;
  }

  world.elapsedTime += clampedDt;
  if (world.boostTimer > 0) {
    world.boostTimer = Math.max(0, world.boostTimer - clampedDt);
  }

  const lunging = world.lungeFlashTimer > 0;
  world.tonguePhase += clampedDt * (lunging ? 15 : world.prey.alerted ? 9.5 : 4.2);
  world.prey.hopPhase += clampedDt * (world.prey.alerted ? 12 : 5.5);

  if (world.prey.moveProgress < 1) {
    world.prey.moveProgress = Math.min(1, world.prey.moveProgress + clampedDt * 8.2);
  }

  if (world.digestPulse >= 0) {
    world.digestPulse += clampedDt * 3.8;
    if (world.digestPulse > 1.15) {
      world.digestPulse = -1;
    }
  }

  if (world.streakTimer > 0) {
    world.streakTimer = Math.max(0, world.streakTimer - clampedDt);
    if (world.streakTimer === 0) {
      world.streak = 0;
    }
  }

  for (let i = 0; i < world.rocks.length; i += 1) {
    const rock = world.rocks[i];
    if (!rock.solid) {
      rock.telegraphTimer -= clampedDt;
      if (rock.telegraphTimer <= 0) {
        const occupied =
          world.segments.some((s) => s.x === rock.x && s.y === rock.y) ||
          (world.prey.x === rock.x && world.prey.y === rock.y) || wildOccupies(world, rock);
        if (!occupied) {
          rock.solid = true;
          rock.telegraphTimer = 0;
          emitParticles(
            world,
            rock.x,
            rock.y,
            6,
            ['#64748B', '#94A3B8', '#34D399'],
            0.8,
            2.2,
            1.6,
            3.2
          );
          onSound?.('rock');
        } else {
          rock.telegraphTimer = 0.6;
        }
      }
    }
  }

  const profile = computeDifficultyProfile(world.elapsedTime, world.eatenCount);
  const effectiveInterval = profile.stepInterval;

  world.moveTimer += clampedDt;

  if (world.moveTimer >= effectiveInterval) {
    world.moveTimer = Math.min(world.moveTimer - effectiveInterval, effectiveInterval * 0.5);
    if (world.dirQueue.length > 0) {
      world.dir = world.dirQueue.shift()!;
    }

    const head = world.segments[0];
    const nextHead = { x: head.x + world.dir.x, y: head.y + world.dir.y };
    const hitSolidRock = world.rocks.some(
      (r) => r.solid && r.x === nextHead.x && r.y === nextHead.y
    );

    const wildContact = playerWildContact(world, nextHead);
    const stepResult = stepSerpent(
      world.segments,
      world.dir,
      wildContact === 'bite' ? nextHead : world.prey,
      world.gridCols,
      world.gridRows
    );

    if (stepResult.collided || hitSolidRock) {
      world.gameOver = true;
      world.boostTimer = 0;
      world.lungeFlashTimer = 0;
      world.gameOverLock = 0.32;
      world.shakeTrauma = 0.85;
      world.highScore = Math.max(world.highScore, world.score);
      emitParticles(
        world,
        head.x,
        head.y,
        18,
        ['#E13660', '#F45C7F', '#E2E8F0', '#FFFFFF'],
        1.4,
        4.6,
        2,
        4.2
      );
      onSound?.('hit');
      return;
    }

    world.prevSegments = world.segments.map((s) => ({ ...s }));
    if (stepResult.ate) {
      const tail = world.segments[world.segments.length - 1];
      world.prevSegments.push({ ...tail });
    }
    world.segments = stepResult.segments;
    if (wildContact === 'bite') awardWildDefeat(world, onSound);

    if (stepResult.ate && wildContact !== 'bite') {
      handlePreyCaptured(world, false, onSound);
    } else {
      world.prey.fleeCooldown = Math.max(0, world.prey.fleeCooldown - 1);
      world.panicHopCooldown = Math.max(0, world.panicHopCooldown - 1);
      const canLunge = world.segments.length > MIN_SERPENT_LENGTH;
      const decision = decidePreyMove(
        world.prey,
        world.segments,
        world.dir,
        [...world.rocks, ...(world.wildlife.active?.segments ?? []).map((p) => ({ ...p, solid: true, telegraphTimer: 0, seed: 0 }))],
        world.gridCols,
        profile,
        () => nextRandom(world),
        world.gridRows,
        canLunge
      );
      world.prey.alerted = decision.alerted;
      world.prey.facingX = decision.facingX;
      world.prey.facingY = decision.facingY;

      if (decision.moved) {
        const oldX = world.prey.x;
        const oldY = world.prey.y;
        const useDoubleHop =
          Boolean(decision.doubleStep) &&
          decision.secondX !== undefined &&
          decision.secondY !== undefined &&
          world.panicHopCooldown === 0;

        world.prey.prevX = oldX;
        world.prey.prevY = oldY;
        world.prey.x = useDoubleHop ? decision.secondX! : decision.nextX;
        world.prey.y = useDoubleHop ? decision.secondY! : decision.nextY;
        world.prey.moveProgress = 0;

        const speciesCoolBonus = world.prey.species === 'firefly' ? -1 : 0;
        const minCadence = profile.aiTier >= 4 ? 1 : 2;
        world.prey.fleeCooldown = Math.max(
          minCadence,
          profile.fleeIntervalSteps + speciesCoolBonus
        );

        if (useDoubleHop) {
          world.panicHopCooldown = 5;
          emitParticles(
            world,
            decision.nextX,
            decision.nextY,
            6,
            ['#E2E8F0', '#38BDF8', '#A7F3D0'],
            0.9,
            2.4,
            1.4,
            2.8
          );
        }

        emitParticles(
          world,
          oldX,
          oldY,
          4,
          world.prey.species === 'firefly' ? ['#38BDF8', '#E2E8F0'] : ['#A7F3D0', '#34D399'],
          0.6,
          1.8,
          1.4,
          2.6
        );
        if (decision.alerted) {
          onSound?.('flee');
        }
      }
    }
  }

  // Advance on every active frame, independently of the player's grid tick.
  const wildTick = updateWildlife(world, clampedDt, effectiveInterval);
  if (wildTick === 'ate') {
      // Stolen prey does not reward the player or advance the player's AI difficulty.
      spawnPrey(world);
    } else if (wildTick === 'player-hit') {
      world.gameOver = true;
      world.gameOverLock = 0.32;
      world.boostTimer = 0;
      world.lungeFlashTimer = 0;
      world.shakeTrauma = 0.85;
      world.highScore = Math.max(world.highScore, world.score);
      emitParticles(world, world.segments[0].x, world.segments[0].y, 18, ['#E13660', '#F45C7F', '#E2E8F0'], 1.4, 4.6, 2, 4.2);
      onSound?.('hit');
  }

  world.moveProgress = Math.min(1, world.moveTimer / Math.max(0.01, effectiveInterval));
}

export function serializeSerpentWorld(world: SerpentWorldState): Record<string, unknown> {
  return {
    gridCols: world.gridCols,
    gridRows: world.gridRows,
    wildlife: serializeWildlife(world.wildlife),
    segments: world.segments,
    dir: world.dir,
    score: world.score,
    highScore: Math.max(world.highScore, world.score),
    eatenCount: world.eatenCount,
    elapsedTime: Math.round(world.elapsedTime),
    rocks: world.rocks
      .filter((r) => r.solid)
      .map((r) => ({ x: r.x, y: r.y, seed: r.seed })),
  };
}

export function deserializeSerpentWorld(
  world: SerpentWorldState,
  state: Record<string, unknown>
): boolean {
  const best =
    typeof state.highScore === 'number'
      ? Math.max(0, Math.round(state.highScore))
      : typeof state.score === 'number'
        ? Math.max(0, Math.round(state.score))
        : 0;

  if (
    (typeof state.gridCols === 'number' && state.gridCols !== GRID_COLS) ||
    (typeof state.gridRows === 'number' && state.gridRows !== GRID_ROWS)
  ) {
    const clean = createSerpentWorld(best, world.rngState);
    Object.assign(world, clean);
    return true;
  }

  if (!Array.isArray(state.segments) || state.segments.length < 2) {
    return false;
  }
  const parsed: GridPoint[] = [];
  for (const item of state.segments) {
    if (
      typeof item !== 'object' ||
      item === null ||
      typeof (item as GridPoint).x !== 'number' ||
      typeof (item as GridPoint).y !== 'number'
    ) {
      return false;
    }
    parsed.push({
      x: Math.max(0, Math.min(GRID_COLS - 1, Math.round((item as GridPoint).x))),
      y: Math.max(0, Math.min(GRID_ROWS - 1, Math.round((item as GridPoint).y))),
    });
  }

  const fresh = createSerpentWorld(best, world.rngState);
  fresh.segments = parsed;
  fresh.prevSegments = parsed.map((p) => ({ ...p }));
  fresh.score = typeof state.score === 'number' ? Math.max(0, Math.round(state.score)) : 0;
  fresh.highScore = Math.max(best, fresh.score);
  fresh.eatenCount =
    typeof state.eatenCount === 'number'
      ? Math.max(0, Math.round(state.eatenCount))
      : Math.max(0, parsed.length - 3);
  fresh.elapsedTime =
    typeof state.elapsedTime === 'number' ? Math.max(0, state.elapsedTime) : 0;

  if (
    typeof state.dir === 'object' &&
    state.dir !== null &&
    typeof (state.dir as GridPoint).x === 'number' &&
    typeof (state.dir as GridPoint).y === 'number'
  ) {
    const dx = Math.sign((state.dir as GridPoint).x);
    const dy = Math.sign((state.dir as GridPoint).y);
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      fresh.dir = { x: dx, y: dy };
    }
  } else if (parsed.length >= 2) {
    const dx = Math.sign(parsed[0].x - parsed[1].x);
    const dy = Math.sign(parsed[0].y - parsed[1].y);
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      fresh.dir = { x: dx, y: dy };
    }
  }

  if (Array.isArray(state.rocks)) {
    const parsedRocks: ArenaRock[] = [];
    for (const item of state.rocks) {
      if (
        typeof item === 'object' &&
        item !== null &&
        typeof (item as ArenaRock).x === 'number' &&
        typeof (item as ArenaRock).y === 'number'
      ) {
        const rx = Math.max(0, Math.min(GRID_COLS - 1, Math.round((item as ArenaRock).x)));
        const ry = Math.max(0, Math.min(GRID_ROWS - 1, Math.round((item as ArenaRock).y)));
        if (!parsed.some((s) => s.x === rx && s.y === ry)) {
          parsedRocks.push({
            x: rx,
            y: ry,
            telegraphTimer: 0,
            solid: true,
            seed: typeof (item as ArenaRock).seed === 'number' ? (item as ArenaRock).seed : 0.5,
          });
        }
      }
    }
    fresh.rocks = parsedRocks.slice(0, 6);
  }

  restoreWildlife(fresh, state.wildlife);
  spawnPrey(fresh);
  Object.assign(world, fresh);
  return true;
}
