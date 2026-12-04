import {
  applyTokenMove,
  computePlayerProgressTotal,
  countFinishedTokens,
  FINISH_PROGRESS,
  getActiveColor,
  getLegalTokenMoves,
  getTokenTrackIndex,
  HOME_COLUMN_START,
  PLAYER_ORDER,
  resolveDiceRoll,
  SAFE_TRACK_INDICES,
  START_TRACK_INDEX,
  TRACK_LENGTH,
  type LudoBotTier,
  type LudoColorId,
  type LudoGameState,
  type LudoMoveOption,
} from './ludoLogic';

function modularBackwardDistance(fromTrack: number, toTrack: number): number {
  return (toTrack - fromTrack + TRACK_LENGTH) % TRACK_LENGTH;
}

function canOpponentReachSquare(
  oppColor: LudoColorId,
  oppProgress: number,
  targetTrack: number,
  steps: number
): boolean {
  if (oppProgress < 0 || oppProgress >= HOME_COLUMN_START) {
    return false;
  }
  const newProgress = oppProgress + steps;
  if (newProgress >= HOME_COLUMN_START) {
    return false;
  }
  const destTrack = (START_TRACK_INDEX[oppColor] + newProgress) % TRACK_LENGTH;
  return destTrack === targetTrack;
}

export function computeSquareDangerProbability(
  state: LudoGameState,
  victimColor: LudoColorId,
  trackIndex: number
): number {
  if (SAFE_TRACK_INDICES.has(trackIndex)) {
    return 0;
  }

  let survivalProb = 1;

  for (const oppColor of PLAYER_ORDER) {
    if (oppColor === victimColor) continue;
    let oppHitProb = 0;

    for (const oppToken of state.tokens[oppColor]) {
      if (oppToken.progress < 0) {
        if (START_TRACK_INDEX[oppColor] === trackIndex) {
          oppHitProb = Math.max(oppHitProb, 1 / 6);
        }
        continue;
      }
      if (oppToken.progress >= HOME_COLUMN_START) {
        continue;
      }

      const oppTrack = getTokenTrackIndex(oppColor, oppToken.progress);
      if (oppTrack === null) continue;
      const dist = modularBackwardDistance(oppTrack, trackIndex);

      if (dist >= 1 && dist <= 6 && canOpponentReachSquare(oppColor, oppToken.progress, trackIndex, dist)) {
        oppHitProb = Math.min(1, oppHitProb + 1 / 6);
      } else if (
        dist >= 7 &&
        dist <= 11 &&
        canOpponentReachSquare(oppColor, oppToken.progress, trackIndex, dist)
      ) {
        oppHitProb = Math.min(1, oppHitProb + 1 / 36);
      }
    }

    survivalProb *= 1 - Math.min(0.95, oppHitProb);
  }

  return 1 - survivalProb;
}

function computeStalkingOpportunity(
  state: LudoGameState,
  attackerColor: LudoColorId,
  progress: number
): number {
  if (progress < 0 || progress >= HOME_COLUMN_START) {
    return 0;
  }
  let bonus = 0;
  for (let d = 1; d <= 6; d += 1) {
    const nextProg = progress + d;
    if (nextProg >= HOME_COLUMN_START) break;
    const trackIdx = (START_TRACK_INDEX[attackerColor] + nextProg) % TRACK_LENGTH;
    if (SAFE_TRACK_INDICES.has(trackIdx)) continue;
    for (const oppColor of PLAYER_ORDER) {
      if (oppColor === attackerColor) continue;
      for (const oppToken of state.tokens[oppColor]) {
        if (getTokenTrackIndex(oppColor, oppToken.progress) === trackIdx) {
          bonus += 10 + oppToken.progress * 0.45;
        }
      }
    }
  }
  return bonus;
}

function evaluatePlayerBoardEquity(
  state: LudoGameState,
  color: LudoColorId,
  tier: LudoBotTier
): number {
  let score = 0;
  const tokens = state.tokens[color];
  let activeCount = 0;
  const trackOccupancy = new Map<number, number>();

  for (const token of tokens) {
    if (token.progress === -1) {
      score -= 36;
      continue;
    }
    if (token.progress === FINISH_PROGRESS) {
      score += 480;
      continue;
    }

    activeCount += 1;

    if (token.progress >= HOME_COLUMN_START) {
      const homeDepth = token.progress - HOME_COLUMN_START + 1;
      score += 225 + homeDepth * 28;
      continue;
    }

    const nonlinearProgress = token.progress * 3.1 + (token.progress * token.progress) * 0.032;
    score += 48 + nonlinearProgress;

    const trackIdx = getTokenTrackIndex(color, token.progress);
    if (trackIdx !== null) {
      trackOccupancy.set(trackIdx, (trackOccupancy.get(trackIdx) ?? 0) + 1);
      if (SAFE_TRACK_INDICES.has(trackIdx)) {
        score += 36 + token.progress * 0.55;
      } else if (tier >= 2) {
        const danger = computeSquareDangerProbability(state, color, trackIdx);
        const riskWeight = 58 + token.progress * 2.4;
        score -= danger * riskWeight;
      }
      if (tier >= 3) {
        score += computeStalkingOpportunity(state, color, token.progress) * 0.35;
      }
    }
  }

  if (activeCount >= 2 && activeCount <= 3) {
    score += 18;
  }

  for (const [trackIdx, count] of trackOccupancy.entries()) {
    if (count >= 2 && !SAFE_TRACK_INDICES.has(trackIdx)) {
      const danger = computeSquareDangerProbability(state, color, trackIdx);
      score -= danger * 48;
    }
  }

  return score;
}

export function evaluateLudoState(
  state: LudoGameState,
  perspective: LudoColorId,
  tier: LudoBotTier
): number {
  if (state.winner === perspective) {
    return 100000;
  }
  if (state.winner !== null && state.winner !== perspective) {
    return -100000;
  }

  const ownEquity = evaluatePlayerBoardEquity(state, perspective, tier);
  let bestOpponentEquity = -Infinity;
  let totalOpponentEquity = 0;

  for (const opp of PLAYER_ORDER) {
    if (opp === perspective) continue;
    const eq = evaluatePlayerBoardEquity(state, opp, tier);
    totalOpponentEquity += eq;
    if (eq > bestOpponentEquity) {
      bestOpponentEquity = eq;
    }
  }

  if (tier === 1) {
    return ownEquity;
  }
  if (tier === 2) {
    return ownEquity - bestOpponentEquity * 0.32;
  }
  return ownEquity - bestOpponentEquity * 0.58 - (totalOpponentEquity / 3) * 0.22;
}

function evaluateImmediateMoveBonus(
  state: LudoGameState,
  color: LudoColorId,
  move: LudoMoveOption,
  tier: LudoBotTier
): number {
  let bonus = 0;

  if (move.finishes) {
    bonus += 130;
  }

  if (move.entersHomeColumn) {
    bonus += 65;
  }

  if (move.captures.length > 0) {
    let leaderProgress = 0;
    for (const opp of PLAYER_ORDER) {
      if (opp === color) continue;
      leaderProgress = Math.max(leaderProgress, computePlayerProgressTotal(state, opp));
    }

    for (const cap of move.captures) {
      const victimToken = state.tokens[cap.color].find((t) => t.id === cap.tokenId);
      const victimProg = victimToken ? Math.max(0, victimToken.progress) : 0;
      const oppTotal = computePlayerProgressTotal(state, cap.color);
      const leaderMultiplier = oppTotal >= leaderProgress && leaderProgress > 25 ? 1.45 : 1;
      bonus += (75 + victimProg * 3.1) * leaderMultiplier;
    }
  }

  if (move.exitsYard) {
    const outCount = state.tokens[color].filter(
      (t) => t.progress >= 0 && t.progress < FINISH_PROGRESS
    ).length;
    bonus += outCount === 0 ? 115 : outCount === 1 ? 72 : 42;
  }

  if (move.landsOnSafe && !move.exitsYard) {
    bonus += 32 + move.fromProgress * 0.45;
  }

  if (tier >= 2 && move.fromProgress >= 0 && move.fromProgress < HOME_COLUMN_START) {
    const prevTrack = getTokenTrackIndex(color, move.fromProgress);
    if (prevTrack !== null && !SAFE_TRACK_INDICES.has(prevTrack)) {
      const prevDanger = computeSquareDangerProbability(state, color, prevTrack);
      const nextDanger =
        move.targetTrackIndex !== null
          ? computeSquareDangerProbability(state, color, move.targetTrackIndex)
          : 0;
      if (prevDanger > nextDanger) {
        bonus += (prevDanger - nextDanger) * (55 + move.fromProgress * 2.2);
      }
    }
  }

  return bonus;
}

function estimateExpectedNextRollValue(
  stateAfterBonus: LudoGameState,
  color: LudoColorId,
  tier: LudoBotTier
): number {
  let expected = 0;
  for (let d = 1; d <= 6; d += 1) {
    const rolled = resolveDiceRoll(stateAfterBonus, d);
    if (rolled.forfeitedTripleSix || rolled.noLegalMoves || rolled.legalMoves.length === 0) {
      expected += evaluateLudoState(rolled.nextState, color, tier) / 6;
      continue;
    }
    let bestVal = -Infinity;
    for (const followMove of rolled.legalMoves) {
      const applied = applyTokenMove(rolled.nextState, followMove.tokenId);
      if (!applied) continue;
      const val =
        evaluateLudoState(applied.nextState, color, tier) +
        evaluateImmediateMoveBonus(rolled.nextState, color, followMove, tier) * 0.4;
      if (val > bestVal) {
        bestVal = val;
      }
    }
    expected += (bestVal === -Infinity ? evaluateLudoState(stateAfterBonus, color, tier) : bestVal) / 6;
  }
  return expected;
}

function estimateNextOpponentCounterDamage(
  stateAfterTurn: LudoGameState,
  perspective: LudoColorId,
  tier: LudoBotTier
): number {
  const nextOpp = getActiveColor(stateAfterTurn);
  if (nextOpp === perspective || stateAfterTurn.phase !== 'await-roll') {
    return 0;
  }
  const baseEval = evaluateLudoState(stateAfterTurn, perspective, tier);
  let worstExpected = 0;

  for (let d = 1; d <= 6; d += 1) {
    const oppMoves = getLegalTokenMoves(stateAfterTurn, nextOpp, d);
    let maxThreatDelta = 0;
    for (const m of oppMoves) {
      const hitsUs = m.captures.some((c) => c.color === perspective);
      if (hitsUs || m.finishes) {
        const oppRolled = resolveDiceRoll(stateAfterTurn, d);
        if (!oppRolled.forfeitedTripleSix && !oppRolled.noLegalMoves) {
          const applied = applyTokenMove(oppRolled.nextState, m.tokenId);
          if (applied) {
            const delta = Math.max(0, baseEval - evaluateLudoState(applied.nextState, perspective, tier));
            if (delta > maxThreatDelta) {
              maxThreatDelta = delta;
            }
          }
        }
      }
    }
    worstExpected += maxThreatDelta / 6;
  }

  return worstExpected;
}

export function chooseSmartLudoMove(
  state: LudoGameState,
  tier: LudoBotTier = state.botTier
): LudoMoveOption | null {
  if (state.phase !== 'await-move' || state.diceValue === null) {
    return null;
  }

  const color = getActiveColor(state);
  const legalMoves = getLegalTokenMoves(state, color, state.diceValue);
  if (legalMoves.length === 0) {
    return null;
  }
  if (legalMoves.length === 1) {
    return legalMoves[0];
  }

  const seenSignatures = new Set<string>();
  const uniqueMoves: LudoMoveOption[] = [];
  for (const move of legalMoves) {
    const sig = `${move.fromProgress}->${move.toProgress}`;
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      uniqueMoves.push(move);
    }
  }

  let bestMove = uniqueMoves[0];
  let bestScore = -Infinity;
  const ownFinished = countFinishedTokens(state, color);

  for (const move of uniqueMoves) {
    const applied = applyTokenMove(state, move.tokenId);
    if (!applied) continue;

    if (applied.finishedGame) {
      return move;
    }

    let score =
      evaluateLudoState(applied.nextState, color, tier) +
      evaluateImmediateMoveBonus(state, color, move, tier);

    if (tier === 3) {
      if (applied.grantedExtraTurn) {
        const expectedFollowUp = estimateExpectedNextRollValue(applied.nextState, color, tier);
        score = score * 0.45 + expectedFollowUp * 0.55 + 28;
      } else {
        const counterDamage = estimateNextOpponentCounterDamage(applied.nextState, color, tier);
        score -= counterDamage * 0.65;
      }
      if (ownFinished >= 2 && move.toProgress >= HOME_COLUMN_START) {
        score += 24;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove;
}
