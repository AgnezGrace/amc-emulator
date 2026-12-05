import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord, type AmcInputState } from '../../types/amc';
import superJumpGame from './index';
import { createMarioWorld, MARIO_PHYSICS, stepMarioWorld } from './physics';
import { TILE_SIZE, TileType } from './types';

const noopSound = (): void => {};

function makeInput(
  held: Partial<Record<keyof ReturnType<typeof createEmptyButtonRecord>, boolean>> = {},
  justPressed: Partial<Record<keyof ReturnType<typeof createEmptyButtonRecord>, boolean>> = {}
): AmcInputState {
  return {
    held: { ...createEmptyButtonRecord(), ...held },
    justPressed: { ...createEmptyButtonRecord(), ...justPressed },
  };
}

test('A quick tap between physics steps is delivered once at 120 Hz', () => {
  const engine = superJumpGame.createEngine({ playerCount: 1 });
  engine.update(1 / 120, makeInput({}, { start: true }));
  assert.equal(engine.getStatus().state, 'playing');
  engine.update(1 / 120, makeInput());
  assert.equal(engine.getStatus().state, 'paused');
  engine.update(1 / 30, makeInput());
  assert.equal(engine.getStatus().state, 'paused');
});

test('Hero accelerates faster when sprinting with B and supports variable jump height', () => {
  const walkWorld = createMarioWorld(0);
  const runWorld = createMarioWorld(0);

  for (let i = 0; i < 45; i += 1) {
    stepMarioWorld(walkWorld, 1 / 60, makeInput({ right: true }), noopSound);
    stepMarioWorld(runWorld, 1 / 60, makeInput({ right: true, b: true }), noopSound);
  }
  assert.ok(runWorld.hero.vx > walkWorld.hero.vx);
  assert.ok(runWorld.hero.vx <= MARIO_PHYSICS.MAX_RUN_SPEED);

  const shortJump = createMarioWorld(0);
  const fullJump = createMarioWorld(0);
  stepMarioWorld(shortJump, 1 / 60, makeInput({ a: true }, { a: true }), noopSound);
  stepMarioWorld(fullJump, 1 / 60, makeInput({ a: true }, { a: true }), noopSound);

  let shortMinY = shortJump.hero.y;
  let fullMinY = fullJump.hero.y;
  for (let i = 0; i < 30; i += 1) {
    stepMarioWorld(shortJump, 1 / 60, makeInput({ a: false }), noopSound);
    stepMarioWorld(fullJump, 1 / 60, makeInput({ a: true }), noopSound);
    shortMinY = Math.min(shortMinY, shortJump.hero.y);
    fullMinY = Math.min(fullMinY, fullJump.hero.y);
  }
  assert.ok(fullMinY < shortMinY - 12);
});

test('Bumping question blocks awards crystals and keeps hero small without growth transformation', () => {
  const world = createMarioWorld(0);
  world.hero.x = 10 * TILE_SIZE + 2;
  world.hero.y = 10 * TILE_SIZE + 2;
  world.hero.vy = -180;
  world.hero.grounded = false;

  for (let i = 0; i < 6; i += 1) {
    stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  }
  assert.equal(world.tiles[9][10], TileType.UsedBlock);
  assert.equal(world.coins, 1);
  assert.ok(world.score >= 200);

  world.hero.x = 15 * TILE_SIZE + 2;
  world.hero.y = 10 * TILE_SIZE + 2;
  world.hero.vy = -180;
  world.hero.grounded = false;

  for (let i = 0; i < 6; i += 1) {
    stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  }
  assert.equal(world.tiles[9][15], TileType.UsedBlock);
  assert.equal(world.powerUps.length, 0);
  assert.equal(world.hero.power, 'small');
  assert.equal(world.hero.h, 14);
  assert.equal(world.coins, 2);
});

test('Stomping enemy defeats it and hero stays permanently small on respawn and hazard hit', () => {
  const world = createMarioWorld(0);
  const goomba = world.enemies.find((e) => e.kind === 'goomba');
  assert.ok(goomba);

  world.hero.x = goomba.x;
  world.hero.y = goomba.y - world.hero.h - 2;
  world.hero.vy = 140;
  world.hero.grounded = false;

  stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  assert.equal(goomba.alive, false);
  assert.ok(world.hero.vy < 0);

  const smallWorld = createMarioWorld(0, {
    score: 0,
    highScore: 0,
    coins: 0,
    lives: 3,
    power: 'big',
  });
  assert.equal(smallWorld.hero.power, 'small');
  assert.equal(smallWorld.hero.h, 14);
  const enemy = smallWorld.enemies.find((e) => e.kind === 'goomba');
  assert.ok(enemy);
  smallWorld.hero.x = enemy.x - 4;
  smallWorld.hero.y = enemy.y + enemy.h - smallWorld.hero.h;
  smallWorld.hero.vy = 0;
  smallWorld.hero.grounded = true;

  stepMarioWorld(smallWorld, 1 / 60, makeInput(), noopSound);
  assert.equal(smallWorld.phase, 'dying');
});

test('Reaching flagpole clears stage 1-1 and advances to stage 1-2', () => {
  const world = createMarioWorld(0);
  world.hero.x = world.flagCol * TILE_SIZE - 4;
  world.hero.y = 8 * TILE_SIZE;
  stepMarioWorld(world, 1 / 60, makeInput({ right: true }), noopSound);
  assert.equal(world.phase, 'flagpole');

  for (let i = 0; i < 180; i += 1) {
    stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  }
  assert.equal(world.stageIndex, 1);
  assert.equal(world.stageLabel, '1-2');
  assert.equal(world.phase, 'playing');
});

test('Game Over state restarts cleanly when any button is pressed after cooldown', () => {
  const world = createMarioWorld(0, {
    score: 500,
    highScore: 500,
    coins: 2,
    lives: 1,
    power: 'small',
  });
  world.hero.y = world.rows * TILE_SIZE + 20;
  stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  assert.equal(world.phase, 'dying');

  for (let i = 0; i < 80; i += 1) {
    stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  }
  assert.equal(world.phase, 'gameover');

  for (let i = 0; i < 30; i += 1) {
    stepMarioWorld(world, 1 / 60, makeInput(), noopSound);
  }
  stepMarioWorld(world, 1 / 60, makeInput({ a: true }, { a: true }), noopSound);
  assert.equal(world.phase, 'playing');
  assert.equal(world.lives, 3);
  assert.equal(world.score, 0);
  assert.equal(world.highScore, 500);
});

test('Aero Dash engine serializes progress and rejects non-finite save payloads', () => {
  const engine = superJumpGame.createEngine({
    playerCount: 1,
    savedState: { stageIndex: 1, score: 1200, highScore: 2400, coins: 12, lives: 4, power: 'big' },
  });
  const snap = engine.serialize();
  assert.equal(snap.stageIndex, 1);
  assert.equal(snap.score, 1200);
  assert.equal(snap.highScore, 2400);
  assert.equal(snap.coins, 12);
  assert.equal(snap.lives, 4);
  assert.equal(snap.power, 'small');

  assert.equal(engine.deserialize({ stageIndex: NaN, score: 100 }), false);
  assert.equal(engine.deserialize({ stageIndex: 0, score: Infinity }), false);
  assert.equal(engine.serialize().score, 1200);
});
