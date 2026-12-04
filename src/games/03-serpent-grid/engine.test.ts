import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord } from '../../types/amc';
import {
  GRID_COLS,
  GRID_ROWS,
  GRID_SIZE,
  LUNGE_DISTANCE,
  MIN_SERPENT_LENGTH,
  activateLightningBoost,
  computeDifficultyProfile,
  createSerpentWorld,
  decidePreyMove,
  deserializeSerpentWorld,
  serializeSerpentWorld,
  stepSerpentWorld,
} from './engine';

const IDLE_INPUT = {
  held: createEmptyButtonRecord(),
  justPressed: createEmptyButtonRecord(),
};

test('stealth difficulty curve ramps smoothly across evolving AI tiers without abrupt jumps', () => {
  const start = computeDifficultyProfile(0, 0);
  const early = computeDifficultyProfile(20, 4);
  const mid = computeDifficultyProfile(65, 12);
  const late = computeDifficultyProfile(180, 24);

  assert.equal(start.aiTier, 0);
  assert.equal(early.aiTier, 1);
  assert.equal(mid.aiTier, 3);
  assert.equal(late.aiTier, 4);

  assert.ok(start.stepInterval > early.stepInterval);
  assert.ok(early.stepInterval > mid.stepInterval);
  assert.ok(mid.stepInterval > late.stepInterval);
  assert.ok(late.stepInterval >= 0.09);

  assert.ok(start.senseRadius < early.senseRadius);
  assert.ok(early.senseRadius < mid.senseRadius);
  assert.ok(mid.senseRadius < late.senseRadius);

  assert.ok(start.smartness < mid.smartness);
  assert.ok(mid.smartness < late.smartness);
  assert.ok(start.fleeIntervalSteps > late.fleeIntervalSteps);

  assert.equal(start.maxRocks, 0);
  assert.ok(mid.maxRocks >= 2);
  assert.ok(late.maxRocks <= 6);
});

test('smart tactical prey AI escapes approaching serpent and sidesteps lunge corridor at high tiers', () => {
  const profile = computeDifficultyProfile(110, 16);
  const segments = [
    { x: 6, y: 8 },
    { x: 5, y: 8 },
    { x: 4, y: 8 },
    { x: 3, y: 8 },
  ];
  const prey = {
    x: 8,
    y: 8,
    prevX: 8,
    prevY: 8,
    moveProgress: 1,
    species: 'frog' as const,
    facingX: -1,
    facingY: 0,
    fleeCooldown: 0,
    alerted: false,
    hopPhase: 0,
    points: 20,
  };

  const decision = decidePreyMove(
    prey,
    segments,
    { x: 1, y: 0 },
    [],
    GRID_SIZE,
    profile,
    () => 0.5,
    GRID_SIZE,
    true
  );

  assert.equal(decision.alerted, true);
  assert.equal(decision.moved, true);
  assert.notEqual(decision.nextX, 7);
  assert.notEqual(decision.nextY, 8);
});

test('smart prey AI uses BFS territory analysis to avoid dead-end pocket traps', () => {
  const profile = computeDifficultyProfile(140, 24);
  const segments = [
    { x: 4, y: 6 },
    { x: 3, y: 6 },
    { x: 2, y: 6 },
  ];
  const rocks = [
    { x: 6, y: 5, telegraphTimer: 0, solid: true, seed: 0.1 },
    { x: 7, y: 5, telegraphTimer: 0, solid: true, seed: 0.2 },
    { x: 8, y: 5, telegraphTimer: 0, solid: true, seed: 0.3 },
    { x: 8, y: 6, telegraphTimer: 0, solid: true, seed: 0.4 },
    { x: 7, y: 7, telegraphTimer: 0, solid: true, seed: 0.5 },
    { x: 8, y: 7, telegraphTimer: 0, solid: true, seed: 0.6 },
  ];
  const prey = {
    x: 6,
    y: 6,
    prevX: 6,
    prevY: 6,
    moveProgress: 1,
    species: 'firefly' as const,
    facingX: -1,
    facingY: 0,
    fleeCooldown: 0,
    alerted: true,
    hopPhase: 0,
    points: 35,
  };

  const decision = decidePreyMove(
    prey,
    segments,
    { x: 1, y: 0 },
    rocks,
    GRID_COLS,
    profile,
    () => 0.5,
    GRID_ROWS,
    false
  );

  assert.equal(decision.moved, true);
  assert.equal(decision.nextX, 6);
  assert.equal(decision.nextY, 7);
});

test('lightning lunge instantly dashes forward up to 3 tiles, sacrifices one tail segment, and guards minimum length', () => {
  const world = createSerpentWorld(0, 2026);
  assert.equal(world.segments.length, MIN_SERPENT_LENGTH);

  let deniedCount = 0;
  let boostCount = 0;
  const okAtMin = activateLightningBoost(world, (ev) => {
    if (ev === 'boostDenied') deniedCount += 1;
    if (ev === 'boost') boostCount += 1;
  });
  assert.equal(okAtMin, false);
  assert.equal(deniedCount, 1);
  assert.equal(world.segments.length, MIN_SERPENT_LENGTH);
  assert.equal(world.lungeFlashTimer, 0);

  world.segments.push({ x: 4, y: 13 }, { x: 3, y: 13 });
  world.prevSegments.push({ x: 4, y: 13 }, { x: 3, y: 13 });
  world.prey.x = 17;
  world.prey.y = 2;
  world.prey.prevX = 17;
  world.prey.prevY = 2;
  const startHeadX = world.segments[0].x;

  const actionInput = {
    held: { ...createEmptyButtonRecord(), action: true },
    justPressed: { ...createEmptyButtonRecord(), action: true },
  };
  stepSerpentWorld(world, 0.016, actionInput, (ev) => {
    if (ev === 'boost') boostCount += 1;
  });

  assert.equal(boostCount, 1);
  assert.equal(world.segments.length, 4);
  assert.equal(world.segments[0].x, startHeadX + LUNGE_DISTANCE);
  assert.equal(world.lungeSteps, LUNGE_DISTANCE);
  assert.ok(world.lungeFlashTimer > 0.15);

  const doubleTapBlocked = activateLightningBoost(world);
  assert.equal(doubleTapBlocked, false);
  assert.equal(world.segments.length, 4);
});

test('lightning lunge captures prey instantaneously along strike line and stops safely before walls', () => {
  const strikeWorld = createSerpentWorld(0, 501);
  strikeWorld.segments.push({ x: 4, y: 13 });
  strikeWorld.prevSegments.push({ x: 4, y: 13 });
  strikeWorld.prey.x = 9;
  strikeWorld.prey.y = 13;
  strikeWorld.prey.prevX = 9;
  strikeWorld.prey.prevY = 13;

  let rareEvents = 0;
  const ok = activateLightningBoost(strikeWorld, (ev) => {
    if (ev === 'eatRare') rareEvents += 1;
  });

  assert.equal(ok, true);
  assert.equal(rareEvents, 1);
  assert.equal(strikeWorld.eatenCount, 1);
  assert.equal(strikeWorld.segments[0].x, 9);
  assert.equal(strikeWorld.segments.length, 4);
  assert.ok(strikeWorld.score >= 15);

  const wallWorld = createSerpentWorld(0, 502);
  wallWorld.segments = [
    { x: GRID_COLS - 2, y: 13 },
    { x: GRID_COLS - 3, y: 13 },
    { x: GRID_COLS - 4, y: 13 },
    { x: GRID_COLS - 5, y: 13 },
  ];
  wallWorld.prevSegments = wallWorld.segments.map((s) => ({ ...s }));
  wallWorld.dir = { x: 1, y: 0 };
  wallWorld.prey.x = 2;
  wallWorld.prey.y = 2;

  const clampedOk = activateLightningBoost(wallWorld);
  assert.equal(clampedOk, true);
  assert.equal(wallWorld.gameOver, false);
  assert.equal(wallWorld.segments[0].x, GRID_COLS - 1);
  assert.equal(wallWorld.lungeSteps, 1);
});

test('catching prey grows serpent, increments streak score, and triggers rare/rock progression', () => {
  const world = createSerpentWorld(0, 1337);
  world.prey.x = 8;
  world.prey.y = 13;
  world.prey.prevX = 8;
  world.prey.prevY = 13;
  world.prey.fleeCooldown = 5;

  let eatEvents = 0;
  for (let i = 0; i < 6; i += 1) {
    stepSerpentWorld(world, 0.04, IDLE_INPUT, (ev) => {
      if (ev === 'eat' || ev === 'eatRare') eatEvents += 1;
    });
  }

  assert.equal(eatEvents, 1);
  assert.equal(world.segments.length, 4);
  assert.equal(world.eatenCount, 1);
  assert.ok(world.score >= 10);
  assert.equal(world.highScore, world.score);
  assert.equal(world.streak, 1);
});

test('telegraphed mossy rocks solidify only after telegraph expires and serialize cleanly', () => {
  const world = createSerpentWorld(50, 999);
  assert.equal(world.gridCols, 20);
  assert.equal(world.gridRows, 26);
  world.eatenCount = 8;
  world.rocks.push({
    x: 15,
    y: 2,
    telegraphTimer: 0.2,
    solid: false,
    seed: 0.4,
  });

  for (let i = 0; i < 8; i += 1) {
    stepSerpentWorld(world, 0.04, IDLE_INPUT);
  }
  assert.equal(world.rocks[0].solid, true);

  const saved = serializeSerpentWorld(world);
  const restored = createSerpentWorld(0, 777);
  assert.equal(deserializeSerpentWorld(restored, saved), true);
  assert.equal(restored.highScore, 50);
  assert.equal(restored.rocks.length, 1);
  assert.equal(restored.rocks[0].x, 15);
  assert.equal(restored.rocks[0].y, 2);

  const migrated = createSerpentWorld(0, 888);
  assert.equal(
    deserializeSerpentWorld(migrated, {
      gridCols: 16,
      gridRows: 21,
      highScore: 320,
      segments: [
        { x: 6, y: 10 },
        { x: 5, y: 10 },
      ],
    }),
    true
  );
  assert.equal(migrated.gridCols, 20);
  assert.equal(migrated.gridRows, 26);
  assert.equal(migrated.highScore, 320);
});
