/**
 * AMC CORTEX v2 — Offline dual-timescale adaptive behavioral memory.
 * Combines slow & fast exponential decay, 2-gram sequential combo prediction,
 * capped cross-game Bayesian transfer, Hedge/Exp3 regret minimization,
 * and continuous threat escalation.
 */

export type CortexWeights = Record<string, number>;

export type CortexReward = {
  wins: number;
  trials: number;
  regret: number;
};

export type CortexMemoryV2 = {
  version: 2;
  enabled: boolean;
  threatLevel: number;
  matchesPlayed: number;
  winStreak: number;
  global: Record<string, CortexWeights>;
  games: Record<string, Record<string, CortexWeights>>;
  fastGames: Record<string, Record<string, CortexWeights>>;
  transitions: Record<string, Record<string, CortexWeights>>;
  rewards: Record<string, Record<string, CortexReward>>;
};

export type CortexStrategy = {
  id: string;
  counters: CortexWeights;
};

export type CortexPrediction = {
  probabilities: CortexWeights;
  shift: number;
};

export type CortexDecision = {
  strategy: string;
  prediction: CortexWeights;
  shift: number;
  scores: Array<{
    id: string;
    expected: number;
    score: number;
    trials: number;
    regret: number;
  }>;
  exploring: boolean;
};

export type CortexAdaptationProfile = {
  threatLevel: number;
  adaptationWeight: number;
  rolloutsPerTactic: number;
  horizonSteps: number;
  reactionScale: number;
  imperfectionScale: number;
  decisionIntervalScale: number;
};

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ID_REGEX = /^[a-zA-Z0-9_.:-]{1,80}$/;
const TRANSITION_KEY_REGEX = /^[a-zA-Z0-9_.:-]{1,80}\|[a-zA-Z0-9_.:-]{1,80}$/;

const MAX_GAMES = 16;
const MAX_CUES = 32;
const MAX_ACTIONS = 16;
const MAX_TRANSITIONS = 64;
const MAX_REWARDS = 64;

const SLOW_DECAY = 0.985;
const FAST_DECAY = 0.84;
const TRANSITION_DECAY = 0.94;
const REWARD_DECAY = 0.98;

const DEFAULT_INITIAL_THREAT = 0.12;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

export function isValidCortexId(value: unknown): value is string {
  return typeof value === 'string' && ID_REGEX.test(value) && !FORBIDDEN_KEYS.has(value);
}

function isValidCompositeKey(value: unknown): value is string {
  if (typeof value !== 'string' || !TRANSITION_KEY_REGEX.test(value)) {
    return false;
  }
  const parts = value.split('|');
  return parts.length === 2 && isValidCortexId(parts[0]) && isValidCortexId(parts[1]);
}

function assertId(value: string): void {
  if (!isValidCortexId(value)) {
    throw new Error(`Invalid CORTEX identifier: ${value}`);
  }
}

function plainDict<T>(): Record<string, T> {
  return {};
}

function createFreshMemory(enabled = true, initialThreat = DEFAULT_INITIAL_THREAT): CortexMemoryV2 {
  return {
    version: 2,
    enabled,
    threatLevel: clamp(initialThreat, 0.08, 1),
    matchesPlayed: 0,
    winStreak: 0,
    global: plainDict(),
    games: plainDict(),
    fastGames: plainDict(),
    transitions: plainDict(),
    rewards: plainDict(),
  };
}

function ensureBoundedBucket<T>(
  map: Record<string, T>,
  key: string,
  maxSize: number,
  create: () => T
): T | null {
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    return map[key];
  }
  const keys = Object.keys(map);
  if (keys.length >= maxSize) {
    return null;
  }
  const value = create();
  map[key] = value;
  return value;
}

function decayAndBump(bucket: CortexWeights, action: string, decay: number): void {
  const keys = Object.keys(bucket);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    bucket[k] *= decay;
  }
  if (!Object.prototype.hasOwnProperty.call(bucket, action) && keys.length >= MAX_ACTIONS) {
    let minKey = keys[0];
    let minVal = bucket[minKey];
    for (let i = 1; i < keys.length; i += 1) {
      if (bucket[keys[i]] < minVal) {
        minKey = keys[i];
        minVal = bucket[minKey];
      }
    }
    delete bucket[minKey];
  }
  bucket[action] = (bucket[action] ?? 0) + 1;
}

function validateWeightsMap(raw: unknown, maxWeight: number): CortexWeights | null {
  if (!isPlainRecord(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length > MAX_ACTIONS) return null;
  const out = plainDict<number>();
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i];
    const v = raw[k];
    if (!isValidCortexId(k) || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > maxWeight) {
      return null;
    }
    out[k] = v;
  }
  return out;
}

function validateCueMap(raw: unknown, maxCues: number, maxWeight: number, compositeKeys = false): Record<string, CortexWeights> | null {
  if (!isPlainRecord(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length > maxCues) return null;
  const out = plainDict<CortexWeights>();
  for (let i = 0; i < keys.length; i += 1) {
    const cue = keys[i];
    const validKey = compositeKeys ? isValidCompositeKey(cue) : isValidCortexId(cue);
    if (!validKey) return null;
    const w = validateWeightsMap(raw[cue], maxWeight);
    if (!w) return null;
    out[cue] = w;
  }
  return out;
}

export function parseCortexMemory(raw: unknown): CortexMemoryV2 | null {
  if (!isPlainRecord(raw)) return null;
  const allowedTopKeys = new Set([
    'version',
    'enabled',
    'threatLevel',
    'matchesPlayed',
    'winStreak',
    'global',
    'games',
    'fastGames',
    'transitions',
    'rewards',
  ]);
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key) || !allowedTopKeys.has(key)) {
      return null;
    }
  }
  if (raw.version !== 2) return null;
  if (typeof raw.enabled !== 'boolean') return null;
  if (typeof raw.threatLevel !== 'number' || !Number.isFinite(raw.threatLevel) || raw.threatLevel < 0 || raw.threatLevel > 1) {
    return null;
  }
  if (
    typeof raw.matchesPlayed !== 'number' ||
    !Number.isInteger(raw.matchesPlayed) ||
    raw.matchesPlayed < 0 ||
    raw.matchesPlayed > 1_000_000
  ) {
    return null;
  }
  if (
    typeof raw.winStreak !== 'number' ||
    !Number.isInteger(raw.winStreak) ||
    raw.winStreak < 0 ||
    raw.winStreak > 1_000_000
  ) {
    return null;
  }

  const global = validateCueMap(raw.global, MAX_CUES, 80);
  if (!global) return null;

  if (!isPlainRecord(raw.games) || !isPlainRecord(raw.fastGames) || !isPlainRecord(raw.transitions) || !isPlainRecord(raw.rewards)) {
    return null;
  }

  const gamesKeys = Object.keys(raw.games);
  const fastKeys = Object.keys(raw.fastGames);
  const transKeys = Object.keys(raw.transitions);
  const rewardKeys = Object.keys(raw.rewards);
  if (
    gamesKeys.length > MAX_GAMES ||
    fastKeys.length > MAX_GAMES ||
    transKeys.length > MAX_GAMES ||
    rewardKeys.length > MAX_GAMES
  ) {
    return null;
  }

  const games = plainDict<Record<string, CortexWeights>>();
  for (const g of gamesKeys) {
    if (!isValidCortexId(g)) return null;
    const cues = validateCueMap(raw.games[g], MAX_CUES, 80);
    if (!cues) return null;
    games[g] = cues;
  }

  const fastGames = plainDict<Record<string, CortexWeights>>();
  for (const g of fastKeys) {
    if (!isValidCortexId(g)) return null;
    const cues = validateCueMap(raw.fastGames[g], MAX_CUES, 12);
    if (!cues) return null;
    fastGames[g] = cues;
  }

  const transitions = plainDict<Record<string, CortexWeights>>();
  for (const g of transKeys) {
    if (!isValidCortexId(g)) return null;
    const map = validateCueMap(raw.transitions[g], MAX_TRANSITIONS, 30, true);
    if (!map) return null;
    transitions[g] = map;
  }

  const rewards = plainDict<Record<string, CortexReward>>();
  for (const g of rewardKeys) {
    if (!isValidCortexId(g)) return null;
    const rMap = raw.rewards[g];
    if (!isPlainRecord(rMap)) return null;
    const rEntries = Object.keys(rMap);
    if (rEntries.length > MAX_REWARDS) return null;
    const out = plainDict<CortexReward>();
    for (const rk of rEntries) {
      if (!isValidCompositeKey(rk)) return null;
      const entry = rMap[rk];
      if (!isPlainRecord(entry)) return null;
      if (
        typeof entry.wins !== 'number' ||
        typeof entry.trials !== 'number' ||
        typeof entry.regret !== 'number' ||
        !Number.isFinite(entry.wins) ||
        !Number.isFinite(entry.trials) ||
        !Number.isFinite(entry.regret) ||
        entry.wins < 0 ||
        entry.trials < entry.wins - 1e-6 ||
        entry.trials > 80 ||
        entry.regret < 0 ||
        entry.regret > 1
      ) {
        return null;
      }
      out[rk] = {
        wins: entry.wins,
        trials: Math.max(entry.wins, entry.trials),
        regret: entry.regret,
      };
    }
    rewards[g] = out;
  }

  return {
    version: 2,
    enabled: raw.enabled,
    threatLevel: raw.threatLevel,
    matchesPlayed: raw.matchesPlayed,
    winStreak: raw.winStreak,
    global,
    games,
    fastGames,
    transitions,
    rewards,
  };
}

export function acceptsCortexMemory(payload: unknown): boolean {
  return parseCortexMemory(payload) !== null;
}

export class CortexV2 {
  private memory: CortexMemoryV2;
  private hasLiveObservations = false;

  constructor(private random: () => number = Math.random, initialThreat = DEFAULT_INITIAL_THREAT) {
    this.memory = createFreshMemory(true, initialThreat);
  }

  isEnabled(): boolean {
    return this.memory.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.memory.enabled = Boolean(enabled);
  }

  getThreatLevel(): number {
    return this.memory.threatLevel;
  }

  getMatchesPlayed(): number {
    return this.memory.matchesPlayed;
  }

  getWinStreak(): number {
    return this.memory.winStreak;
  }

  hasObservations(): boolean {
    if (this.hasLiveObservations) return true;
    return Object.keys(this.memory.global).length > 0 || Object.keys(this.memory.games).length > 0;
  }

  observe(game: string, cue: string, action: string, prevAction?: string): void {
    assertId(game);
    assertId(cue);
    assertId(action);
    if (prevAction !== undefined) {
      assertId(prevAction);
    }

    this.hasLiveObservations = true;

    const globalBucket = ensureBoundedBucket(this.memory.global, cue, MAX_CUES, () => plainDict<number>());
    if (globalBucket) {
      decayAndBump(globalBucket, action, SLOW_DECAY);
    }

    const slowGame = ensureBoundedBucket(this.memory.games, game, MAX_GAMES, () => plainDict<CortexWeights>());
    if (slowGame) {
      const slowCue = ensureBoundedBucket(slowGame, cue, MAX_CUES, () => plainDict<number>());
      if (slowCue) {
        decayAndBump(slowCue, action, SLOW_DECAY);
      }
    }

    const fastGame = ensureBoundedBucket(this.memory.fastGames, game, MAX_GAMES, () => plainDict<CortexWeights>());
    if (fastGame) {
      const fastCue = ensureBoundedBucket(fastGame, cue, MAX_CUES, () => plainDict<number>());
      if (fastCue) {
        decayAndBump(fastCue, action, FAST_DECAY);
      }
    }

    if (prevAction !== undefined) {
      const transGame = ensureBoundedBucket(
        this.memory.transitions,
        game,
        MAX_GAMES,
        () => plainDict<CortexWeights>()
      );
      if (transGame) {
        const transKey = `${cue}|${prevAction}`;
        const transBucket = ensureBoundedBucket(transGame, transKey, MAX_TRANSITIONS, () => plainDict<number>());
        if (transBucket) {
          decayAndBump(transBucket, action, TRANSITION_DECAY);
        }
      }
    }
  }

  predict(game: string, cue: string, actions: readonly string[], prevAction?: string): CortexPrediction {
    assertId(game);
    assertId(cue);
    if (!actions.length || new Set(actions).size !== actions.length) {
      throw new Error('Supply distinct possible actions');
    }
    for (let i = 0; i < actions.length; i += 1) {
      assertId(actions[i]);
    }
    if (prevAction !== undefined) {
      assertId(prevAction);
    }

    const localSlow = this.memory.games[game]?.[cue];
    const localFast = this.memory.fastGames[game]?.[cue];
    const gameEntries = Object.entries(this.memory.games);

    const n = actions.length;
    const otherCounts = new Array<number>(n).fill(0);
    let totalOther = 0;
    for (let g = 0; g < gameEntries.length; g += 1) {
      const [id, cues] = gameEntries[g];
      if (id === game) continue;
      const bucket = cues[cue];
      if (!bucket) continue;
      for (let i = 0; i < n; i += 1) {
        const v = bucket[actions[i]] ?? 0;
        otherCounts[i] += v;
        totalOther += v;
      }
    }

    const prior = Math.min(4, totalOther * 0.25);
    const pSlow = new Array<number>(n);
    let slowSum = 0;
    for (let i = 0; i < n; i += 1) {
      const a = actions[i];
      const w = 1 + (localSlow?.[a] ?? 0) + (totalOther > 0 ? (prior * otherCounts[i]) / totalOther : 0);
      pSlow[i] = w;
      slowSum += w;
    }
    for (let i = 0; i < n; i += 1) {
      pSlow[i] /= slowSum;
    }

    const pFast = new Array<number>(n);
    let fastRawTotal = 0;
    let fastSum = 0;
    for (let i = 0; i < n; i += 1) {
      const f = localFast?.[actions[i]] ?? 0;
      fastRawTotal += f;
      const w = 0.35 + f;
      pFast[i] = w;
      fastSum += w;
    }
    for (let i = 0; i < n; i += 1) {
      pFast[i] /= fastSum;
    }

    let tvDist = 0;
    for (let i = 0; i < n; i += 1) {
      tvDist += Math.abs(pFast[i] - pSlow[i]);
    }
    const shift = clamp(0.5 * tvDist, 0, 1);

    const fastBlend =
      fastRawTotal >= 1.5
        ? clamp(0.22 + shift * 0.65, 0.22, 0.86)
        : 0.15 * clamp(fastRawTotal / 1.5, 0, 1);

    const pMixed = new Array<number>(n);
    for (let i = 0; i < n; i += 1) {
      pMixed[i] = (1 - fastBlend) * pSlow[i] + fastBlend * pFast[i];
    }

    if (prevAction !== undefined) {
      const transBucket = this.memory.transitions[game]?.[`${cue}|${prevAction}`];
      if (transBucket) {
        let transRawTotal = 0;
        let transSum = 0;
        const pTrans = new Array<number>(n);
        for (let i = 0; i < n; i += 1) {
          const tv = transBucket[actions[i]] ?? 0;
          transRawTotal += tv;
          const w = 0.25 + tv;
          pTrans[i] = w;
          transSum += w;
        }
        if (transRawTotal >= 1.5 && transSum > 0) {
          const transWeight =
            clamp(0.18 + this.memory.threatLevel * 0.27, 0.18, 0.45) *
            clamp((transRawTotal - 1) / 4, 0.25, 1);
          for (let i = 0; i < n; i += 1) {
            const pt = pTrans[i] / transSum;
            pMixed[i] = (1 - transWeight) * pMixed[i] + transWeight * pt;
          }
        }
      }
    }

    let finalSum = 0;
    for (let i = 0; i < n; i += 1) {
      finalSum += pMixed[i];
    }
    const probabilities = plainDict<number>();
    for (let i = 0; i < n; i += 1) {
      probabilities[actions[i]] = finalSum > 0 ? pMixed[i] / finalSum : 1 / n;
    }

    return { probabilities, shift };
  }

  choose(
    game: string,
    cue: string,
    actions: readonly string[],
    legal: readonly CortexStrategy[],
    options?: {
      prevAction?: string;
      epsilon?: number;
      temperature?: number;
    }
  ): CortexDecision {
    if (!legal.length) {
      throw new Error('No legal strategy');
    }
    const defaultEps = clamp(0.14 - this.memory.threatLevel * 0.09, 0.03, 0.16);
    const epsilon = options?.epsilon ?? defaultEps;
    if (!Number.isFinite(epsilon) || epsilon < 0 || epsilon > 1) {
      throw new Error('Invalid exploration rate');
    }
    const temperature = options?.temperature ?? (this.memory.threatLevel >= 0.45 ? 1 : 0);

    const { probabilities, shift } = this.predict(game, cue, actions, options?.prevAction);
    const scores = legal.map((s) => {
      assertId(s.id);
      let expected = 0;
      for (let i = 0; i < actions.length; i += 1) {
        const a = actions[i];
        const v = s.counters[a] ?? 0.5;
        if (!Number.isFinite(v) || v < 0 || v > 1) {
          throw new Error('Counter must be between 0 and 1');
        }
        expected += probabilities[a] * v;
      }
      const h = this.memory.rewards[game]?.[`${cue}|${s.id}`];
      const trials = h?.trials ?? 0;
      const wins = h?.wins ?? 0;
      const regret = h?.regret ?? 0;
      const score = clamp((6 * expected + wins) / (6 + trials) - regret * 0.18, 0, 1);
      return { id: s.id, expected, score, trials, regret };
    });

    const exploring = this.random() < epsilon;
    let chosen = scores[0];
    if (exploring) {
      const idx = Math.floor(this.random() * scores.length) % scores.length;
      chosen = scores[idx];
    } else if (temperature > 0) {
      // Hedge / Exp3 Boltzmann mix prevents static predictability at high threat levels
      const sharpness = 4.0 + this.memory.threatLevel * 8.0;
      let maxS = scores[0].score;
      for (let i = 1; i < scores.length; i += 1) {
        if (scores[i].score > maxS) maxS = scores[i].score;
      }
      let expSum = 0;
      const weights = new Array<number>(scores.length);
      for (let i = 0; i < scores.length; i += 1) {
        const w = Math.exp((scores[i].score - maxS) * sharpness);
        weights[i] = w;
        expSum += w;
      }
      let roll = this.random() * expSum;
      chosen = scores[scores.length - 1];
      for (let i = 0; i < scores.length; i += 1) {
        roll -= weights[i];
        if (roll <= 0) {
          chosen = scores[i];
          break;
        }
      }
    } else {
      for (let i = 1; i < scores.length; i += 1) {
        if (scores[i].score > chosen.score) {
          chosen = scores[i];
        }
      }
    }

    return {
      strategy: chosen.id,
      prediction: probabilities,
      shift,
      scores,
      exploring,
    };
  }

  feedback(game: string, cue: string, strategy: string, reward: number): void {
    assertId(game);
    assertId(cue);
    assertId(strategy);
    if (!Number.isFinite(reward) || reward < 0 || reward > 1) {
      throw new Error('Invalid reward');
    }

    const bucket = ensureBoundedBucket(
      this.memory.rewards,
      game,
      MAX_GAMES,
      () => plainDict<CortexReward>()
    );
    if (!bucket) return;
    const key = `${cue}|${strategy}`;
    const entry = ensureBoundedBucket(bucket, key, MAX_REWARDS, () => ({
      wins: 0,
      trials: 0,
      regret: 0,
    }));
    if (!entry) return;

    entry.wins = entry.wins * REWARD_DECAY + reward;
    entry.trials = entry.trials * REWARD_DECAY + 1;
    if (reward < 0.5) {
      entry.regret = clamp(entry.regret * 0.9 + (0.5 - reward) * 0.45, 0, 1);
    } else {
      entry.regret = clamp(entry.regret * 0.85, 0, 1);
    }
  }

  recordMatchOutcome(playerWon: boolean): void {
    this.memory.matchesPlayed += 1;
    if (playerWon) {
      this.memory.winStreak += 1;
      const gain = 0.12 + Math.min(this.memory.winStreak, 5) * 0.03;
      this.memory.threatLevel = clamp(this.memory.threatLevel + gain, 0.08, 1);
    } else {
      this.memory.winStreak = 0;
      this.memory.threatLevel = clamp(this.memory.threatLevel - 0.05, 0.08, 1);
    }
  }

  getAdaptationProfile(): CortexAdaptationProfile {
    if (!this.memory.enabled) {
      return {
        threatLevel: 0,
        adaptationWeight: 0,
        rolloutsPerTactic: 8,
        horizonSteps: 8,
        reactionScale: 1,
        imperfectionScale: 1,
        decisionIntervalScale: 1,
      };
    }

    const t = clamp(this.memory.threatLevel, 0, 1);
    const hasActivity = this.memory.matchesPlayed > 0 || t > 0.15 || this.hasObservations();
    const adaptationWeight = hasActivity ? clamp(0.22 + t * 0.78, 0.22, 1) : 0;

    return {
      threatLevel: t,
      adaptationWeight,
      rolloutsPerTactic: Math.round(8 + t * 16),
      horizonSteps: Math.round(8 + t * 8),
      reactionScale: clamp(1 - t * 0.34, 0.66, 1),
      imperfectionScale: clamp(1 - t * 0.72, 0.28, 1),
      decisionIntervalScale: clamp(1 - t * 0.28, 0.72, 1),
    };
  }

  reset(): void {
    const enabled = this.memory.enabled;
    this.memory = createFreshMemory(enabled, DEFAULT_INITIAL_THREAT);
    this.hasLiveObservations = false;
  }

  toPayload(): Record<string, unknown> {
    return JSON.parse(JSON.stringify(this.memory)) as Record<string, unknown>;
  }

  loadPayload(payload: unknown): boolean {
    const parsed = parseCortexMemory(payload);
    if (!parsed) {
      return false;
    }
    this.memory = parsed;
    this.hasLiveObservations =
      Object.keys(parsed.global).length > 0 || Object.keys(parsed.games).length > 0;
    return true;
  }

  exportJson(): string {
    return JSON.stringify(this.memory, null, 2);
  }

  loadJson(raw: string): void {
    if (raw.length > 512 * 1024) {
      throw new Error('Memory too large');
    }
    const parsed = parseCortexMemory(JSON.parse(raw));
    if (!parsed) {
      throw new Error('Invalid CORTEX memory payload');
    }
    this.memory = parsed;
    this.hasLiveObservations =
      Object.keys(parsed.global).length > 0 || Object.keys(parsed.games).length > 0;
  }
}
