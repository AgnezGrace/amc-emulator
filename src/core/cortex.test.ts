import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { indexedDB } from 'fake-indexeddb';
import { CortexV2, acceptsCortexMemory } from './cortex';
import {
  DEFAULT_TRAINED_WEIGHTS,
  PLANNER_PRIORS_LEN,
  PLANNER_SCORES_LEN,
  PLANNER_STATE_LEN,
  PLANNER_TACTIC_COUNT,
  PLANNER_WALLS_LEN,
  PLANNER_WEIGHTS_LEN,
  evaluateNeurophageRollouts,
  evaluateNeurophageRolloutsTs,
  getCortexPlannerRuntime,
  loadCortexWasmFromBytes,
  packWallsBuffer,
  resetCortexWasmForTests,
} from './cortexPlanner';
import { cortexSlot, readCheckpoint, saveCheckpoint } from './memoryStore';

function createDetRng(seed = 0x12345678): () => number {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

beforeEach(() => {
  resetCortexWasmForTests();
});

test('CortexV2 dual-timescale memory detects habit shifts rapidly without forgetting history', () => {
  const cortex = new CortexV2(createDetRng(101), 0.35);
  const actions = ['rush', 'retreat', 'bait'] as const;

  for (let i = 0; i < 20; i += 1) {
    cortex.observe('neurophage', 'mid_neutral', 'rush', i > 0 ? 'bait' : undefined);
  }
  const pred1 = cortex.predict('neurophage', 'mid_neutral', actions);
  assert.ok(pred1.probabilities.rush > 0.65, `Expected high rush prior, got ${pred1.probabilities.rush}`);

  for (let i = 0; i < 8; i += 1) {
    cortex.observe('neurophage', 'mid_neutral', 'bait', 'rush');
  }
  const pred2 = cortex.predict('neurophage', 'mid_neutral', actions);
  assert.ok(pred2.shift > 0.15, `Expected elevated shift detector, got ${pred2.shift}`);
  assert.ok(
    pred2.probabilities.bait > pred1.probabilities.bait * 2,
    `Expected fast adaptation toward bait: ${pred1.probabilities.bait} -> ${pred2.probabilities.bait}`
  );
});

test('CortexV2 2-gram transition predictor tracks sequential player combos', () => {
  const cortex = new CortexV2(createDetRng(202), 0.75);
  const actions = ['rush', 'evade_left', 'strike'] as const;

  for (let i = 0; i < 12; i += 1) {
    cortex.observe('neurophage', 'close_alert', 'evade_left', 'strike');
  }

  const afterStrike = cortex.predict('neurophage', 'close_alert', actions, 'strike');
  const generic = cortex.predict('neurophage', 'close_alert', actions, 'rush');

  assert.ok(
    afterStrike.probabilities.evade_left >= generic.probabilities.evade_left,
    '2-gram transition prior should boost evade_left specifically after strike'
  );
});

test('CortexV2 cross-game transfer gives bounded initial Bayesian prior', () => {
  const cortex = new CortexV2(createDetRng(303), 0.4);
  const actions = ['evade_left', 'evade_right', 'bait'] as const;

  for (let i = 0; i < 40; i += 1) {
    cortex.observe('serpent-grid', 'corner_pressure', 'evade_left');
  }

  const coldStart = cortex.predict('neurophage', 'corner_pressure', actions);
  assert.ok(coldStart.probabilities.evade_left > coldStart.probabilities.evade_right);
  // Transfer weight is capped <= 4 pseudocounts so local experience still dominates easily.
  assert.ok(coldStart.probabilities.evade_left < 0.75);
});

test('CortexV2 regret minimization + threat escalation strengthen choices over wins', () => {
  const cortex = new CortexV2(createDetRng(404), 0.12);
  const actions = ['rush', 'bait'] as const;
  const strategies = [
    { id: 'trap', counters: { rush: 0.75, bait: 0.75 } },
    { id: 'wait', counters: { rush: 0.25, bait: 0.25 } },
  ];

  const baseProfile = cortex.getAdaptationProfile();
  assert.equal(cortex.getThreatLevel(), 0.12);
  assert.equal(baseProfile.adaptationWeight, 0);

  cortex.observe('neurophage', 'mid_neutral', 'rush');
  for (let w = 0; w < 5; w += 1) {
    cortex.recordMatchOutcome(true);
  }
  assert.ok(cortex.getThreatLevel() > 0.7, `Threat should escalate after player streak, got ${cortex.getThreatLevel()}`);

  const escalated = cortex.getAdaptationProfile();
  assert.ok(escalated.adaptationWeight > 0.75);
  assert.ok(escalated.rolloutsPerTactic > baseProfile.rolloutsPerTactic);
  assert.ok(escalated.reactionScale < baseProfile.reactionScale);

  // Heavy losses for trap build regret and shift expected score downward
  for (let k = 0; k < 10; k += 1) {
    cortex.feedback('neurophage', 'mid_neutral', 'trap', 0.05);
    cortex.feedback('neurophage', 'mid_neutral', 'wait', 0.95);
  }
  const decision = cortex.choose('neurophage', 'mid_neutral', actions, strategies, { epsilon: 0, temperature: 0 });
  assert.equal(decision.strategy, 'wait');

  // Toggle disable & re-enable preserves learned threat cleanly
  cortex.setEnabled(false);
  assert.equal(cortex.getAdaptationProfile().adaptationWeight, 0);
  cortex.setEnabled(true);
  assert.ok(cortex.getAdaptationProfile().threatLevel > 0.7);
});

test('CortexV2 schema validation rejects prototype pollution and invalid bounds', () => {
  assert.equal(acceptsCortexMemory(null), false);
  assert.equal(acceptsCortexMemory({ version: 1 }), false);
  assert.equal(acceptsCortexMemory({ version: 2, enabled: 'yes' }), false);

  const valid = new CortexV2(createDetRng(1), 0.5);
  valid.observe('neurophage', 'mid_neutral', 'rush');
  const payload = valid.toPayload();
  assert.equal(acceptsCortexMemory(payload), true);

  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.equal(acceptsCortexMemory(polluted), false);

  const rawWithBadKey = valid.toPayload() as Record<string, unknown>;
  (rawWithBadKey.games as Record<string, unknown>)['bad key with spaces!'] = {};
  assert.equal(acceptsCortexMemory(rawWithBadKey), false);
});

test('CortexV2 persists cleanly via memoryStore cortexSlot in fake-indexeddb', async () => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      indexedDB,
      localStorage: { getItem: () => null },
    },
  });

  const slot = cortexSlot('test-profile');
  const cortex = new CortexV2(createDetRng(77), 0.25);
  for (let i = 0; i < 6; i += 1) {
    cortex.observe('neurophage', 'close_alert', 'strike', 'rush');
  }
  cortex.recordMatchOutcome(true);
  cortex.recordMatchOutcome(true);

  const rev0 = (await readCheckpoint(slot)).revision;
  const rev1 = await saveCheckpoint(slot, cortex.toPayload(), rev0);
  assert.ok(typeof rev1 === 'string' && rev1.length > 0);

  const restoredCheckpoint = await readCheckpoint(slot);
  assert.ok(restoredCheckpoint.payload);

  const restored = new CortexV2(createDetRng(77));
  assert.equal(restored.loadPayload(restoredCheckpoint.payload), true);
  assert.equal(restored.getMatchesPlayed(), 2);
  assert.equal(restored.getWinStreak(), 2);
  assert.ok(Math.abs(restored.getThreatLevel() - cortex.getThreatLevel()) < 1e-9);
});

test('Self-play trained weights file exists, improves fitness, and matches DEFAULT_TRAINED_WEIGHTS', () => {
  const jsonPath = path.resolve(process.cwd(), 'src/core/cortexTrainedWeights.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as {
    version: number;
    baselineFitness: number;
    trainedFitness: number;
    weights: number[];
  };

  assert.equal(raw.version, 2);
  assert.equal(raw.weights.length, PLANNER_WEIGHTS_LEN);
  assert.ok(
    raw.trainedFitness > raw.baselineFitness,
    `Expected trainedFitness (${raw.trainedFitness}) > baselineFitness (${raw.baselineFitness})`
  );

  for (let i = 0; i < PLANNER_WEIGHTS_LEN; i += 1) {
    assert.ok(
      Math.abs(raw.weights[i] - DEFAULT_TRAINED_WEIGHTS[i]) < 1e-6,
      `Weight mismatch at [${i}]: json=${raw.weights[i]} vs ts=${DEFAULT_TRAINED_WEIGHTS[i]}`
    );
  }
});

test('Rust/WASM kernel matches TypeScript fallback numerically (< 1e-4) and meets < 2ms speed budget', async () => {
  const wasmPath = path.resolve(process.cwd(), 'public/wasm/cortex_planner.wasm');
  const wasmBytes = fs.readFileSync(wasmPath);

  assert.equal(getCortexPlannerRuntime(true), 'js');
  const loaded = await loadCortexWasmFromBytes(wasmBytes);
  assert.equal(loaded, true);
  assert.equal(getCortexPlannerRuntime(true), 'wasm');
  assert.equal(getCortexPlannerRuntime(false), 'off');

  const state = new Float32Array(PLANNER_STATE_LEN);
  const priors = new Float32Array(PLANNER_PRIORS_LEN);
  const weights = new Float32Array(PLANNER_WEIGHTS_LEN);
  const walls = new Float32Array(PLANNER_WALLS_LEN);
  const wasmScores = new Float32Array(PLANNER_SCORES_LEN);
  const tsScores = new Float32Array(PLANNER_SCORES_LEN);
  weights.set(DEFAULT_TRAINED_WEIGHTS);
  const { WHITE_LABYRINTH_WALLS } = await import('../games/10-neurophage/labyrinth');

  const rng = createDetRng(0x9e3779b9);
  for (let caseIdx = 0; caseIdx < 30; caseIdx += 1) {
    const useMaze = caseIdx >= 10;
    if (useMaze) {
      packWallsBuffer(WHITE_LABYRINTH_WALLS, walls);
    } else {
      walls[0] = 0;
    }

    state[0] = 40 + rng() * 280;
    state[1] = 60 + rng() * 520;
    state[2] = (rng() - 0.5) * 380;
    state[3] = (rng() - 0.5) * 380;
    state[4] = (rng() - 0.5) * Math.PI * 2;
    state[5] = 0.2 + rng() * 0.8;
    state[6] = rng() > 0.5 ? 1 : 0;
    state[7] = rng() > 0.7 ? 1 : 0;
    state[8] = 0.35 + rng() * 0.65;
    state[9] = (rng() - 0.5) * 1.4;
    state[10] = Math.floor(rng() * 5);
    state[11] = rng() * 0.3;

    state[12] = 40 + rng() * 280;
    state[13] = 60 + rng() * 520;
    state[14] = (rng() - 0.5) * 380;
    state[15] = (rng() - 0.5) * 380;
    state[16] = (rng() - 0.5) * Math.PI * 2;
    state[17] = 0.2 + rng() * 0.8;
    state[18] = rng() > 0.5 ? 1 : 0;
    state[19] = rng() > 0.7 ? 1 : 0;
    state[20] = 0.35 + rng() * 0.65;
    state[21] = (rng() - 0.5) * 1.4;
    state[22] = Math.floor(rng() * 5);
    state[23] = rng() * 0.3;

    state[24] = 360;
    state[25] = useMaze ? 640 : 600;
    state[26] = useMaze ? 12 : 18;
    state[27] = rng();
    state[28] = Math.floor(rng() * 1_000_000) + 1;
    state[29] = 16;
    state[30] = 12;
    state[31] = rng() > 0.5 ? 1 : -1;

    let sum = 0;
    for (let i = 0; i < 6; i += 1) {
      priors[i] = 0.05 + rng();
      sum += priors[i];
    }
    for (let i = 0; i < 6; i += 1) {
      priors[i] /= sum;
    }
    for (let i = 6; i < 15; i += 1) {
      priors[i] = rng();
    }
    priors[15] = rng();

    const { bestIndex: wasmBest, runtime } = evaluateNeurophageRollouts(
      state,
      priors,
      weights,
      wasmScores,
      walls
    );
    assert.equal(runtime, 'wasm');
    const tsBest = evaluateNeurophageRolloutsTs(state, priors, weights, tsScores, walls);

    for (let i = 0; i < PLANNER_TACTIC_COUNT; i += 1) {
      assert.ok(
        Math.abs(wasmScores[i] - tsScores[i]) < 1e-4,
        `Case ${caseIdx} (maze=${useMaze}) tactic ${i} parity diff: wasm=${wasmScores[i]} ts=${tsScores[i]}`
      );
    }
    assert.equal(wasmBest, tsBest, `Case ${caseIdx} best tactic mismatch: wasm=${wasmBest} ts=${tsBest}`);
    assert.ok(Math.abs(wasmScores[10] - tsScores[10]) < 1e-3);
    assert.ok(Math.abs(wasmScores[11] - tsScores[11]) < 1e-4);
  }

  // Benchmark both kernels inside the White Labyrinth at full Threat 1.0 rollout budget (24 x 16 x 9)
  packWallsBuffer(WHITE_LABYRINTH_WALLS, walls);
  state[24] = 360;
  state[25] = 640;
  state[26] = 12;
  state[29] = 24;
  state[30] = 16;
  for (let w = 0; w < 5; w += 1) {
    evaluateNeurophageRollouts(state, priors, weights, wasmScores, walls);
    evaluateNeurophageRolloutsTs(state, priors, weights, tsScores, walls);
  }
  const iters = 100;
  const t0 = performance.now();
  for (let i = 0; i < iters; i += 1) {
    evaluateNeurophageRollouts(state, priors, weights, wasmScores, walls);
  }
  const wasmMs = (performance.now() - t0) / iters;

  const t1 = performance.now();
  for (let i = 0; i < iters; i += 1) {
    evaluateNeurophageRolloutsTs(state, priors, weights, tsScores, walls);
  }
  const tsMs = (performance.now() - t1) / iters;

  assert.ok(wasmMs < 2.0, `WASM labyrinth rollout exceeded 2ms budget: ${wasmMs.toFixed(3)}ms`);
  assert.ok(tsMs < 4.0, `TS labyrinth rollout exceeded 4ms budget: ${tsMs.toFixed(3)}ms`);
});
