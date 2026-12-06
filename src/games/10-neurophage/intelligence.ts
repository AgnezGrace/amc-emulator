import { NEUROPHAGE_CONFIG } from './config';
import {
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
    currentTactic: 'circle',
    decisionTimer: 0.12,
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
  const poisonPenalty = world.enemy.venom.poisonActive ? 0.055 * world.enemy.venom.poisonIntensity : 0;
  const recoveryPenalty = world.enemy.attack.phase === 'recovering' ? 0.06 : 0;
  const distanceLeadBonus = clamp((event.distance - 70) / 300, 0, 0.04);
  bot.reactionDelayRemaining = clamp(baseDelay + poisonPenalty + recoveryPenalty - distanceLeadBonus, 0.08, 0.34);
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
    (playerOrg.venom.ready ? 0.45 : 0) +
    (playerOrg.venom.poisonActive ? 0.35 : 0) -
    (botOrg.venom.poisonActive ? 0.4 : 0);

  const playerRecovering = playerOrg.attack.phase === 'recovering' ? 1 : 0;
  const playerCommitted =
    playerOrg.attack.phase === 'committed' || playerOrg.attack.phase === 'active' ? 1 : 0;
  const playerPreparing = playerOrg.attack.phase === 'preparing' ? 1 : 0;

  const idealDist = NEUROPHAGE_CONFIG.botIdealCombatDistance;
  const distanceAdvantage = clamp(1 - Math.abs(dist - idealDist) / 145, 0, 1);

  const wallClearance = distanceToNearestWall(world, botOrg.x, botOrg.y);
  const boundaryRisk = clamp(1 - wallClearance / 86, 0, 1);

  const incomingSpeed = Math.max(0, dot2D(playerOrg.vx, playerOrg.vy, -dirX, -dirY));
  const predictedInterception = clamp(
    (incomingSpeed / 170) * 0.55 +
      (activeThreat ? clamp(1 - activeThreat.estimatedImpactTime / 0.85, 0, 1) * 0.65 : 0) +
      (playerPreparing || playerCommitted ? 0.4 : 0),
    0,
    1
  );

  const escapeProbability = clamp(
    botLimbRatio * 0.62 +
      (1 - boundaryRisk) * 0.28 +
      (activeThreat ? clamp(activeThreat.estimatedImpactTime / 0.9, 0, 1) * 0.35 : 0.25) -
      (botOrg.venom.poisonActive ? 0.2 : 0),
    0.05,
    1
  );

  const inStrikeBand = dist <= NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance * 0.96;
  const botCanAttack = botOrg.attack.phase === 'idle' || botOrg.attack.phase === 'orienting';
  const attackOpportunity = botCanAttack
    ? clamp(
        (inStrikeBand ? 0.56 : clamp(1 - (dist - 140) / 140, 0, 0.36)) +
          playerRecovering * 0.42 +
          (1 - playerLimbRatio) * 0.28 +
          (botOrg.venom.ready ? 0.22 : 0) +
          (playerOrg.vitality < 40 ? 0.2 : 0) -
          (botOrg.venom.poisonActive ? 0.16 : 0),
        0,
        1
      )
    : 0;

  const counterattackRisk = clamp(
    (playerOrg.venom.ready ? 0.34 : 0.14) +
      (dist < 95 ? 0.32 : 0.08) +
      (playerLimbRatio > botLimbRatio ? 0.22 : 0) -
      playerRecovering * 0.45,
    0,
    1
  );

  const botSeveredCount = NEUROPHAGE_CONFIG.limbCount - countFunctionalLimbs(botOrg);
  const recoveryOpportunity = clamp(
    (botSeveredCount / NEUROPHAGE_CONFIG.limbCount) * 0.72 +
      (botOrg.venom.poisonActive ? 0.38 : 0) +
      (!botOrg.venom.ready && botOrg.venom.cooldownRemaining < 2.2 ? 0.25 : 0) -
      (playerOrg.vitality < 28 ? 0.4 : 0),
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
  incomingAngle: number
): Vec2 {
  const perpAX = -Math.sin(incomingAngle);
  const perpAY = Math.cos(incomingAngle);
  const perpBX = -perpAX;
  const perpBY = -perpAY;

  const step = 92;
  const candA = clampToArena(world, botOrg.x + perpAX * step, botOrg.y + perpAY * step, botOrg.bodyRadius);
  const candB = clampToArena(world, botOrg.x + perpBX * step, botOrg.y + perpBY * step, botOrg.bodyRadius);

  const wallA = distanceToNearestWall(world, candA.x, candA.y);
  const wallB = distanceToNearestWall(world, candB.x, candB.y);

  const velAlignA = dot2D(botOrg.vx, botOrg.vy, perpAX, perpAY) * 0.28;
  const velAlignB = dot2D(botOrg.vx, botOrg.vy, perpBX, perpBY) * 0.28;

  const balance = computeLimbBalance(botOrg);
  const skewBias = balance.balanceSkew * 14;

  const scoreA = wallA + velAlignA + skewBias;
  const scoreB = wallB + velAlignB - skewBias;

  if (scoreA >= scoreB) {
    return candA;
  }
  return candB;
}

function repetitionPenalty(recent: readonly BotTactic[], candidate: BotTactic): number {
  let count = 0;
  for (let i = 0; i < recent.length; i += 1) {
    if (recent[i] === candidate) {
      count += 1;
    }
  }
  return count * 0.085;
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
  const underThreat = threat !== null || factors.predictedInterception > 0.56;
  const playerRecovering = playerOrg.attack.phase === 'recovering';
  const openingProbePhase = world.time < 2.6 && !underThreat;

  const noise = () => (nextRandom(world) - 0.5) * NEUROPHAGE_CONFIG.botImperfectionAmplitude;

  const scores: Record<BotTactic, number> = {
    evade_lateral:
      (underThreat ? 0.58 + factors.escapeProbability * 0.45 : 0.14) +
      (threat && threat.estimatedImpactTime < 0.72 ? 0.28 : 0) +
      (threat && threat.attackerVenomReady ? 0.18 : 0) -
      factors.boundaryRisk * 0.12 -
      repetitionPenalty(bot.recentTactics, 'evade_lateral') +
      noise(),

    retreat:
      factors.recoveryOpportunity * 0.62 +
      (underThreat && dist > 92 ? 0.44 : 0.08) +
      (botOrg.venom.poisonActive ? 0.26 : 0) -
      factors.boundaryRisk * 0.42 -
      repetitionPenalty(bot.recentTactics, 'retreat') +
      noise(),

    circle:
      0.38 +
      (openingProbePhase ? 0.24 : 0) +
      factors.distanceAdvantage * 0.3 +
      (1 - factors.boundaryRisk) * 0.14 +
      (underThreat ? 0.1 : 0) -
      repetitionPenalty(bot.recentTactics, 'circle') +
      noise(),

    close_in:
      (dist > 130 ? 0.42 : 0.14) +
      Math.max(0, factors.limbIntegrityAdvantage) * 0.34 +
      Math.max(0, factors.venomAdvantage) * 0.24 +
      (playerOrg.venom.poisonActive ? 0.22 : 0) +
      (playerRecovering ? 0.25 : 0) -
      (openingProbePhase ? 0.26 : 0) -
      factors.counterattackRisk * 0.28 -
      repetitionPenalty(bot.recentTactics, 'close_in') +
      noise(),

    counterattack:
      (openingProbePhase ? 0.05 : factors.attackOpportunity * 0.84) +
      (playerRecovering ? 0.36 : 0) +
      (underThreat && dist < 86 && botOrg.venom.ready ? 0.26 : 0) +
      Math.max(0, factors.limbIntegrityAdvantage) * 0.2 -
      factors.counterattackRisk * 0.28 -
      repetitionPenalty(bot.recentTactics, 'counterattack') +
      noise(),

    bait:
      (dist >= 115 && dist <= 195 && !underThreat ? 0.5 + (openingProbePhase ? 0.18 : 0) : 0.12) +
      (playerOrg.venom.ready && !botOrg.venom.ready ? 0.26 : 0) +
      (1 - factors.boundaryRisk) * 0.16 -
      repetitionPenalty(bot.recentTactics, 'bait') +
      noise(),

    feint_shift:
      (underThreat ? 0.34 : 0.24) +
      factors.escapeProbability * 0.22 -
      factors.boundaryRisk * 0.18 -
      repetitionPenalty(bot.recentTactics, 'feint_shift') +
      noise(),

    trade_position:
      (factors.boundaryRisk > 0.52 && botOrg.vitality > 42 ? 0.56 : 0.06) +
      (underThreat && factors.escapeProbability < 0.35 && botOrg.vitality > 36 ? 0.38 : 0) -
      repetitionPenalty(bot.recentTactics, 'trade_position') +
      noise(),

    hold:
      (dist > 155 && factors.recoveryOpportunity > 0.4 ? 0.36 : 0.1) +
      (countFunctionalLimbs(botOrg) <= 2 && !underThreat ? 0.28 : 0) -
      (underThreat ? 0.4 : 0) -
      repetitionPenalty(bot.recentTactics, 'hold') +
      noise(),
  };

  let bestTactic: BotTactic = 'circle';
  let bestScore = -Infinity;
  const tacticKeys: readonly BotTactic[] = [
    'evade_lateral',
    'retreat',
    'circle',
    'close_in',
    'counterattack',
    'bait',
    'feint_shift',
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
    const target = chooseBestLateralDirection(world, botOrg, incomingAngle);
    bot.preferredWaypoint = target;
    bot.evasionAttempts += 1;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'retreat') {
    const awayX = -toPlayerX;
    const awayY = -toPlayerY;
    const centerPullX = (centerX - botOrg.x) * 0.005;
    const centerPullY = (centerY - botOrg.y) * 0.005;
    const blendX = awayX + centerPullX;
    const blendY = awayY + centerPullY;
    const blendLen = Math.hypot(blendX, blendY);
    const dirX = blendLen > 1e-4 ? blendX / blendLen : awayX;
    const dirY = blendLen > 1e-4 ? blendY / blendLen : awayY;
    const target = clampToArena(
      world,
      botOrg.x + dirX * 112,
      botOrg.y + dirY * 112,
      botOrg.bodyRadius * 1.1
    );
    bot.preferredWaypoint = target;
    if (threat) {
      bot.evasionAttempts += 1;
    }
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'circle' || tactic === 'feint_shift') {
    if (tactic === 'feint_shift' || world.time - bot.lastOrbitFlipTime > 2.4) {
      bot.orbitSign = bot.orbitSign === 1 ? -1 : 1;
      bot.lastOrbitFlipTime = world.time;
    }
    const desiredRadius = clamp(
      NEUROPHAGE_CONFIG.botIdealCombatDistance + (botOrg.venom.ready ? -14 : 20),
      84,
      148
    );
    const tangentAngle = toPlayerAngle + Math.PI + bot.orbitSign * 0.72;
    const predictedPlayerX = playerOrg.x + playerOrg.vx * 0.22;
    const predictedPlayerY = playerOrg.y + playerOrg.vy * 0.22;
    const target = clampToArena(
      world,
      predictedPlayerX + Math.cos(tangentAngle) * desiredRadius,
      predictedPlayerY + Math.sin(tangentAngle) * desiredRadius,
      botOrg.bodyRadius * 1.15
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'bait') {
    const baitDist = NEUROPHAGE_CONFIG.botBaitDistance;
    const awayAngle = toPlayerAngle + Math.PI + bot.orbitSign * 0.26;
    const target = clampToArena(
      world,
      playerOrg.x + Math.cos(awayAngle) * baitDist,
      playerOrg.y + Math.sin(awayAngle) * baitDist,
      botOrg.bodyRadius * 1.2
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'close_in') {
    const playerBalance = computeLimbBalance(playerOrg);
    const flankBias = playerBalance.balanceSkew >= 0 ? -0.42 : 0.42;
    const approachAngle = toPlayerAngle + Math.PI + flankBias;
    const predictedX = playerOrg.x + playerOrg.vx * 0.24;
    const predictedY = playerOrg.y + playerOrg.vy * 0.24;
    const target = clampToArena(
      world,
      predictedX + Math.cos(approachAngle) * 76,
      predictedY + Math.sin(approachAngle) * 76,
      botOrg.bodyRadius
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'trade_position') {
    const target = clampToArena(
      world,
      centerX + (nextRandom(world) - 0.5) * 44,
      centerY + (nextRandom(world) - 0.5) * 44,
      botOrg.bodyRadius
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

  if (!threatReadyToAct && (bot.decisionTimer > 0 || bot.commitmentTimer > 0)) {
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
    NEUROPHAGE_CONFIG.botMinCommitment +
    nextRandom(world) *
      (NEUROPHAGE_CONFIG.botMaxCommitment - NEUROPHAGE_CONFIG.botMinCommitment);
}
