import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTokenMove,
  createInitialLudoState,
  deserializeLudoState,
  FINISH_PROGRESS,
  getActiveColor,
  getLegalTokenMoves,
  getTokenTrackIndex,
  getUniqueMoveOptions,
  HOME_COLUMN_COORDS,
  MAIN_TRACK_COORDS,
  PLAYER_ORDER,
  resolveDiceRoll,
  SAFE_TRACK_INDICES,
  serializeLudoState,
  START_TRACK_INDEX,
  TRACK_LENGTH,
} from './ludoLogic';
import { chooseSmartLudoMove, computeSquareDangerProbability } from './ludoAi';

test('Ludo 15x15 track has 52 unique connected clockwise tiles and clean home columns', () => {
  assert.equal(MAIN_TRACK_COORDS.length, TRACK_LENGTH);
  const seen = new Set<string>();
  for (const coord of MAIN_TRACK_COORDS) {
    assert.ok(coord.row >= 0 && coord.row < 15);
    assert.ok(coord.col >= 0 && coord.col < 15);
    const key = `${coord.row}-${coord.col}`;
    assert.equal(seen.has(key), false);
    seen.add(key);
  }

  for (let i = 0; i < TRACK_LENGTH; i += 1) {
    const curr = MAIN_TRACK_COORDS[i];
    const next = MAIN_TRACK_COORDS[(i + 1) % TRACK_LENGTH];
    const manhattan = Math.abs(curr.row - next.row) + Math.abs(curr.col - next.col);
    assert.ok(manhattan === 1 || manhattan === 2);
  }

  for (const color of PLAYER_ORDER) {
    assert.equal(HOME_COLUMN_COORDS[color].length, 5);
    for (const c of HOME_COLUMN_COORDS[color]) {
      assert.equal(seen.has(`${c.row}-${c.col}`), false);
    }
  }
});

test('Exiting yard requires a 6, grants bonus turn, and three consecutive 6s forfeit turn', () => {
  const initial = createInitialLudoState('cobalt', 3, false);
  const roll3 = resolveDiceRoll(initial, 3);
  assert.equal(roll3.noLegalMoves, true);
  assert.equal(getActiveColor(roll3.nextState), 'crimson');

  const roll6 = resolveDiceRoll(initial, 6);
  assert.equal(roll6.legalMoves.length, 4);
  assert.equal(roll6.legalMoves[0].exitsYard, true);
  assert.equal(roll6.nextState.consecutiveSixes, 1);

  const moved1 = applyTokenMove(roll6.nextState, 0);
  assert.ok(moved1);
  assert.equal(moved1.grantedExtraTurn, true);
  assert.equal(getActiveColor(moved1.nextState), 'cobalt');
  assert.equal(moved1.nextState.tokens.cobalt[0].progress, 0);

  const roll6Again = resolveDiceRoll(moved1.nextState, 6);
  assert.equal(roll6Again.nextState.consecutiveSixes, 2);
  const moved2 = applyTokenMove(roll6Again.nextState, 0);
  assert.ok(moved2);

  const thirdSix = resolveDiceRoll(moved2.nextState, 6);
  assert.equal(thirdSix.forfeitedTripleSix, true);
  assert.equal(getActiveColor(thirdSix.nextState), 'crimson');
  assert.equal(thirdSix.nextState.consecutiveSixes, 0);
});

test('Capturing unprotected opponent sends token to yard and grants bonus turn while safe stars protect', () => {
  const state = createInitialLudoState('cobalt', 3, false);
  state.tokens.cobalt[0].progress = 2;
  state.tokens.crimson[0].progress = 44;
  assert.equal(getTokenTrackIndex('cobalt', 5), getTokenTrackIndex('crimson', 44));
  assert.equal(SAFE_TRACK_INDICES.has(5), false);

  const rolled = resolveDiceRoll(state, 3);
  const move = rolled.legalMoves.find((m) => m.tokenId === 0);
  assert.ok(move);
  assert.equal(move.captures.length, 1);
  assert.equal(move.captures[0].color, 'crimson');

  const applied = applyTokenMove(rolled.nextState, 0);
  assert.ok(applied);
  assert.equal(applied.nextState.tokens.crimson[0].progress, -1);
  assert.equal(applied.grantedExtraTurn, true);
  assert.equal(getActiveColor(applied.nextState), 'cobalt');

  const safeState = createInitialLudoState('cobalt', 3, false);
  safeState.tokens.cobalt[0].progress = 5;
  safeState.tokens.crimson[0].progress = 47;
  assert.equal(getTokenTrackIndex('cobalt', 8), 8);
  assert.equal(getTokenTrackIndex('crimson', 47), 8);
  assert.equal(SAFE_TRACK_INDICES.has(8), true);

  const safeRoll = resolveDiceRoll(safeState, 3);
  const safeMove = safeRoll.legalMoves.find((m) => m.tokenId === 0);
  assert.ok(safeMove);
  assert.equal(safeMove.captures.length, 0);
  assert.equal(safeMove.landsOnSafe, true);
});

test('Exact roll is required to finish home and finishing all 4 tokens crowns winner', () => {
  const state = createInitialLudoState('cobalt', 3, false);
  state.tokens.cobalt[0].progress = FINISH_PROGRESS;
  state.tokens.cobalt[1].progress = FINISH_PROGRESS;
  state.tokens.cobalt[2].progress = FINISH_PROGRESS;
  state.tokens.cobalt[3].progress = 54;

  const overshoot = getLegalTokenMoves(state, 'cobalt', 3);
  assert.equal(overshoot.length, 0);

  const exactRoll = resolveDiceRoll(state, 2);
  assert.equal(exactRoll.legalMoves.length, 1);
  assert.equal(exactRoll.legalMoves[0].finishes, true);

  const winResult = applyTokenMove(exactRoll.nextState, 3);
  assert.ok(winResult);
  assert.equal(winResult.finishedGame, true);
  assert.equal(winResult.nextState.winner, 'cobalt');
  assert.equal(winResult.nextState.phase, 'finished');
});

test('Smart browser Expectimax AI prioritizes high-value capture and avoids vulnerable squares', () => {
  const state = createInitialLudoState('cobalt', 3, false);
  state.turnIndex = 1;
  state.tokens.crimson[0].progress = 4;
  state.tokens.crimson[1].progress = 15;
  state.tokens.cobalt[0].progress = 32;

  assert.equal(
    getTokenTrackIndex('crimson', 19),
    getTokenTrackIndex('cobalt', 32)
  );
  assert.equal(SAFE_TRACK_INDICES.has(START_TRACK_INDEX.crimson + 19), false);

  const rolled = resolveDiceRoll(state, 4);
  const aiMove = chooseSmartLudoMove(rolled.nextState, 3);
  assert.ok(aiMove);
  assert.equal(aiMove.tokenId, 1);
  assert.equal(aiMove.captures.length, 1);

  const threat = computeSquareDangerProbability(state, 'cobalt', getTokenTrackIndex('cobalt', 32) ?? 0);
  assert.ok(threat > 0);
});

test('Ludo state serializes and deserializes cleanly for AMC autosave', () => {
  const state = createInitialLudoState('emerald', 3, true);
  state.tokens.emerald[0].progress = 22;
  state.tokens.amber[2].progress = 53;
  state.turnIndex = 2;
  state.turnCount = 17;

  const payload = serializeLudoState(state);
  const restored = deserializeLudoState(payload);
  assert.ok(restored);
  assert.equal(restored.humanColor, 'emerald');
  assert.equal(restored.fastBots, true);
  assert.equal(restored.tokens.emerald[0].progress, 22);
  assert.equal(restored.tokens.amber[2].progress, 53);
  assert.equal(restored.turnCount, 17);
});

test('Ludo supports 2P/3P/4P pass-and-play seats and collapses identical move options', () => {
  const twoPlayer = createInitialLudoState('cobalt', 3, false, 2);
  assert.deepEqual(twoPlayer.activeColors, ['cobalt', 'emerald']);
  assert.deepEqual(twoPlayer.humanColors, ['cobalt', 'emerald']);
  assert.equal(getActiveColor(twoPlayer), 'cobalt');

  const rollMiss = resolveDiceRoll(twoPlayer, 2);
  assert.equal(rollMiss.noLegalMoves, true);
  assert.equal(getActiveColor(rollMiss.nextState), 'emerald');

  const rollSix = resolveDiceRoll(twoPlayer, 6);
  assert.equal(rollSix.legalMoves.length, 4);
  const uniqueMoves = getUniqueMoveOptions(rollSix.legalMoves);
  assert.equal(uniqueMoves.length, 1);

  const saved = serializeLudoState(twoPlayer);
  const restored = deserializeLudoState(saved);
  assert.ok(restored);
  assert.deepEqual(restored.activeColors, ['cobalt', 'emerald']);
  assert.deepEqual(restored.humanColors, ['cobalt', 'emerald']);
});
