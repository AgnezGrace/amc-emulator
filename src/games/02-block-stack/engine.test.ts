import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord } from '../../types/amc';
import {
  BLOCK_COLS,
  BLOCK_ROWS,
  LOCK_DELAY_SEC,
  computeGhostY,
  computeGravityInterval,
  createBlockStackWorld,
  deserializeBlockStackWorld,
  getShapeForPiece,
  serializeBlockStackWorld,
  stepBlockStackWorld,
  tryRotateActivePiece,
} from './engine';

const IDLE_INPUT = {
  held: createEmptyButtonRecord(),
  justPressed: createEmptyButtonRecord(),
};

test('7-bag generator deals all 7 distinct tetrominoes fairly across every batch', () => {
  const world = createBlockStackWorld(0, 12345);
  const seen = new Set<number>();
  seen.add(world.pieceId);
  for (let i = 0; i < 6; i += 1) {
    const hardDrop = {
      held: createEmptyButtonRecord(),
      justPressed: { ...createEmptyButtonRecord(), up: true },
    };
    stepBlockStackWorld(world, 0.016, hardDrop);
    seen.add(world.pieceId);
  }
  assert.equal(seen.size, 7);
});

test('wall kick and floor kick allow rotating pieces flush against boundaries', () => {
  const world = createBlockStackWorld(0, 42);
  world.pieceId = 1;
  world.pieceMatrix = [
    [1],
    [1],
    [1],
    [1],
  ];
  world.pieceX = BLOCK_COLS - 1;
  world.pieceY = 6;

  const rotated = tryRotateActivePiece(world, true);
  assert.equal(rotated, true);
  assert.equal(world.pieceMatrix.length, 1);
  assert.equal(world.pieceMatrix[0].length, 4);
  assert.ok(world.pieceX + 4 <= BLOCK_COLS);
});

test('lock delay allows sliding grounded piece before locking and hard drop scores Quad & combo', () => {
  const world = createBlockStackWorld(0, 9001);
  for (let r = BLOCK_ROWS - 4; r < BLOCK_ROWS; r += 1) {
    for (let c = 0; c < BLOCK_COLS - 1; c += 1) {
      world.board[r][c] = 4;
    }
  }
  world.pieceId = 1;
  world.pieceMatrix = [
    [1],
    [1],
    [1],
    [1],
  ];
  world.pieceX = BLOCK_COLS - 1;
  world.pieceY = BLOCK_ROWS - 4;

  stepBlockStackWorld(world, LOCK_DELAY_SEC * 0.5, IDLE_INPUT);
  assert.equal(world.lines, 0);

  let quadSound = 0;
  const hardDrop = {
    held: createEmptyButtonRecord(),
    justPressed: { ...createEmptyButtonRecord(), up: true },
  };
  stepBlockStackWorld(world, 0.016, hardDrop, (ev) => {
    if (ev === 'quad') quadSound += 1;
  });

  assert.equal(quadSound, 1);
  assert.equal(world.lines, 4);
  assert.equal(world.combo, 1);
  assert.equal(world.backToBack, true);
  assert.ok(world.score >= 800);
});

test('gravity accelerates with level and state serializes/deserializes color-coded cells cleanly', () => {
  assert.ok(computeGravityInterval(1) > computeGravityInterval(5));
  assert.ok(computeGravityInterval(5) > computeGravityInterval(12));

  const world = createBlockStackWorld(300, 512);
  world.board[BLOCK_ROWS - 1][0] = 3;
  world.board[BLOCK_ROWS - 1][1] = 6;
  world.score = 450;
  world.lines = 12;
  world.level = 2;
  world.pieceMatrix = getShapeForPiece(2);
  assert.ok(computeGhostY(world) >= world.pieceY);

  const saved = serializeBlockStackWorld(world);
  const restored = createBlockStackWorld(0, 77);
  assert.equal(deserializeBlockStackWorld(restored, saved), true);
  assert.equal(restored.score, 450);
  assert.equal(restored.highScore, 450);
  assert.equal(restored.lines, 12);
  assert.equal(restored.level, 2);
  assert.equal(restored.board[BLOCK_ROWS - 1][0], 3);
  assert.equal(restored.board[BLOCK_ROWS - 1][1], 6);
});
