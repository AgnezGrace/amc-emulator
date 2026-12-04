import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOOR_Y,
  SUB_X,
  checkGateCollision,
  createInitialState,
  deserializePulseState,
  getZoneForScore,
  serializePulseState,
  spawnReefGate,
  stepPulseHop,
} from './engine';

test('Pulse Hop thrusts upward and emits bubbles and sonar ring on action press', () => {
  const state = createInitialState();
  const initialY = state.y;
  const events = stepPulseHop(state, 0.02, true, true, () => 0.5);

  assert.equal(events.pulsed, true);
  assert.equal(state.started, true);
  assert.ok(state.vy < 0);
  assert.ok(state.y < initialY);
  assert.ok(state.bubbles.length >= 5);
  assert.equal(state.rings.length, 1);
});

test('Pulse Hop scores when passing safely through a reef gate gap and shifts depth zones', () => {
  const state = createInitialState();
  state.started = true;
  state.y = 0.5;
  state.vy = 0;

  const gate = spawnReefGate(state, () => 0.5);
  gate.x = SUB_X + 0.005;
  gate.gapY = 0.5;
  gate.gapH = 0.34;

  assert.equal(checkGateCollision(state.y, gate), false);

  const events = stepPulseHop(state, 0.04, false, false, () => 0.5);
  assert.equal(events.scored, true);
  assert.equal(events.crashed, false);
  assert.equal(state.score, 1);
  assert.equal(state.best, 1);
  assert.equal(getZoneForScore(0), 'lagoon');
  assert.equal(getZoneForScore(8), 'twilight');
  assert.equal(getZoneForScore(18), 'abyss');
});

test('Pulse Hop detects reef pillar collision, locks briefly, and restarts preserving best score', () => {
  const state = createInitialState(12);
  state.started = true;
  state.y = 0.14;

  const gate = spawnReefGate(state, () => 0.5);
  gate.x = SUB_X;
  gate.gapY = 0.65;
  gate.gapH = 0.28;

  assert.equal(checkGateCollision(state.y, gate), true);

  const crashEvents = stepPulseHop(state, 0.02, false, false, () => 0.5);
  assert.equal(crashEvents.crashed, true);
  assert.equal(state.gameOver, true);
  assert.ok(state.sparks.length > 0);

  for (let i = 0; i < 10; i += 1) {
    stepPulseHop(state, 0.05, false, false, () => 0.5);
  }
  assert.ok(state.y <= FLOOR_Y);

  const restartEvents = stepPulseHop(state, 0.02, true, true, () => 0.5);
  assert.equal(restartEvents.restarted, true);
  assert.equal(state.gameOver, false);
  assert.equal(state.best, 12);
});

test('Pulse Hop serializes and deserializes progress safely', () => {
  const state = createInitialState(0);
  state.score = 9;
  state.best = 14;
  const saved = serializePulseState(state);

  const fresh = createInitialState(0);
  assert.equal(deserializePulseState(fresh, saved), true);
  assert.equal(fresh.score, 9);
  assert.equal(fresh.best, 14);
  assert.equal(deserializePulseState(fresh, { invalid: true }), false);
});
