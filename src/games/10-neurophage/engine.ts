import { CortexV2 } from '../../core/cortex';
import { getCortexPlannerRuntime } from '../../core/cortexPlanner';
import { NEUROPHAGE_CONFIG } from './config';
import { clamp, classifyTapOnArena } from './arena';
import { resolveOrganismBodySeparation } from './collision';
import {
  createTargetingIntentEvent,
  pushSurfaceRipple,
  setAttackIntent,
  setMoveIntent,
  stepOrganismCombat,
} from './combat';
import { createInitialBotBrain, notifyBotTargetingIntent, stepBotIntelligence } from './intelligence';
import { buildLabyrinthNavGrid, clampPointAlongWallRayInto, getWallsForLayout } from './labyrinth';
import { stepOrganismLocomotion } from './locomotion';
import { createOrganism, triggerLethalFeeding } from './morphology';
import { createDefaultStats } from './save';
import { stepVenom } from './venom';
import type {
  ArenaLayout,
  DissolveDroplet,
  NeurophageStats,
  NeurophageWorld,
  OrganismState,
  SlimeResidue,
  TargetingIntentEvent,
} from './types';

function createDropletPool(): DissolveDroplet[] {
  const pool: DissolveDroplet[] = [];
  for (let i = 0; i < NEUROPHAGE_CONFIG.dropletPoolSize; i += 1) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 2,
      age: 0,
      maxAge: 0.4,
      tone: 'player',
    });
  }
  return pool;
}

function createSlimePool(): SlimeResidue[] {
  const pool: SlimeResidue[] = [];
  for (let i = 0; i < NEUROPHAGE_CONFIG.slimePoolSize; i += 1) {
    pool.push({
      active: false,
      x: 0,
      y: 0,
      radius: 2.5,
      angle: 0,
      stretch: 1,
      age: 0,
      maxAge: 1.2,
      side: 'player',
    });
  }
  return pool;
}

function createCortexPrng(seed: number): () => number {
  let x = (seed ^ 0x2c1b3c6d) >>> 0;
  if (x === 0) {
    x = 0x9e3779b9;
  }
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

export function createNeurophageWorld(
  seed = 0x51f29a3b,
  initialStats?: NeurophageStats,
  initialCortex?: CortexV2,
  layout: ArenaLayout = 'labyrinth'
): NeurophageWorld {
  const arenaWidth = NEUROPHAGE_CONFIG.arenaWidth;
  const arenaHeight = NEUROPHAGE_CONFIG.arenaHeight;
  const wallMargin = NEUROPHAGE_CONFIG.wallMargin;
  const walls = getWallsForLayout(layout);
  const nav = buildLabyrinthNavGrid(arenaWidth, arenaHeight, wallMargin, walls);
  const playerX = arenaWidth * 0.5;
  const playerY = layout === 'labyrinth' ? 530 : arenaHeight * 0.76;
  const enemyX = arenaWidth * 0.5;
  const enemyY = layout === 'labyrinth' ? 110 : arenaHeight * 0.24;

  const stats: NeurophageStats = initialStats
    ? { ...initialStats }
    : createDefaultStats();
  const cortex = initialCortex ?? new CortexV2(createCortexPrng(seed));
  const bot = createInitialBotBrain(enemyX, enemyY);
  bot.lastThreatLevel = cortex.isEnabled() ? cortex.getThreatLevel() : 0;
  bot.lastPlannerRuntime = getCortexPlannerRuntime(cortex.isEnabled());

  const player = createOrganism('player', playerX, playerY, -Math.PI * 0.5);
  const enemy = createOrganism('enemy', enemyX, enemyY, Math.PI * 0.5);

  const world: NeurophageWorld = {
    arenaWidth,
    arenaHeight,
    wallMargin,
    layout,
    walls,
    nav,
    time: 0,
    openingTimer: NEUROPHAGE_CONFIG.openingDuration,
    phase: 'opening',
    paused: false,
    hitstopTimer: 0,
    cameraShake: 0,
    restartLockTimer: 0,
    rngState: seed >>> 0,
    nextEventId: 1,
    player,
    enemy,
    bot,
    cortex,
    intentEvents: [],
    ripples: [],
    droplets: createDropletPool(),
    slimeTrail: createSlimePool(),
    slimeCursor: 0,
    soundQueue: [],
    stats,
    outcomeRecorded: false,
    interpolationAlpha: 1,
  };

  if (walls.length > 0) {
    const clampSpawnLimbs = (org: OrganismState): void => {
      for (let i = 0; i < org.limbs.length; i += 1) {
        const limb = org.limbs[i];
        clampPointAlongWallRayInto(world, org.x, org.y, limb.anchorWorld.x, limb.anchorWorld.y, 2.0, limb.anchorWorld);
        limb.targetAnchorWorld.x = limb.anchorWorld.x;
        limb.targetAnchorWorld.y = limb.anchorWorld.y;
        limb.stepStartWorld.x = limb.anchorWorld.x;
        limb.stepStartWorld.y = limb.anchorWorld.y;
        limb.tipWorld.x = limb.anchorWorld.x;
        limb.tipWorld.y = limb.anchorWorld.y;
        clampPointAlongWallRayInto(world, org.x, org.y, limb.midWorld.x, limb.midWorld.y, 1.6, limb.midWorld);
        clampPointAlongWallRayInto(world, org.x, org.y, limb.whipWorld.x, limb.whipWorld.y, 1.6, limb.whipWorld);
      }
    };
    clampSpawnLimbs(player);
    clampSpawnLimbs(enemy);
  }

  return world;
}

export function resetNeurophageDuel(world: NeurophageWorld, nextSeed?: number): void {
  const preservedStats: NeurophageStats = { ...world.stats };
  const preservedCortex = world.cortex;
  const preservedLayout = world.layout;
  const seed = nextSeed !== undefined ? nextSeed : ((world.rngState ^ 0x9e3779b9) + 0x7f4a7c15) >>> 0;
  const fresh = createNeurophageWorld(seed, preservedStats, preservedCortex, preservedLayout);
  Object.assign(world, fresh);
}

function sanitizeOrganismFinite(world: NeurophageWorld, org: OrganismState): void {
  if (!Number.isFinite(org.x)) org.x = world.arenaWidth * 0.5;
  if (!Number.isFinite(org.y)) org.y = world.arenaHeight * 0.5;
  if (!Number.isFinite(org.vx)) org.vx = 0;
  if (!Number.isFinite(org.vy)) org.vy = 0;
  if (!Number.isFinite(org.angle)) org.angle = 0;
  if (!Number.isFinite(org.angularVelocity)) org.angularVelocity = 0;
  if (!Number.isFinite(org.vitality)) org.vitality = 0;
  org.vitality = clamp(org.vitality, 0, org.maxVitality);
}

function stepEffects(world: NeurophageWorld, dt: number): void {
  for (let i = world.ripples.length - 1; i >= 0; i -= 1) {
    world.ripples[i].age += dt;
    if (world.ripples[i].age >= world.ripples[i].maxAge) {
      world.ripples.splice(i, 1);
    }
  }

  for (let i = 0; i < world.droplets.length; i += 1) {
    const d = world.droplets[i];
    if (!d.active) {
      continue;
    }
    d.age += dt;
    if (d.age >= d.maxAge) {
      d.active = false;
      continue;
    }
    const drag = Math.exp(-4.2 * dt);
    d.vx *= drag;
    d.vy *= drag;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
  }

  for (let i = 0; i < world.slimeTrail.length; i += 1) {
    const s = world.slimeTrail[i];
    if (!s.active) {
      continue;
    }
    s.age += dt;
    if (s.age >= s.maxAge) {
      s.active = false;
    }
  }

  world.cameraShake = Math.max(0, world.cameraShake - dt * 18);
}

function checkDuelOutcome(world: NeurophageWorld, dt: number): void {
  if (!world.player.alive) {
    const playerConsumeRate =
      world.enemy.alive && world.enemy.feeding.active && world.enemy.feeding.isLethal ? 0.72 : 1.4;
    world.player.dissolveProgress = clamp(world.player.dissolveProgress + dt * playerConsumeRate, 0, 1);
  }
  if (!world.enemy.alive) {
    const enemyConsumeRate =
      world.player.alive && world.player.feeding.active && world.player.feeding.isLethal ? 0.72 : 1.4;
    world.enemy.dissolveProgress = clamp(world.enemy.dissolveProgress + dt * enemyConsumeRate, 0, 1);
  }

  if (world.phase === 'playing') {
    if (!world.enemy.alive && world.player.alive) {
      world.phase = 'victory';
      world.restartLockTimer = NEUROPHAGE_CONFIG.restartLockDuration;
      if (!world.outcomeRecorded) {
        world.outcomeRecorded = true;
        world.stats.wins += 1;
        world.stats.duelsPlayed += 1;
        world.stats.currentStreak += 1;
        if (world.stats.currentStreak > world.stats.bestStreak) {
          world.stats.bestStreak = world.stats.currentStreak;
        }
        world.cortex.recordMatchOutcome(true);
      }
      world.soundQueue.push('victory');
    } else if (!world.player.alive) {
      world.phase = 'defeat';
      world.restartLockTimer = NEUROPHAGE_CONFIG.restartLockDuration;
      if (!world.outcomeRecorded) {
        world.outcomeRecorded = true;
        world.stats.losses += 1;
        world.stats.duelsPlayed += 1;
        world.stats.currentStreak = 0;
        world.cortex.recordMatchOutcome(false);
      }
      world.soundQueue.push('defeat');
    }
  } else if (world.phase === 'victory' || world.phase === 'defeat') {
    world.restartLockTimer = Math.max(0, world.restartLockTimer - dt);
  }
}

export function stepNeurophageFixed(world: NeurophageWorld, dt: number): void {
  const safeDt = clamp(dt, 0, NEUROPHAGE_CONFIG.maxFrameDt);
  if (safeDt <= 0 || world.paused) {
    return;
  }

  stepEffects(world, safeDt);

  if (world.hitstopTimer > 0) {
    world.hitstopTimer = Math.max(0, world.hitstopTimer - safeDt);
    return;
  }

  world.time += safeDt;

  if (world.phase === 'opening') {
    world.openingTimer = Math.max(0, world.openingTimer - safeDt);
    stepOrganismLocomotion(world, world.player, world.enemy, safeDt);
    stepOrganismLocomotion(world, world.enemy, world.player, safeDt);
    if (world.openingTimer <= 0) {
      world.phase = 'playing';
    }
    return;
  }

  if (world.phase === 'playing') {
    stepBotIntelligence(world, safeDt);
    stepVenom(world.player, safeDt);
    stepVenom(world.enemy, safeDt);

    if (world.player.vitality <= 0 && world.player.alive) {
      world.player.alive = false;
      world.player.intent = { kind: 'idle' };
      world.player.attack.phase = 'idle';
      if (world.enemy.alive) {
        triggerLethalFeeding(world.enemy, world.player);
      }
    }
    if (world.enemy.vitality <= 0 && world.enemy.alive) {
      world.enemy.alive = false;
      world.enemy.intent = { kind: 'idle' };
      world.enemy.attack.phase = 'idle';
      if (world.player.alive) {
        triggerLethalFeeding(world.player, world.enemy);
      }
    }

    stepOrganismLocomotion(world, world.player, world.enemy, safeDt);
    stepOrganismLocomotion(world, world.enemy, world.player, safeDt);
    resolveOrganismBodySeparation(world, world.player, world.enemy);

    stepOrganismCombat(world, world.player, world.enemy, safeDt);
    stepOrganismCombat(world, world.enemy, world.player, safeDt);
  } else {
    stepOrganismLocomotion(world, world.player, world.enemy, safeDt);
    stepOrganismLocomotion(world, world.enemy, world.player, safeDt);
  }

  sanitizeOrganismFinite(world, world.player);
  sanitizeOrganismFinite(world, world.enemy);
  checkDuelOutcome(world, safeDt);
}

export function handleArenaTap(
  world: NeurophageWorld,
  arenaX: number,
  arenaY: number
): { kind: 'move' | 'attack' | 'restart' | 'ignored'; intentEvent?: TargetingIntentEvent } {
  if (world.paused) {
    return { kind: 'ignored' };
  }

  if (world.phase === 'victory' || world.phase === 'defeat') {
    if (world.restartLockTimer <= 0) {
      resetNeurophageDuel(world);
      world.soundQueue.push('tapMove');
      return { kind: 'restart' };
    }
    return { kind: 'ignored' };
  }

  if (world.phase === 'opening') {
    world.openingTimer = 0;
    world.phase = 'playing';
  }

  const classification = classifyTapOnArena(world, arenaX, arenaY);
  if (classification.kind === 'enemy') {
    const accepted = setAttackIntent(world.player, world.enemy);
    const intentEvent = createTargetingIntentEvent(world, world.player, world.enemy);
    notifyBotTargetingIntent(world, intentEvent);
    pushSurfaceRipple(world, world.enemy.x, world.enemy.y, 'target');
    world.soundQueue.push('tapTarget');
    return { kind: accepted ? 'attack' : 'ignored', intentEvent };
  }

  setMoveIntent(world.player, classification.point);
  pushSurfaceRipple(world, classification.point.x, classification.point.y, 'move');
  world.soundQueue.push('tapMove');
  return { kind: 'move' };
}

export function createFixedStepRunner(world: NeurophageWorld): {
  step: (rawDt: number) => number;
  resetAccumulator: () => void;
} {
  let accumulator = 0;
  return {
    step(rawDt: number): number {
      const clampedDt = clamp(rawDt, 0, NEUROPHAGE_CONFIG.maxFrameDt);
      if (world.paused) {
        return 0;
      }
      accumulator = Math.min(accumulator + clampedDt, NEUROPHAGE_CONFIG.maxAccumulator);
      let steps = 0;
      while (accumulator >= NEUROPHAGE_CONFIG.fixedDt) {
        stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
        accumulator -= NEUROPHAGE_CONFIG.fixedDt;
        steps += 1;
      }
      world.interpolationAlpha = clamp(accumulator / NEUROPHAGE_CONFIG.fixedDt, 0, 1);
      return steps;
    },
    resetAccumulator(): void {
      accumulator = 0;
      world.interpolationAlpha = 1;
    },
  };
}
