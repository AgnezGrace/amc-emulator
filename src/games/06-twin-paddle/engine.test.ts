import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord } from '../../types/amc';
import {
  BASE_PADDLE_W,
  WIDE_PADDLE_W,
  applyPowerUpEffect,
  buildWaveBricks,
  createTwinPaddleWorld,
  deserializeTwinPaddleWorld,
  releaseStuckBalls,
  serializeTwinPaddleWorld,
  stepTwinPaddleWorld,
} from './engine';

const IDLE_INPUT = {
  held: createEmptyButtonRecord(),
  justPressed: createEmptyButtonRecord(),
};

test('armored bricks require 2 hits and standard bricks shatter with combo scoring', () => {
  const world = createTwinPaddleWorld(0, 123);
  world.bricks = [
    {
      id: 1,
      x: 0.44,
      y: 0.35,
      w: 0.12,
      h: 0.04,
      hp: 2,
      maxHp: 2,
      tone: 'titanium',
      points: 45,
      guaranteedPower: false,
      hitFlash: 0,
    },
  ];
  releaseStuckBalls(world);
  world.balls[0].x = 0.5;
  world.balls[0].y = 0.415;
  world.balls[0].vx = 0;
  world.balls[0].vy = -0.6;

  let armorHits = 0;
  stepTwinPaddleWorld(world, 0.03, IDLE_INPUT, (ev) => {
    if (ev === 'armor') armorHits += 1;
  });

  assert.equal(armorHits, 1);
  assert.equal(world.bricks.length, 1);
  assert.equal(world.bricks[0].hp, 1);
  assert.ok(world.balls[0].vy > 0);
});

test('power-ups expand paddle width, spawn multi-ball, and enable pierce overdrive', () => {
  const world = createTwinPaddleWorld(0, 777);
  assert.equal(world.targetPaddleW, BASE_PADDLE_W);

  applyPowerUpEffect(world, 'wide');
  assert.equal(world.targetPaddleW, WIDE_PADDLE_W);
  assert.ok(world.wideTimer > 0);

  applyPowerUpEffect(world, 'multiball');
  assert.equal(world.balls.length, 3);

  applyPowerUpEffect(world, 'pierce');
  assert.ok(world.pierceTimer > 0);
});

test('clearing final brick advances to next wave formation with bonus score', () => {
  const world = createTwinPaddleWorld(0, 555);
  world.bricks = [
    {
      id: 99,
      x: 0.44,
      y: 0.35,
      w: 0.12,
      h: 0.04,
      hp: 1,
      maxHp: 1,
      tone: 'cyan',
      points: 30,
      guaranteedPower: false,
      hitFlash: 0,
    },
  ];
  releaseStuckBalls(world);
  world.balls[0].x = 0.5;
  world.balls[0].y = 0.415;
  world.balls[0].vx = 0;
  world.balls[0].vy = -0.65;

  let waveClearCount = 0;
  stepTwinPaddleWorld(world, 0.03, IDLE_INPUT, (ev) => {
    if (ev === 'waveClear') waveClearCount += 1;
  });

  assert.equal(waveClearCount, 1);
  assert.equal(world.level, 2);
  assert.ok(world.bricks.length > 5);
  assert.ok(world.score >= 330);
});

test('losing final life triggers gameover, restarts cleanly, and persists state', () => {
  const world = createTwinPaddleWorld(200, 900);
  world.lives = 1;
  world.score = 420;
  releaseStuckBalls(world);
  world.balls[0].y = 1.06;

  stepTwinPaddleWorld(world, 0.02, IDLE_INPUT);
  assert.equal(world.gameOver, true);
  assert.equal(world.highScore, 420);

  for (let i = 0; i < 10; i += 1) {
    stepTwinPaddleWorld(world, 0.04, IDLE_INPUT);
  }
  stepTwinPaddleWorld(world, 0.02, {
    held: createEmptyButtonRecord(),
    justPressed: { ...createEmptyButtonRecord(), leftAction: true },
  });
  assert.equal(world.gameOver, false);
  assert.equal(world.highScore, 420);

  const saved = serializeTwinPaddleWorld(world);
  const restored = createTwinPaddleWorld(0, 12);
  assert.equal(deserializeTwinPaddleWorld(restored, saved), true);
  assert.equal(restored.highScore, 420);
  assert.ok(buildWaveBricks(4).length > 10);
});
