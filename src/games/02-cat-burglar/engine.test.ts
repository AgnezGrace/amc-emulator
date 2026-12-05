import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord, type AmcButtonId, type AmcInputState } from '../../types/amc';
import {
  BASE_RUN_SPEED,
  createCatBurglarWorld,
  deserializeCatBurglar,
  getEncumbranceStats,
  getFlashlightCone,
  getHaulMultiplier,
  isPointInFlashlight,
  serializeCatBurglar,
  stepCatBurglar,
} from './engine';

function makeInput(
  heldButtons: AmcButtonId[] = [],
  justButtons: AmcButtonId[] = []
): AmcInputState {
  const held = createEmptyButtonRecord();
  const justPressed = createEmptyButtonRecord();
  for (const b of heldButtons) held[b] = true;
  for (const b of justButtons) justPressed[b] = true;
  return { held, justPressed };
}

test('Cat Burglar movement is silky smooth with coyote time and jump buffering', () => {
  const world = createCatBurglarWorld(1);
  const startX = world.cat.x;

  for (let i = 0; i < 20; i += 1) {
    stepCatBurglar(world, 1 / 60, makeInput(['left']));
  }
  assert.ok(world.cat.x < startX - 20);
  assert.equal(world.cat.facing, -1);

  stepCatBurglar(world, 1 / 60, makeInput(['a'], ['a']));
  assert.equal(world.cat.grounded, false);
  assert.ok(world.cat.vy < -350);

  stepCatBurglar(world, 1 / 60, makeInput([]));
  assert.ok(world.cat.vy > -350);
});

test('Carrying more food slows the cat down and banking at hideout restores full speed', () => {
  const light = getEncumbranceStats(0);
  const medium = getEncumbranceStats(2.4);
  const heavy = getEncumbranceStats(4.5);

  assert.equal(light.speedScale, 1);
  assert.ok(medium.speedScale < light.speedScale);
  assert.ok(heavy.speedScale < medium.speedScale);
  assert.ok(heavy.jumpScale >= 0.84);

  const world = createCatBurglarWorld(1);
  const food = world.foods[0];
  world.cat.x = food.x;
  world.cat.y = food.y;
  stepCatBurglar(world, 1 / 60, makeInput([]));

  assert.equal(food.status, 'carried');
  assert.equal(world.carriedIds.length, 1);
  assert.ok(world.carriedWeight > 0);

  for (let i = 0; i < 30; i += 1) {
    stepCatBurglar(world, 1 / 60, makeInput(['left']));
  }
  const encSpeed = Math.abs(world.cat.vx);
  assert.ok(encSpeed <= BASE_RUN_SPEED * getEncumbranceStats(world.carriedWeight).speedScale + 1);

  world.cat.x = world.hideout.x + world.hideout.w * 0.5;
  world.cat.y = world.floorY;
  world.cat.vx = 0;
  world.cat.vy = 0;
  world.cat.grounded = true;
  stepCatBurglar(world, 1 / 60, makeInput([]));

  assert.equal(world.carriedIds.length, 0);
  assert.equal(world.carriedWeight, 0);
  assert.equal(world.bankedCount, 1);
  assert.ok(world.score >= food.points);
});

test('Multi-item haul multiplier rewards risk-taking and clears night when quota banked', () => {
  assert.equal(getHaulMultiplier(1), 1);
  assert.equal(getHaulMultiplier(2), 1.5);
  assert.equal(getHaulMultiplier(3), 2.2);
  assert.equal(getHaulMultiplier(4), 3);

  const world = createCatBurglarWorld(1);
  for (let i = 0; i < world.quota; i += 1) {
    const f = world.foods[i];
    world.cat.x = f.x;
    world.cat.y = f.y;
    stepCatBurglar(world, 1 / 60, makeInput([]));
  }
  assert.equal(world.carriedIds.length, world.quota);

  world.cat.x = world.hideout.x + world.hideout.w * 0.5;
  world.cat.y = world.floorY;
  world.cat.grounded = true;
  stepCatBurglar(world, 1 / 60, makeInput([]));

  assert.ok(world.nightClearTimer > 0);
  for (let i = 0; i < 120; i += 1) {
    stepCatBurglar(world, 1 / 60, makeInput([]));
  }
  assert.equal(world.night, 2);
});

test('Bumping fragile items fast knocks them to shatter and spikes noise while sneaking avoids disturbance', () => {
  const stealthWorld = createCatBurglarWorld(1);
  const vase = stealthWorld.breakables[0];
  stealthWorld.cat.x = vase.x - 10;
  stealthWorld.cat.y = vase.y;
  stealthWorld.cat.grounded = true;

  for (let i = 0; i < 20; i += 1) {
    stepCatBurglar(stealthWorld, 1 / 60, makeInput(['right', 'b']));
  }
  assert.equal(vase.state, 'resting');

  const loudWorld = createCatBurglarWorld(1);
  const target = loudWorld.breakables[0];
  loudWorld.cat.x = target.x - 16;
  loudWorld.cat.y = target.y;
  loudWorld.cat.vx = 180;
  loudWorld.cat.grounded = true;

  for (let i = 0; i < 70; i += 1) {
    stepCatBurglar(loudWorld, 1 / 60, makeInput(['right']));
  }
  assert.equal(target.state, 'shattered');
  assert.ok(loudWorld.noise >= 40);
});

test('Homeowner wakes at max noise, spares hidden cat in cushion, and catches exposed cat', () => {
  const safeWorld = createCatBurglarWorld(1);
  safeWorld.cat.x = safeWorld.hideout.x + safeWorld.hideout.w * 0.5;
  safeWorld.cat.y = safeWorld.floorY;
  safeWorld.cat.vx = 0;
  safeWorld.noise = 100;

  for (let i = 0; i < 380; i += 1) {
    stepCatBurglar(safeWorld, 1 / 60, makeInput(['down']));
  }
  assert.equal(safeWorld.homeowner.alertCount, 1);
  assert.equal(safeWorld.lives, safeWorld.maxLives);
  assert.equal(safeWorld.homeowner.phase, 'sleeping');
  assert.ok(safeWorld.score >= 100);

  const caughtWorld = createCatBurglarWorld(1);
  caughtWorld.cat.x = 260;
  caughtWorld.cat.y = caughtWorld.floorY;
  caughtWorld.homeowner.phase = 'searching';
  caughtWorld.homeowner.timer = 3;
  caughtWorld.homeowner.beamX = 260;
  stepCatBurglar(caughtWorld, 1 / 60, makeInput([]));

  assert.equal(caughtWorld.lives, caughtWorld.maxLives - 1);
  assert.equal(caughtWorld.status, 'playing');
});

test('Cat Burglar serialize and deserialize preserves night, score, and banked foods', () => {
  const world = createCatBurglarWorld(2, 900);
  world.score = 1240;
  world.foods[0].status = 'banked';
  world.bankedCount = 1;
  world.breakables[0].state = 'shattered';

  const saved = serializeCatBurglar(world);
  const restored = createCatBurglarWorld(1);
  const ok = deserializeCatBurglar(restored, saved);

  assert.equal(ok, true);
  assert.equal(restored.night, 2);
  assert.equal(restored.score, 1240);
  assert.equal(restored.bankedCount, 1);
  assert.equal(restored.breakables[0].state, 'shattered');
});

test('Optical flashlight cone aligns detection with diagonal ray and SELECT toggles skeleton debug', () => {
  const world = createCatBurglarWorld(1);
  assert.equal(world.skeletonDebug, false);
  stepCatBurglar(world, 1 / 60, makeInput([], ['select']));
  assert.equal(world.skeletonDebug, true);

  world.homeowner.phase = 'searching';
  world.homeowner.timer = 3;
  world.homeowner.beamX = 460;
  const cone = getFlashlightCone(world);

  const midX = (cone.originX + cone.aimX) * 0.5;
  const midY = (cone.originY + cone.aimY) * 0.5;
  assert.equal(isPointInFlashlight(world, midX, midY), true);
  assert.equal(isPointInFlashlight(world, cone.aimX, 95), false);
});
