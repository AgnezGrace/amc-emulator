export type LudoColorId = 'cobalt' | 'crimson' | 'emerald' | 'amber';
export type LudoBotTier = 1 | 2 | 3;
export type LudoTurnPhase = 'await-roll' | 'await-move' | 'finished';

export type BoardCoord = {
  row: number;
  col: number;
};

export type LudoToken = {
  id: number;
  color: LudoColorId;
  progress: number;
};

export type LudoCapturedRef = {
  color: LudoColorId;
  tokenId: number;
};

export type LudoMoveOption = {
  tokenId: number;
  fromProgress: number;
  toProgress: number;
  targetTrackIndex: number | null;
  captures: LudoCapturedRef[];
  landsOnSafe: boolean;
  entersHomeColumn: boolean;
  finishes: boolean;
  exitsYard: boolean;
};

export type LudoLastCapture = {
  capturer: LudoColorId;
  victim: LudoColorId;
  square: number;
};

export type LudoGameState = {
  tokens: Record<LudoColorId, LudoToken[]>;
  turnIndex: number;
  phase: LudoTurnPhase;
  diceValue: number | null;
  consecutiveSixes: number;
  humanColor: LudoColorId;
  humanColors: LudoColorId[];
  activeColors: LudoColorId[];
  botTier: LudoBotTier;
  fastBots: boolean;
  winner: LudoColorId | null;
  rankings: LudoColorId[];
  lastCapture: LudoLastCapture | null;
  turnCount: number;
};

export const PLAYER_ORDER: readonly LudoColorId[] = ['cobalt', 'crimson', 'emerald', 'amber'];
export const TRACK_LENGTH = 52;
export const HOME_COLUMN_START = 51;
export const FINISH_PROGRESS = 56;
export const TOKENS_PER_PLAYER = 4;

export const START_TRACK_INDEX: Record<LudoColorId, number> = {
  cobalt: 0,
  crimson: 13,
  emerald: 26,
  amber: 39,
};

export const SAFE_TRACK_INDICES: ReadonlySet<number> = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const STAR_TRACK_INDICES: ReadonlySet<number> = new Set([8, 21, 34, 47]);

export const MAIN_TRACK_COORDS: readonly BoardCoord[] = [
  { row: 13, col: 6 },
  { row: 12, col: 6 },
  { row: 11, col: 6 },
  { row: 10, col: 6 },
  { row: 9, col: 6 },
  { row: 8, col: 5 },
  { row: 8, col: 4 },
  { row: 8, col: 3 },
  { row: 8, col: 2 },
  { row: 8, col: 1 },
  { row: 8, col: 0 },
  { row: 7, col: 0 },
  { row: 6, col: 0 },
  { row: 6, col: 1 },
  { row: 6, col: 2 },
  { row: 6, col: 3 },
  { row: 6, col: 4 },
  { row: 6, col: 5 },
  { row: 5, col: 6 },
  { row: 4, col: 6 },
  { row: 3, col: 6 },
  { row: 2, col: 6 },
  { row: 1, col: 6 },
  { row: 0, col: 6 },
  { row: 0, col: 7 },
  { row: 0, col: 8 },
  { row: 1, col: 8 },
  { row: 2, col: 8 },
  { row: 3, col: 8 },
  { row: 4, col: 8 },
  { row: 5, col: 8 },
  { row: 6, col: 9 },
  { row: 6, col: 10 },
  { row: 6, col: 11 },
  { row: 6, col: 12 },
  { row: 6, col: 13 },
  { row: 6, col: 14 },
  { row: 7, col: 14 },
  { row: 8, col: 14 },
  { row: 8, col: 13 },
  { row: 8, col: 12 },
  { row: 8, col: 11 },
  { row: 8, col: 10 },
  { row: 8, col: 9 },
  { row: 9, col: 8 },
  { row: 10, col: 8 },
  { row: 11, col: 8 },
  { row: 12, col: 8 },
  { row: 13, col: 8 },
  { row: 14, col: 8 },
  { row: 14, col: 7 },
  { row: 14, col: 6 },
];

export const HOME_COLUMN_COORDS: Record<LudoColorId, readonly BoardCoord[]> = {
  cobalt: [
    { row: 13, col: 7 },
    { row: 12, col: 7 },
    { row: 11, col: 7 },
    { row: 10, col: 7 },
    { row: 9, col: 7 },
  ],
  crimson: [
    { row: 7, col: 1 },
    { row: 7, col: 2 },
    { row: 7, col: 3 },
    { row: 7, col: 4 },
    { row: 7, col: 5 },
  ],
  emerald: [
    { row: 1, col: 7 },
    { row: 2, col: 7 },
    { row: 3, col: 7 },
    { row: 4, col: 7 },
    { row: 5, col: 7 },
  ],
  amber: [
    { row: 7, col: 13 },
    { row: 7, col: 12 },
    { row: 7, col: 11 },
    { row: 7, col: 10 },
    { row: 7, col: 9 },
  ],
};

export const YARD_SLOT_COORDS: Record<LudoColorId, readonly BoardCoord[]> = {
  cobalt: [
    { row: 10.6, col: 1.6 },
    { row: 10.6, col: 3.4 },
    { row: 12.4, col: 1.6 },
    { row: 12.4, col: 3.4 },
  ],
  crimson: [
    { row: 1.6, col: 1.6 },
    { row: 1.6, col: 3.4 },
    { row: 3.4, col: 1.6 },
    { row: 3.4, col: 3.4 },
  ],
  emerald: [
    { row: 1.6, col: 10.6 },
    { row: 1.6, col: 12.4 },
    { row: 3.4, col: 10.6 },
    { row: 3.4, col: 12.4 },
  ],
  amber: [
    { row: 10.6, col: 10.6 },
    { row: 10.6, col: 12.4 },
    { row: 12.4, col: 10.6 },
    { row: 12.4, col: 12.4 },
  ],
};

export const HOME_FINISH_COORDS: Record<LudoColorId, BoardCoord> = {
  cobalt: { row: 8.15, col: 7 },
  crimson: { row: 7, col: 5.85 },
  emerald: { row: 5.85, col: 7 },
  amber: { row: 7, col: 8.15 },
};

export function getActiveColor(state: LudoGameState): LudoColorId {
  return PLAYER_ORDER[state.turnIndex % PLAYER_ORDER.length];
}

export function getTokenTrackIndex(color: LudoColorId, progress: number): number | null {
  if (progress < 0 || progress >= HOME_COLUMN_START) {
    return null;
  }
  return (START_TRACK_INDEX[color] + progress) % TRACK_LENGTH;
}

export function getTokenBoardCoords(
  color: LudoColorId,
  tokenId: number,
  progress: number
): BoardCoord {
  if (progress < 0) {
    return YARD_SLOT_COORDS[color][tokenId % TOKENS_PER_PLAYER];
  }
  if (progress < HOME_COLUMN_START) {
    const idx = (START_TRACK_INDEX[color] + progress) % TRACK_LENGTH;
    return MAIN_TRACK_COORDS[idx];
  }
  if (progress < FINISH_PROGRESS) {
    return HOME_COLUMN_COORDS[color][progress - HOME_COLUMN_START];
  }
  return HOME_FINISH_COORDS[color];
}

export function getStepProgressSequence(fromProgress: number, toProgress: number): number[] {
  if (fromProgress < 0 && toProgress === 0) {
    return [0];
  }
  const steps: number[] = [];
  for (let p = fromProgress + 1; p <= toProgress; p += 1) {
    steps.push(p);
  }
  return steps;
}

export function isHumanColor(state: LudoGameState, color: LudoColorId): boolean {
  return state.humanColors.includes(color);
}

export function isActiveSeat(state: LudoGameState, color: LudoColorId): boolean {
  return state.activeColors.includes(color);
}

export function getUniqueMoveOptions(moves: readonly LudoMoveOption[]): LudoMoveOption[] {
  const seen = new Set<string>();
  const unique: LudoMoveOption[] = [];
  for (const move of moves) {
    const sig = `${move.fromProgress}->${move.toProgress}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      unique.push(move);
    }
  }
  return unique;
}

export function cloneLudoState(state: LudoGameState): LudoGameState {
  return {
    ...state,
    tokens: {
      cobalt: state.tokens.cobalt.map((t) => ({ ...t })),
      crimson: state.tokens.crimson.map((t) => ({ ...t })),
      emerald: state.tokens.emerald.map((t) => ({ ...t })),
      amber: state.tokens.amber.map((t) => ({ ...t })),
    },
    humanColors: [...state.humanColors],
    activeColors: [...state.activeColors],
    rankings: [...state.rankings],
    lastCapture: state.lastCapture ? { ...state.lastCapture } : null,
  };
}

export function getSeatsForPlayerCount(
  playerCount: number,
  primaryColor: LudoColorId = 'cobalt'
): { activeColors: LudoColorId[]; humanColors: LudoColorId[] } {
  const clamped = Math.max(1, Math.min(4, Math.round(playerCount)));
  if (clamped === 1) {
    return {
      activeColors: [...PLAYER_ORDER],
      humanColors: [primaryColor],
    };
  }
  if (clamped === 2) {
    const idx = PLAYER_ORDER.indexOf(primaryColor);
    const opposite = PLAYER_ORDER[(idx + 2) % PLAYER_ORDER.length];
    const pair = PLAYER_ORDER.filter((c) => c === primaryColor || c === opposite);
    return {
      activeColors: pair,
      humanColors: [primaryColor, opposite],
    };
  }
  if (clamped === 3) {
    const trio: LudoColorId[] = ['cobalt', 'crimson', 'emerald'];
    return {
      activeColors: trio,
      humanColors: [...trio],
    };
  }
  return {
    activeColors: [...PLAYER_ORDER],
    humanColors: [...PLAYER_ORDER],
  };
}

export function createInitialLudoState(
  humanColor: LudoColorId = 'cobalt',
  botTier: LudoBotTier = 3,
  fastBots = false,
  playerCount = 1
): LudoGameState {
  const makeTokens = (color: LudoColorId): LudoToken[] =>
    Array.from({ length: TOKENS_PER_PLAYER }, (_, id) => ({
      id,
      color,
      progress: -1,
    }));

  const { activeColors, humanColors } = getSeatsForPlayerCount(playerCount, humanColor);
  const firstColor = humanColors[0] ?? activeColors[0] ?? 'cobalt';

  return {
    tokens: {
      cobalt: makeTokens('cobalt'),
      crimson: makeTokens('crimson'),
      emerald: makeTokens('emerald'),
      amber: makeTokens('amber'),
    },
    turnIndex: PLAYER_ORDER.indexOf(firstColor),
    phase: 'await-roll',
    diceValue: null,
    consecutiveSixes: 0,
    humanColor: firstColor,
    humanColors,
    activeColors,
    botTier,
    fastBots,
    winner: null,
    rankings: [],
    lastCapture: null,
    turnCount: 0,
  };
}

export function computePlayerProgressTotal(state: LudoGameState, color: LudoColorId): number {
  return state.tokens[color].reduce((sum, token) => sum + Math.max(0, token.progress + 1), 0);
}

export function countFinishedTokens(state: LudoGameState, color: LudoColorId): number {
  return state.tokens[color].filter((token) => token.progress === FINISH_PROGRESS).length;
}

export function computeStandings(state: LudoGameState): LudoColorId[] {
  const pool = state.activeColors.length > 0 ? state.activeColors : PLAYER_ORDER;
  return [...pool].sort((a, b) => {
    const rankA = state.rankings.indexOf(a);
    const rankB = state.rankings.indexOf(b);
    if (rankA !== -1 || rankB !== -1) {
      if (rankA === -1) return 1;
      if (rankB === -1) return -1;
      return rankA - rankB;
    }
    const finDiff = countFinishedTokens(state, b) - countFinishedTokens(state, a);
    if (finDiff !== 0) return finDiff;
    return computePlayerProgressTotal(state, b) - computePlayerProgressTotal(state, a);
  });
}

export function findNextTurnIndex(state: LudoGameState, currentIndex: number): number {
  for (let offset = 1; offset <= PLAYER_ORDER.length; offset += 1) {
    const candidate = (currentIndex + offset) % PLAYER_ORDER.length;
    const color = PLAYER_ORDER[candidate];
    if (
      state.activeColors.includes(color) &&
      countFinishedTokens(state, color) < TOKENS_PER_PLAYER
    ) {
      return candidate;
    }
  }
  return currentIndex;
}

export function getLegalTokenMoves(
  state: LudoGameState,
  color: LudoColorId,
  dice: number
): LudoMoveOption[] {
  if (
    dice < 1 ||
    dice > 6 ||
    state.phase === 'finished' ||
    !state.activeColors.includes(color)
  ) {
    return [];
  }

  const moves: LudoMoveOption[] = [];
  const playerTokens = state.tokens[color];

  for (const token of playerTokens) {
    if (token.progress === FINISH_PROGRESS) {
      continue;
    }

    let toProgress: number;
    let exitsYard = false;

    if (token.progress === -1) {
      if (dice !== 6) {
        continue;
      }
      toProgress = 0;
      exitsYard = true;
    } else {
      toProgress = token.progress + dice;
      if (toProgress > FINISH_PROGRESS) {
        continue;
      }
    }

    const targetTrackIndex = getTokenTrackIndex(color, toProgress);
    const landsOnSafe = targetTrackIndex !== null && SAFE_TRACK_INDICES.has(targetTrackIndex);
    const captures: LudoCapturedRef[] = [];

    if (targetTrackIndex !== null && !landsOnSafe) {
      for (const oppColor of state.activeColors) {
        if (oppColor === color) continue;
        for (const oppToken of state.tokens[oppColor]) {
          const oppTrack = getTokenTrackIndex(oppColor, oppToken.progress);
          if (oppTrack === targetTrackIndex) {
            captures.push({ color: oppColor, tokenId: oppToken.id });
          }
        }
      }
    }

    moves.push({
      tokenId: token.id,
      fromProgress: token.progress,
      toProgress,
      targetTrackIndex,
      captures,
      landsOnSafe,
      entersHomeColumn: token.progress < HOME_COLUMN_START && toProgress >= HOME_COLUMN_START,
      finishes: toProgress === FINISH_PROGRESS,
      exitsYard,
    });
  }

  return moves;
}

export type DiceRollResolution = {
  nextState: LudoGameState;
  legalMoves: LudoMoveOption[];
  forfeitedTripleSix: boolean;
  noLegalMoves: boolean;
};

export function resolveDiceRoll(state: LudoGameState, dice: number): DiceRollResolution {
  const next = cloneLudoState(state);
  if (next.phase !== 'await-roll' || dice < 1 || dice > 6) {
    return {
      nextState: next,
      legalMoves: [],
      forfeitedTripleSix: false,
      noLegalMoves: false,
    };
  }

  const color = getActiveColor(next);
  next.diceValue = dice;

  if (dice === 6 && next.consecutiveSixes >= 2) {
    next.consecutiveSixes = 0;
    next.turnIndex = findNextTurnIndex(next, next.turnIndex);
    next.phase = 'await-roll';
    next.turnCount += 1;
    return {
      nextState: next,
      legalMoves: [],
      forfeitedTripleSix: true,
      noLegalMoves: true,
    };
  }

  const legalMoves = getLegalTokenMoves(next, color, dice);
  if (legalMoves.length === 0) {
    next.consecutiveSixes = 0;
    next.turnIndex = findNextTurnIndex(next, next.turnIndex);
    next.phase = 'await-roll';
    next.turnCount += 1;
    return {
      nextState: next,
      legalMoves: [],
      forfeitedTripleSix: false,
      noLegalMoves: true,
    };
  }

  next.consecutiveSixes = dice === 6 ? next.consecutiveSixes + 1 : 0;
  next.phase = 'await-move';
  return {
    nextState: next,
    legalMoves,
    forfeitedTripleSix: false,
    noLegalMoves: false,
  };
}

export type TokenMoveResult = {
  nextState: LudoGameState;
  move: LudoMoveOption;
  grantedExtraTurn: boolean;
  finishedGame: boolean;
};

export function applyTokenMove(state: LudoGameState, tokenId: number): TokenMoveResult | null {
  if (state.phase !== 'await-move' || state.diceValue === null) {
    return null;
  }

  const color = getActiveColor(state);
  const legalMoves = getLegalTokenMoves(state, color, state.diceValue);
  const chosen = legalMoves.find((m) => m.tokenId === tokenId);
  if (!chosen) {
    return null;
  }

  const next = cloneLudoState(state);
  const rolledDice = state.diceValue;
  const targetToken = next.tokens[color].find((t) => t.id === tokenId);
  if (!targetToken) {
    return null;
  }

  targetToken.progress = chosen.toProgress;
  next.lastCapture = null;

  if (chosen.captures.length > 0 && chosen.targetTrackIndex !== null) {
    for (const victim of chosen.captures) {
      const victimToken = next.tokens[victim.color].find((t) => t.id === victim.tokenId);
      if (victimToken) {
        victimToken.progress = -1;
      }
    }
    next.lastCapture = {
      capturer: color,
      victim: chosen.captures[0].color,
      square: chosen.targetTrackIndex,
    };
  }

  const playerFinishedCount = countFinishedTokens(next, color);
  if (playerFinishedCount === TOKENS_PER_PLAYER) {
    if (!next.rankings.includes(color)) {
      next.rankings.push(color);
    }
    next.winner = next.rankings[0];
    next.rankings = computeStandings(next);
    next.phase = 'finished';
    next.diceValue = rolledDice;
    next.turnCount += 1;
    return {
      nextState: next,
      move: chosen,
      grantedExtraTurn: false,
      finishedGame: true,
    };
  }

  const earnedExtraTurn =
    rolledDice === 6 || chosen.captures.length > 0 || chosen.finishes;

  if (earnedExtraTurn) {
    next.phase = 'await-roll';
    next.diceValue = null;
    if (rolledDice !== 6) {
      next.consecutiveSixes = 0;
    }
  } else {
    next.consecutiveSixes = 0;
    next.turnIndex = findNextTurnIndex(next, next.turnIndex);
    next.phase = 'await-roll';
    next.diceValue = null;
  }

  next.turnCount += 1;
  return {
    nextState: next,
    move: chosen,
    grantedExtraTurn: earnedExtraTurn,
    finishedGame: false,
  };
}

export function rollFairDie(randomFn: () => number = Math.random): number {
  return Math.min(6, Math.max(1, Math.floor(randomFn() * 6) + 1));
}

function isLudoColor(value: unknown): value is LudoColorId {
  return value === 'cobalt' || value === 'crimson' || value === 'emerald' || value === 'amber';
}

function parseColorList(raw: unknown): LudoColorId[] | null {
  if (!Array.isArray(raw)) return null;
  const unique: LudoColorId[] = [];
  for (const item of raw) {
    if (isLudoColor(item) && !unique.includes(item)) {
      unique.push(item);
    }
  }
  return unique.length > 0 ? unique : null;
}

export function serializeLudoState(state: LudoGameState): Record<string, unknown> {
  return {
    tokens: {
      cobalt: state.tokens.cobalt.map((t) => t.progress),
      crimson: state.tokens.crimson.map((t) => t.progress),
      emerald: state.tokens.emerald.map((t) => t.progress),
      amber: state.tokens.amber.map((t) => t.progress),
    },
    turnIndex: state.turnIndex,
    phase: state.phase,
    diceValue: state.diceValue,
    consecutiveSixes: state.consecutiveSixes,
    humanColor: state.humanColor,
    humanColors: state.humanColors,
    activeColors: state.activeColors,
    botTier: state.botTier,
    fastBots: state.fastBots,
    winner: state.winner,
    rankings: state.rankings,
    turnCount: state.turnCount,
  };
}

export function deserializeLudoState(raw: Record<string, unknown>): LudoGameState | null {
  if (typeof raw.tokens !== 'object' || raw.tokens === null) {
    return null;
  }

  const rawTokens = raw.tokens as Record<string, unknown>;
  const humanColor: LudoColorId = isLudoColor(raw.humanColor) ? raw.humanColor : 'cobalt';
  const botTier: LudoBotTier =
    raw.botTier === 1 || raw.botTier === 2 || raw.botTier === 3 ? raw.botTier : 3;
  const fastBots = typeof raw.fastBots === 'boolean' ? raw.fastBots : false;

  const parsedHumanColors = parseColorList(raw.humanColors) ?? [humanColor];
  const parsedActiveColors = parseColorList(raw.activeColors) ?? [...PLAYER_ORDER];
  for (const hc of parsedHumanColors) {
    if (!parsedActiveColors.includes(hc)) {
      parsedActiveColors.push(hc);
    }
  }

  const base = createInitialLudoState(parsedHumanColors[0], botTier, fastBots, 1);
  base.humanColor = parsedHumanColors[0];
  base.humanColors = parsedHumanColors;
  base.activeColors = PLAYER_ORDER.filter((c) => parsedActiveColors.includes(c));

  for (const color of PLAYER_ORDER) {
    const arr = rawTokens[color];
    if (!Array.isArray(arr) || arr.length !== TOKENS_PER_PLAYER) {
      return null;
    }
    for (let i = 0; i < TOKENS_PER_PLAYER; i += 1) {
      const val = arr[i];
      if (typeof val !== 'number' || !Number.isInteger(val) || val < -1 || val > FINISH_PROGRESS) {
        return null;
      }
      base.tokens[color][i].progress = val;
    }
  }

  if (typeof raw.turnIndex === 'number' && Number.isInteger(raw.turnIndex)) {
    const normalized = ((raw.turnIndex % PLAYER_ORDER.length) + PLAYER_ORDER.length) % PLAYER_ORDER.length;
    base.turnIndex = base.activeColors.includes(PLAYER_ORDER[normalized])
      ? normalized
      : PLAYER_ORDER.indexOf(base.activeColors[0]);
  }
  if (raw.phase === 'await-roll' || raw.phase === 'await-move' || raw.phase === 'finished') {
    base.phase = raw.phase;
  }
  if (
    typeof raw.diceValue === 'number' &&
    Number.isInteger(raw.diceValue) &&
    raw.diceValue >= 1 &&
    raw.diceValue <= 6
  ) {
    base.diceValue = raw.diceValue;
  } else {
    base.diceValue = null;
    if (base.phase === 'await-move') {
      base.phase = 'await-roll';
    }
  }

  if (typeof raw.consecutiveSixes === 'number' && Number.isInteger(raw.consecutiveSixes)) {
    base.consecutiveSixes = Math.max(0, Math.min(2, raw.consecutiveSixes));
  }
  if (isLudoColor(raw.winner)) {
    base.winner = raw.winner;
    base.phase = 'finished';
  }
  if (Array.isArray(raw.rankings)) {
    const valid = raw.rankings.filter((c): c is LudoColorId => isLudoColor(c));
    base.rankings = valid;
  }
  if (typeof raw.turnCount === 'number' && Number.isInteger(raw.turnCount) && raw.turnCount >= 0) {
    base.turnCount = raw.turnCount;
  }

  return base;
}
