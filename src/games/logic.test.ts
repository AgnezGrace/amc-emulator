import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord } from '../types/amc';
import {
  BLOCK_COLS,
  clearCompletedRows,
  rotateShapeMatrix,
} from './02-block-stack/index';
import serpentGridGame, { stepSerpent } from './03-serpent-grid/index';
import pulseHopGame from './05-pulse-hop/index';

test('Block Stack rotates tetromino matrices clockwise and counter-clockwise', () => {
  const line = [[1, 1, 1, 1]];
  const cw = rotateShapeMatrix(line, true);
  assert.deepEqual(cw, [[1], [1], [1], [1]]);
  const ccwBack = rotateShapeMatrix(cw, false);
  assert.deepEqual(ccwBack, [[1, 1, 1, 1]]);
});

test('Block Stack clears full rows and shifts board downward', () => {
  const fullRow = Array<number>(BLOCK_COLS).fill(1);
  const partialRow = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const emptyRow = Array<number>(BLOCK_COLS).fill(0);
  const res = clearCompletedRows([emptyRow, partialRow, fullRow]);
  assert.equal(res.cleared, 1);
  assert.deepEqual(res.board[2], partialRow);
  assert.deepEqual(res.board[0], emptyRow);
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
