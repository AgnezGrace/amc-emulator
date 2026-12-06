import { NEUROPHAGE_CONFIG } from './config';
import {
  angleDiff,
  clamp,
  clampToArena,
  distanceToNearestWall,
  dot2D,
  nextRandom,
} from './arena';
import { setAttackIntent, setMoveIntent } from './combat';
import { computeLimbBalance, countFunctionalLimbs } from './morphology';
import type {
  BotBrainState,
  BotTactic,
  BotTacticalFactors,
  NeurophageWorld,
  OrganismState,
  TargetingIntentEvent,
  Vec2,
} from './types';

export function createInitialBotBrain(spawnX: number, spawnY: number): BotBrainState {
  return {
    currentTactic: 'close_in',
    decisionTimer: 0.08,
    commitmentTimer: 0,
    reactionDelayRemaining: 0,
    pendingThreat: null,
    lastThreatId: -1,
    orbitSign: 1,
    lastOrbitFlipTime: 0,
    recentTactics: [],
    preferredWaypoint: { x: spawnX, y: spawnY },
    lastFactors: {
      attackOpportunity: 0,
      escapeProbability: 0.5,
      distanceAdvantage: 0.5,
      venomAdvantage: 0,
      limbIntegrityAdvantage: 0,
      predictedInterception: 0,
      counterattackRisk: 0,
      boundaryRisk: 0,
      recoveryOpportunity: 0,
    },
    decisionsEvaluated: 0,
    evasionAttempts: 0,
  };
}

export function notifyBotTargetingIntent(
  world: NeurophageWorld,
  event: TargetingIntentEvent
): void {
  if (event.targetSide !== 'enemy' || !world.enemy.alive) {
    return;
  }
  event.acknowledgedByBot = true;
  const bot = world.bot;
  bot.pendingThreat = event;
  bot.lastThreatId = event.id;

  const baseDelay =
    NEUROPHAGE_CONFIG.botMinReactionDelay +
    nextRandom(world) *
      (NEUROPHAGE_CONFIG.botMaxReactionDelay - NEUROPHAGE_CONFIG.botMinReactionDelay);
  const poisonPenalty = world.enemy.venom.poisonActive
    ? 0.05 * world.enemy.venom.poisonIntensity
    : 0;
  const recoveryPenalty = world.enemy.attack.phase === 'recovering' ? 0.05 : 0;
  const distanceLeadBonus = clamp((event.distance - 70) / 300, 0, 0.035);
  bot.reactionDelayRemaining = clamp(
    baseDelay + poisonPenalty + recoveryPenalty - distanceLeadBonus,
    0.065,
    0.26
  );
}

function evaluateTacticalFactors(
  world: NeurophageWorld,
  botOrg: OrganismState,
  playerOrg: OrganismState,
  activeThreat: TargetingIntentEvent | null
): BotTacticalFactors {
  const dx = playerOrg.x - botOrg.x;
  const dy = playerOrg.y - botOrg.y;
  const dist = Math.hypot(dx, dy);
  const dirX = dist > 1e-4 ? dx / dist : 0;
  const dirY = dist > 1e-4 ? dy / dist : 1;

  const botBalance = computeLimbBalance(botOrg);
  const playerBalance = computeLimbBalance(playerOrg);
  const botLimbRatio = clamp(botBalance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1);
  const playerLimbRatio = clamp(playerBalance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1);
  const limbIntegrityAdvantage = clamp(botLimbRatio - playerLimbRatio, -1, 1);

  const venomAdvantage =
    (botOrg.venom.ready ? 0.55 : 0) -
    (playerOrg.venom.ready ? 0.42 : 0) +
    (playerOrg.venom.poisonActive ? 0.35 : 0) -
    (botOrg.venom.poisonActive ? 0.35 : 0);

  const playerRecovering = playerOrg.attack.phase === 'recovering' ? 1 : 0;
  const playerCommitted =
    playerOrg.attack.phase === 'committed' || playerOrg.attack.phase === 'active' ? 1 : 0;
  const playerPreparing = playerOrg.attack.phase === 'preparing' ? 1 : 0;
  const playerSpeed = Math.hypot(playerOrg.vx, playerOrg.vy);
  const playerSlowOrIdle = playerSpeed < 55 ? 1 : 0;

  const idealDist = NEUROPHAGE_CONFIG.botIdealCombatDistance;
  const distanceAdvantage = clamp(1 - Math.abs(dist - idealDist) / 145, 0, 1);

  const wallClearance = distanceToNearestWall(world, botOrg.x, botOrg.y);
  const boundaryRisk = clamp(1 - wallClearance / 78, 0, 1);

  const incomingSpeed = Math.max(0, dot2D(playerOrg.vx, playerOrg.vy, -dirX, -dirY));
  const playerAimErr = Math.abs(angleDiff(playerOrg.angle, Math.atan2(-dy, -dx)));
  const playerTelegraphThreat =
    (playerPreparing || playerCommitted) && dist < 170 && playerAimErr < 0.72 ? 0.52 : 0;

  const predictedInterception = clamp(
    (incomingSpeed / 220) * 0.45 +
      (activeThreat ? clamp(1 - activeThreat.estimatedImpactTime / 0.8, 0, 1) * 0.65 : 0) +
      playerTelegraphThreat,
    0,
    1
  );

  const escapeProbability = clamp(
    botLimbRatio * 0.62 +
      (1 - boundaryRisk) * 0.28 +
      (activeThreat ? clamp(activeThreat.estimatedImpactTime / 0.85, 0, 1) * 0.35 : 0.25) -
      (botOrg.venom.poisonActive ? 0.18 : 0),
    0.05,
    1
  );

  const maxStrikeDist = NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance;
  const inStrikeBand = dist <= maxStrikeDist * 1.04;
  const inSweetSpot = dist <= NEUROPHAGE_CONFIG.attackProfiles.pierce.maxTriggerDistance * 1.04;
  // Include 'preparing' so bot never zeroes out attackOpportunity mid-windup
  const botCanAttack =
    botOrg.attack.phase === 'idle' ||
    botOrg.attack.phase === 'orienting' ||
    botOrg.attack.phase === 'preparing';

  const attackOpportunity = botCanAttack
    ? clamp(
        (inSweetSpot
          ? 0.74
          : inStrikeBand
            ? 0.62
            : clamp(1 - (dist - maxStrikeDist) / 110, 0, 0.38)) +
          playerRecovering * 0.48 +
          (1 - playerLimbRatio) * 0.3 +
          (botOrg.venom.ready ? 0.24 : 0) +
          (playerOrg.vitality < 48 ? 0.22 : 0) +
          (playerSlowOrIdle && inStrikeBand ? 0.14 : 0) -
          (botOrg.venom.poisonActive ? 0.12 : 0),
        0,
        1
      )
    : 0;

  const counterattackRisk = clamp(
    (playerOrg.venom.ready ? 0.28 : 0.1) +
      (dist < 90 ? 0.26 : 0.06) +
      (playerLimbRatio > botLimbRatio ? 0.18 : 0) -
      playerRecovering * 0.5,
    0,
    1
  );

  const botSeveredCount = NEUROPHAGE_CONFIG.limbCount - countFunctionalLimbs(botOrg);
  const recoveryOpportunity = clamp(
    (botSeveredCount / NEUROPHAGE_CONFIG.limbCount) * 0.68 +
      (botOrg.venom.poisonActive ? 0.34 : 0) +
      (!botOrg.venom.ready && botOrg.venom.cooldownRemaining < 1.8 ? 0.18 : 0) -
      (playerOrg.vitality < 35 ? 0.45 : 0),
    0,
    1
  );

  return {
    attackOpportunity,
    escapeProbability,
    distanceAdvantage,
    venomAdvantage,
    limbIntegrityAdvantage,
    predictedInterception,
    counterattackRisk,
    boundaryRisk,
    recoveryOpportunity,
  };
}

function chooseBestLateralDirection(
  world: NeurophageWorld,
  botOrg: OrganismState,
  playerOrg: OrganismState,
  incomingAngle: number
): Vec2 {
  const perpAX = -Math.sin(incomingAngle);
  const perpAY = Math.cos(incomingAngle);
  const perpBX = -perpAX;
  const perpBY = -perpAY;

  // Blend lateral dodge slightly forward-flanking when healthy so bot stays in immediate riposte range
  const toPlayerX = playerOrg.x - botOrg.x;
  const toPlayerY = playerOrg.y - botOrg.y;
  const toPlayerDist = Math.hypot(toPlayerX, toPlayerY);
  const flankForward = botOrg.vitality > 42 && toPlayerDist > 76 ? 0.28 : -0.1;
  const fwdX = toPlayerDist > 1e-4 ? (toPlayerX / toPlayerDist) * flankForward : 0;
  const fwdY = toPlayerDist > 1e-4 ? (toPlayerY / toPlayerDist) * flankForward : 0;

  const step = 96;
  const dirAX = perpAX + fwdX;
  const dirAY = perpAY + fwdY;
  const lenA = Math.hypot(dirAX, dirAY) || 1;
  const dirBX = perpBX + fwdX;
  const dirBY = perpBY + fwdY;
  const lenB = Math.hypot(dirBX, dirBY) || 1;

  const candA = clampToArena(
    world,
    botOrg.x + (dirAX / lenA) * step,
    botOrg.y + (dirAY / lenA) * step,
    botOrg.bodyRadius * 1.3
  );
  const candB = clampToArena(
    world,
    botOrg.x + (dirBX / lenB) * step,
    botOrg.y + (dirBY / lenB) * step,
    botOrg.bodyRadius * 1.3
  );

  const wallA = distanceToNearestWall(world, candA.x, candA.y);
  const wallB = distanceToNearestWall(world, candB.x, candB.y);

  const velAlignA = dot2D(botOrg.vx, botOrg.vy, dirAX / lenA, dirAY / lenA) * 0.25;
  const velAlignB = dot2D(botOrg.vx, botOrg.vy, dirBX / lenB, dirBY / lenB) * 0.25;

  const balance = computeLimbBalance(botOrg);
  const skewBias = balance.balanceSkew * 14;

  const scoreA = wallA + velAlignA + skewBias;
  const scoreB = wallB + velAlignB - skewBias;

  return scoreA >= scoreB ? candA : candB;
}

function repetitionPenalty(recent: readonly BotTactic[], candidate: BotTactic, scale = 0.08): number {
  let count = 0;
  for (let i = 0; i < recent.length; i += 1) {
    if (recent[i] === candidate) {
      count += 1;
    }
  }
  return count * scale;
}

function chooseBotTactic(
  world: NeurophageWorld,
  botOrg: OrganismState,
  playerOrg: OrganismState,
  factors: BotTacticalFactors,
  threat: TargetingIntentEvent | null
): BotTactic {
  const dx = playerOrg.x - botOrg.x;
  const dy = playerOrg.y - botOrg.y;
  const dist = Math.hypot(dx, dy);
  const bot = world.bot;
  const playerRecovering = playerOrg.attack.phase === 'recovering';
  const playerAttackingNow =
    playerOrg.attack.phase === 'preparing' ||
    playerOrg.attack.phase === 'committed' ||
    playerOrg.attack.phase === 'active';
  const underThreat = threat !== null || factors.predictedInterception > 0.52;
  const openingProbePhase = world.time < 0.45 && !underThreat;
  const alreadyOrientingStrike =
    botOrg.attack.phase === 'orienting' && dist <= NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance + 36;
  const inStrikeBand = dist <= NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance * 1.04;

  const noise = () => (nextRandom(world) - 0.5) * NEUROPHAGE_CONFIG.botImperfectionAmplitude;

  const scores: Record<BotTactic, number> = {
    evade_lateral:
      (underThreat ? 0.62 + factors.escapeProbability * 0.42 : 0.08) +
      (threat && threat.estimatedImpactTime < 0.65 ? 0.3 : 0) +
      (playerAttackingNow && dist < 155 ? 0.28 : 0) +
      (threat && threat.attackerVenomReady ? 0.16 : 0) -
      factors.boundaryRisk * 0.14 -
      repetitionPenalty(bot.recentTactics, 'evade_lateral', 0.07) +
      noise(),

    retreat:
      factors.recoveryOpportunity * 0.58 +
      (underThreat && dist > 105 ? 0.32 : 0.04) +
      (botOrg.venom.poisonActive && !inStrikeBand ? 0.22 : 0) -
      factors.boundaryRisk * 0.45 -
      repetitionPenalty(bot.recentTactics, 'retreat', 0.09) +
      noise(),

    circle:
      0.22 +
      (openingProbePhase ? 0.2 : 0) +
      factors.distanceAdvantage * 0.18 +
      (botOrg.attack.phase === 'recovering' ? 0.38 : 0) +
      (!botOrg.venom.ready && playerOrg.venom.ready ? 0.18 : 0) -
      repetitionPenalty(bot.recentTactics, 'circle', 0.1) +
      noise(),

    close_in:
      (dist > 142 ? 0.68 : dist > 112 ? 0.42 : 0.16) +
      Math.max(0, factors.limbIntegrityAdvantage) * 0.28 +
      Math.max(0, factors.venomAdvantage) * 0.22 +
      (playerOrg.venom.poisonActive ? 0.22 : 0) +
      (playerRecovering && !inStrikeBand ? 0.36 : 0) -
      (openingProbePhase ? 0.15 : 0) -
      factors.counterattackRisk * 0.16 -
      repetitionPenalty(bot.recentTactics, 'close_in', 0.06) +
      noise(),

    counterattack:
      (openingProbePhase ? 0.12 : factors.attackOpportunity * 1.18) +
      (playerRecovering ? 0.52 : 0) +
      (alreadyOrientingStrike ? 0.36 : 0) +
      (underThreat && dist < 88 && botOrg.venom.ready ? 0.34 : 0) +
      Math.max(0, factors.limbIntegrityAdvantage) * 0.2 +
      (playerOrg.venom.poisonActive && inStrikeBand ? 0.22 : 0) -
      factors.counterattackRisk * 0.18 -
      (botOrg.attack.phase === 'recovering' ? 0.9 : 0) -
      repetitionPenalty(bot.recentTactics, 'counterattack', 0.035) +
      noise(),

    bait:
      (dist >= 122 && dist <= 190 && !underThreat && !botOrg.venom.ready ? 0.32 : 0.08) +
      (playerOrg.venom.ready && !botOrg.venom.ready ? 0.24 : 0) +
      (1 - factors.boundaryRisk) * 0.12 -
      repetitionPenalty(bot.recentTactics, 'bait', 0.1) +
      noise(),

    feint_shift:
      (underThreat ? 0.28 : 0.16) +
      (botOrg.attack.phase === 'recovering' ? 0.26 : 0) +
      factors.escapeProbability * 0.16 -
      factors.boundaryRisk * 0.18 -
      repetitionPenalty(bot.recentTactics, 'feint_shift', 0.09) +
      noise(),

    trade_position:
      (factors.boundaryRisk > 0.58 && botOrg.vitality > 38 ? 0.62 : 0.04) +
      (underThreat && factors.escapeProbability < 0.35 && botOrg.vitality > 34 ? 0.34 : 0) -
      repetitionPenalty(bot.recentTactics, 'trade_position', 0.1) +
      noise(),

    hold:
      (dist > 170 && factors.recoveryOpportunity > 0.55 ? 0.28 : 0.04) +
      (countFunctionalLimbs(botOrg) <= 2 && !underThreat ? 0.24 : 0) -
      (underThreat ? 0.45 : 0) -
      repetitionPenalty(bot.recentTactics, 'hold', 0.1) +
      noise(),
  };

  let bestTactic: BotTactic = 'close_in';
  let bestScore = -Infinity;
  const tacticKeys: readonly BotTactic[] = [
    'counterattack',
    'evade_lateral',
    'close_in',
    'retreat',
    'circle',
    'feint_shift',
    'bait',
    'trade_position',
    'hold',
  ];

  for (let i = 0; i < tacticKeys.length; i += 1) {
    const key = tacticKeys[i];
    if (scores[key] > bestScore) {
      bestScore = scores[key];
      bestTactic = key;
    }
  }

  return bestTactic;
}

function executeBotTactic(
  world: NeurophageWorld,
  botOrg: OrganismState,
  playerOrg: OrganismState,
  tactic: BotTactic,
  threat: TargetingIntentEvent | null
): void {
  const bot = world.bot;
  const dx = playerOrg.x - botOrg.x;
  const dy = playerOrg.y - botOrg.y;
  const dist = Math.hypot(dx, dy);
  const toPlayerAngle = Math.atan2(dy, dx);
  const toPlayerX = dist > 1e-4 ? dx / dist : 0;
  const toPlayerY = dist > 1e-4 ? dy / dist : 1;

  const centerX = world.arenaWidth * 0.5;
  const centerY = world.arenaHeight * 0.5;

  if (tactic === 'counterattack') {
    setAttackIntent(botOrg, playerOrg);
    bot.preferredWaypoint = { x: playerOrg.x, y: playerOrg.y };
    return;
  }

  if (tactic === 'evade_lateral') {
    const incomingAngle = threat ? threat.incomingAngle : Math.atan2(-dy, -dx);
    const target = chooseBestLateralDirection(world, botOrg, playerOrg, incomingAngle);
    bot.preferredWaypoint = target;
    bot.evasionAttempts += 1;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'retreat') {
    const awayX = -toPlayerX;
    const awayY = -toPlayerY;
    const centerPullX = (centerX - botOrg.x) * 0.006;
    const centerPullY = (centerY - botOrg.y) * 0.006;
    const blendX = awayX + centerPullX;
    const blendY = awayY + centerPullY;
    const blendLen = Math.hypot(blendX, blendY);
    const dirX = blendLen > 1e-4 ? blendX / blendLen : awayX;
    const dirY = blendLen > 1e-4 ? blendY / blendLen : awayY;
    const target = clampToArena(
      world,
      botOrg.x + dirX * 116,
      botOrg.y + dirY * 116,
      botOrg.bodyRadius * 1.4
    );
    bot.preferredWaypoint = target;
    if (threat) {
      bot.evasionAttempts += 1;
    }
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'circle' || tactic === 'feint_shift') {
    if (tactic === 'feint_shift' || world.time - bot.lastOrbitFlipTime > 1.8) {
      bot.orbitSign = bot.orbitSign === 1 ? -1 : 1;
      bot.lastOrbitFlipTime = world.time;
    }
    const desiredRadius = clamp(
      NEUROPHAGE_CONFIG.botIdealCombatDistance + (botOrg.venom.ready ? -16 : 14),
      78,
      136
    );
    const tangentAngle = toPlayerAngle + Math.PI + bot.orbitSign * 0.78;
    const predictedPlayerX = playerOrg.x + playerOrg.vx * 0.2;
    const predictedPlayerY = playerOrg.y + playerOrg.vy * 0.2;
    const target = clampToArena(
      world,
      predictedPlayerX + Math.cos(tangentAngle) * desiredRadius,
      predictedPlayerY + Math.sin(tangentAngle) * desiredRadius,
      botOrg.bodyRadius * 1.4
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'bait') {
    const baitDist = NEUROPHAGE_CONFIG.botBaitDistance;
    const awayAngle = toPlayerAngle + Math.PI + bot.orbitSign * 0.28;
    const target = clampToArena(
      world,
      playerOrg.x + Math.cos(awayAngle) * baitDist,
      playerOrg.y + Math.sin(awayAngle) * baitDist,
      botOrg.bodyRadius * 1.4
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'close_in') {
    // Predictive velocity interception aimed at player's weaker/damaged flank
    const playerBalance = computeLimbBalance(playerOrg);
    const flankBias = playerBalance.balanceSkew >= 0 ? -0.36 : 0.36;
    const approachAngle = toPlayerAngle + Math.PI + flankBias;
    const leadTime = clamp(dist / 320, 0.08, 0.34);
    const predictedX = playerOrg.x + playerOrg.vx * leadTime;
    const predictedY = playerOrg.y + playerOrg.vy * leadTime;
    const target = clampToArena(
      world,
      predictedX + Math.cos(approachAngle) * 58,
      predictedY + Math.sin(approachAngle) * 58,
      botOrg.bodyRadius * 1.2
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'trade_position') {
    const target = clampToArena(
      world,
      centerX + (nextRandom(world) - 0.5) * 48,
      centerY + (nextRandom(world) - 0.5) * 48,
      botOrg.bodyRadius * 1.2
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  botOrg.intent = { kind: 'idle' };
}

export function stepBotIntelligence(world: NeurophageWorld, dt: number): void {
  const botOrg = world.enemy;
  const playerOrg = world.player;
  const bot = world.bot;

  if (!botOrg.alive || !playerOrg.alive || world.phase !== 'playing') {
    return;
  }

  if (botOrg.attack.phase === 'committed' || botOrg.attack.phase === 'active') {
    return;
  }

  bot.decisionTimer = Math.max(0, bot.decisionTimer - dt);
  bot.commitmentTimer = Math.max(0, bot.commitmentTimer - dt);

  let threatReadyToAct = false;
  if (bot.pendingThreat !== null) {
    if (world.time - bot.pendingThreat.timestamp > 1.25) {
      bot.pendingThreat = null;
      bot.reactionDelayRemaining = 0;
    } else if (bot.reactionDelayRemaining > 0) {
      bot.reactionDelayRemaining = Math.max(0, bot.reactionDelayRemaining - dt);
      if (bot.reactionDelayRemaining <= 0) {
        threatReadyToAct = true;
      }
    } else {
      threatReadyToAct = true;
    }
  }

  // Never self-cancel a windup ('preparing') unless dodging an urgent faster incoming strike early
  if (botOrg.attack.phase === 'preparing') {
    const canReflexAbort =
      threatReadyToAct &&
      botOrg.attack.phaseTimer < botOrg.attack.prepDuration * 0.52 &&
      (playerOrg.attack.phase === 'committed' || playerOrg.attack.phase === 'active');
    if (!canReflexAbort) {
      return;
    }
  }

  // Instant riposte wake-up: if player whiffs/recovers and bot is ready to strike, react immediately
  const instantPunishWindow =
    playerOrg.attack.phase === 'recovering' &&
    botOrg.attack.phase === 'idle' &&
    bot.currentTactic !== 'counterattack';

  if (!threatReadyToAct && !instantPunishWindow && (bot.decisionTimer > 0 || bot.commitmentTimer > 0)) {
    return;
  }

  const activeThreat = threatReadyToAct ? bot.pendingThreat : null;
  const factors = evaluateTacticalFactors(world, botOrg, playerOrg, activeThreat);
  bot.lastFactors = factors;
  bot.decisionsEvaluated += 1;

  const chosen = chooseBotTactic(world, botOrg, playerOrg, factors, activeThreat);
  bot.currentTactic = chosen;
  bot.recentTactics.push(chosen);
  if (bot.recentTactics.length > 5) {
    bot.recentTactics.shift();
  }

  executeBotTactic(world, botOrg, playerOrg, chosen, activeThreat);

  if (threatReadyToAct) {
    bot.pendingThreat = null;
  }

  bot.decisionTimer = NEUROPHAGE_CONFIG.botDecisionInterval;
  bot.commitmentTimer =
    chosen === 'counterattack'
      ? NEUROPHAGE_CONFIG.botMaxCommitment * 1.15
      : NEUROPHAGE_CONFIG.botMinCommitment +
        nextRandom(world) *
          (NEUROPHAGE_CONFIG.botMaxCommitment - NEUROPHAGE_CONFIG.botMinCommitment);
}
