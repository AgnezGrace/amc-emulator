import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord } from '../types/amc';
import {
  createCatBurglarWorld,
  getEncumbranceStats,
  getHaulMultiplier,
} from './02-cat-burglar/index';
import serpentGridGame, { stepSerpent } from './03-serpent-grid/index';
import pulseHopGame from './05-pulse-hop/index';

test('Cat Burglar slows movement with carried food weight and awards multi-haul combos', () => {
  const light = getEncumbranceStats(0);
  const heavy = getEncumbranceStats(3.5);
  assert.ok(heavy.speedScale < light.speedScale);
  assert.ok(getHaulMultiplier(3) > getHaulMultiplier(1));
  const world = createCatBurglarWorld(1);
  assert.equal(world.status, 'playing');
  assert.ok(world.foods.length >= world.quota);
});

test('Serpent Grid grows on food, collides with wall, and restarts after gameover', () => {
  const start = [
    { x: 5, y: 5 },
    { x: 4, y: 5 },
  ];
  const ate = stepSerpent(start, { x: 1, y: 0 }, { x: 6, y: 5 }, 16);
  assert.equal(ate.ate, true);
  assert.equal(ate.collided, false);
  assert.equal(ate.segments.length, 3);

  const hitWall = stepSerpent([{ x: 15, y: 5 }], { x: 1, y: 0 }, { x: 2, y: 2 }, 16);
  assert.equal(hitWall.collided, true);

  const engine = serpentGridGame.createEngine({ playerCount: 1 });
  const idle = { held: createEmptyButtonRecord(), justPressed: createEmptyButtonRecord() };
  for (let i = 0; i < 60; i += 1) {
    engine.update(0.05, idle);
  }
  assert.equal(engine.getStatus().state, 'gameover');

  for (let i = 0; i < 8; i += 1) {
    engine.update(0.05, idle);
  }
  const restartPress = {
    held: createEmptyButtonRecord(),
    justPressed: { ...createEmptyButtonRecord(), up: true },
  };
  engine.update(0.05, restartPress);
  assert.equal(engine.getStatus().state, 'playing');
});

test('Pulse Hop restarts cleanly after crashing into boundary', () => {
  const engine = pulseHopGame.createEngine({ playerCount: 1 });
  const jump = {
    held: createEmptyButtonRecord(),
    justPressed: { ...createEmptyButtonRecord(), action: true },
  };
  const idle = { held: createEmptyButtonRecord(), justPressed: createEmptyButtonRecord() };
  engine.update(0.05, jump);
  for (let i = 0; i < 60; i += 1) {
    engine.update(0.05, idle);
  }
  assert.equal(engine.getStatus().state, 'gameover');

  for (let i = 0; i < 8; i += 1) {
    engine.update(0.05, idle);
  }
  engine.update(0.05, jump);
  assert.equal(engine.getStatus().state, 'playing');
});
