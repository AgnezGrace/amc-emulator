import {
  DEFAULT_TRAINED_WEIGHTS,
  NEUROPHAGE_TACTICS,
  PLANNER_PRIORS_LEN,
  PLANNER_SCORES_LEN,
  PLANNER_STATE_LEN,
  PLANNER_TACTIC_COUNT,
  PLANNER_WALLS_LEN,
  PLANNER_WEIGHTS_LEN,
  PLAYER_MODES,
  evaluateNeurophageRollouts,
  getCortexPlannerRuntime,
  packWallsBuffer,
} from '../../core/cortexPlanner';
import type { CortexStrategy } from '../../core/cortex';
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
import {
  computeNavWaypointInto,
  computePathDistance,
  findMazeEscapePoint,
  findMazeJunctionPoint,
  hasLineOfSight,
  projectToFreePoint,
  sampleOpenness,
} from './labyrinth';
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

const STATE_BUF = new Float32Array(PLANNER_STATE_LEN);
const PRIORS_BUF = new Float32Array(PLANNER_PRIORS_LEN);
const WEIGHTS_BUF = new Float32Array(PLANNER_WEIGHTS_LEN);
const WALLS_BUF = new Float32Array(PLANNER_WALLS_LEN);
const SCORES_BUF = new Float32Array(PLANNER_SCORES_LEN);
const PATH_DIR_SCRATCH: Vec2 = { x: 0, y: 0 };
WEIGHTS_BUF.set(DEFAULT_TRAINED_WEIGHTS);

const CORTEX_STRATEGIES: readonly CortexStrategy[] = [
  {
    id: 'counterattack',
    counters: { rush: 0.72, evade_left: 0.48, evade_right: 0.48, retreat: 0.35, bait: 0.65, strike: 0.60 },
  },
  {
    id: 'evade_lateral',
    counters: { rush: 0.66, evade_left: 0.45, evade_right: 0.45, retreat: 0.25, bait: 0.42, strike: 0.88 },
  },
  {
    id: 'close_in',
    counters: { rush: 0.50, evade_left: 0.78, evade_right: 0.78, retreat: 0.88, bait: 0.74, strike: 0.35 },
  },
  {
    id: 'retreat',
    counters: { rush: 0.62, evade_left: 0.35, evade_right: 0.35, retreat: 0.30, bait: 0.45, strike: 0.76 },
  },
  {
    id: 'circle',
    counters: { rush: 0.68, evade_left: 0.66, evade_right: 0.66, retreat: 0.40, bait: 0.58, strike: 0.64 },
  },
  {
    id: 'feint_shift',
    counters: { rush: 0.62, evade_left: 0.80, evade_right: 0.80, retreat: 0.52, bait: 0.78, strike: 0.58 },
  },
  {
    id: 'bait',
    counters: { rush: 0.76, evade_left: 0.50, evade_right: 0.50, retreat: 0.25, bait: 0.40, strike: 0.70 },
  },
  {
    id: 'trade_position',
    counters: { rush: 0.55, evade_left: 0.52, evade_right: 0.52, retreat: 0.45, bait: 0.50, strike: 0.60 },
  },
  {
    id: 'hold',
    counters: { rush: 0.25, evade_left: 0.30, evade_right: 0.30, retreat: 0.55, bait: 0.50, strike: 0.20 },
  },
];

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
      hasLineOfSight: false,
      openness: 0.5,
      playerTrapped: 0,
    },
    decisionsEvaluated: 0,
    evasionAttempts: 0,
    lastCue: 'mid_neutral',
    lastObservedAction: undefined,
    lastActionObserveTime: -1,
    evalStartTime: 0,
    evalStartBotVitality: 1,
    evalStartPlayerVitality: 1,
    evalStartDist: 200,
    lastThreatLevel: 0.12,
    lastPlannerRuntime: getCortexPlannerRuntime(true),
    lastOptimalAngle: Math.PI * 0.5,
    lastRolloutBestTactic: 'close_in',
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
  const reactionScale = world.cortex.isEnabled()
    ? world.cortex.getAdaptationProfile().reactionScale
    : 1;
  const poisonPenalty = world.enemy.venom.poisonActive
    ? 0.05 * world.enemy.venom.poisonIntensity
    : 0;
  const recoveryPenalty = world.enemy.attack.phase === 'recovering' ? 0.05 : 0;
  const distanceLeadBonus = clamp((event.distance - 70) / 300, 0, 0.035);
  bot.reactionDelayRemaining = clamp(
    baseDelay * reactionScale + poisonPenalty + recoveryPenalty - distanceLeadBonus,
    0.06,
    0.25
  );
}

function mapAttackPhaseToInt(phase: OrganismState['attack']['phase']): number {
  switch (phase) {
    case 'orienting':
      return 1;
    case 'preparing':
      return 2;
    case 'committed':
    case 'active':
      return 3;
    case 'recovering':
      return 4;
    default:
      return 0;
  }
}

function classifyCue(
  playerOrg: OrganismState,
  dist: number,
  los: boolean,
  threat: TargetingIntentEvent | null
): string {
  const rangeBand = !los && dist < 190 ? 'cover' : dist < 76 ? 'close' : dist < 132 ? 'mid' : 'far';
  const threatTag =
    threat !== null ||
    playerOrg.attack.phase === 'preparing' ||
    playerOrg.attack.phase === 'committed' ||
    playerOrg.attack.phase === 'active'
      ? 'alert'
      : playerOrg.attack.phase === 'recovering'
        ? 'rec'
        : 'neutral';
  return `${rangeBand}_${threatTag}`;
}

function classifyPlayerAction(
  world: NeurophageWorld,
  botOrg: OrganismState,
  playerOrg: OrganismState,
  dist: number,
  los: boolean,
  threat: TargetingIntentEvent | null
): string {
  if (
    threat !== null ||
    playerOrg.attack.phase === 'preparing' ||
    playerOrg.attack.phase === 'committed' ||
    playerOrg.attack.phase === 'active'
  ) {
    return 'strike';
  }

  let ux = 0;
  let uy = 1;
  if (!los && world.walls.length > 0) {
    const wp = computeNavWaypointInto(
      world,
      playerOrg.x,
      playerOrg.y,
      botOrg.x,
      botOrg.y,
      playerOrg.bodyRadius,
      'bot',
      PATH_DIR_SCRATCH
    );
    const pdx = wp.x - playerOrg.x;
    const pdy = wp.y - playerOrg.y;
    const plen = Math.hypot(pdx, pdy);
    if (plen > 1e-4) {
      ux = -pdx / plen;
      uy = -pdy / plen;
    }
  } else if (dist > 1e-4) {
    ux = (playerOrg.x - botOrg.x) / dist;
    uy = (playerOrg.y - botOrg.y) / dist;
  }

  const towardBot = -(playerOrg.vx * ux + playerOrg.vy * uy);
  const lateral = playerOrg.vx * -uy + playerOrg.vy * ux;
  if (towardBot > 72) return 'rush';
  if (towardBot < -72) return 'retreat';
  if (Math.abs(lateral) > 58) return lateral >= 0 ? 'evade_right' : 'evade_left';
  return 'bait';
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
  const los = hasLineOfSight(world, botOrg.x, botOrg.y, playerOrg.x, playerOrg.y, 2.5);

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
  const playerSlowOrIdle = playerSpeed < 68 ? 1 : 0;

  const idealDist = NEUROPHAGE_CONFIG.botIdealCombatDistance;
  const distanceAdvantage = clamp(1 - Math.abs(dist - idealDist) / 118, 0, 1);

  const wallClearance = distanceToNearestWall(world, botOrg.x, botOrg.y);
  const botOpenness = world.walls.length > 0 ? sampleOpenness(world.nav, botOrg.x, botOrg.y) : 1;
  const playerOpenness = world.walls.length > 0 ? sampleOpenness(world.nav, playerOrg.x, playerOrg.y) : 1;
  const wallRiskSpan = world.walls.length > 0 ? 24 : 48;
  const wallRisk = clamp(1 - wallClearance / wallRiskSpan, 0, 1);
  const corridorTrapRisk = world.walls.length > 0 ? clamp((0.52 - botOpenness) / 0.42, 0, 1) : 0;
  const boundaryRisk = clamp(wallRisk * 0.65 + corridorTrapRisk * 0.55, 0, 1);
  const playerTrapped =
    world.walls.length > 0
      ? clamp((0.56 - playerOpenness) / 0.42, 0, 1) * clamp(1 - dist / 210, 0, 1)
      : clamp(1 - distanceToNearestWall(world, playerOrg.x, playerOrg.y) / 52, 0, 1) *
        clamp(1 - dist / 180, 0, 1);

  const incomingSpeed = Math.max(0, dot2D(playerOrg.vx, playerOrg.vy, -dirX, -dirY));
  const playerAimErr = Math.abs(angleDiff(playerOrg.angle, Math.atan2(-dy, -dx)));
  const playerTelegraphThreat =
    los && (playerPreparing || playerCommitted) && dist < 138 && playerAimErr < 0.72 ? 0.55 : 0;

  const predictedInterception = clamp(
    (incomingSpeed / 295) * (los ? 0.45 : 0.2) +
      (activeThreat ? clamp(1 - activeThreat.estimatedImpactTime / 0.8, 0, 1) * (los ? 0.65 : 0.32) : 0) +
      playerTelegraphThreat,
    0,
    1
  );

  const escapeProbability = clamp(
    botLimbRatio * 0.56 +
      (1 - boundaryRisk) * 0.24 +
      botOpenness * 0.16 +
      (activeThreat ? clamp(activeThreat.estimatedImpactTime / 0.85, 0, 1) * 0.32 : 0.22) -
      (botOrg.venom.poisonActive ? 0.18 : 0),
    0.05,
    1
  );

  const maxStrikeDist = NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance;
  const inStrikeBand = los && dist <= maxStrikeDist * 1.04;
  const inSweetSpot = los && dist <= NEUROPHAGE_CONFIG.attackProfiles.pierce.maxTriggerDistance * 1.04;
  // Include 'preparing' so bot never zeroes out attackOpportunity mid-windup
  const botCanAttack =
    botOrg.attack.phase === 'idle' ||
    botOrg.attack.phase === 'orienting' ||
    botOrg.attack.phase === 'preparing';

  const attackOpportunity = botCanAttack
    ? los
      ? clamp(
          (inSweetSpot
            ? 0.74
            : inStrikeBand
              ? 0.62
              : clamp(1 - (dist - maxStrikeDist) / 92, 0, 0.38)) +
            playerRecovering * 0.48 +
            (1 - playerLimbRatio) * 0.3 +
            playerTrapped * 0.22 +
            (botOrg.venom.ready ? 0.24 : 0) +
            (playerOrg.vitality < 48 ? 0.22 : 0) +
            (playerSlowOrIdle && inStrikeBand ? 0.14 : 0) -
            (botOrg.venom.poisonActive ? 0.12 : 0),
          0,
          1
        )
      : clamp(0.14 - dist / 1400 + playerTrapped * 0.12, 0, 0.22)
    : 0;

  const counterattackRisk = clamp(
    (los ? 1 : 0.35) *
      ((playerOrg.venom.ready ? 0.28 : 0.1) +
        (dist < 72 ? 0.26 : 0.06) +
        (playerLimbRatio > botLimbRatio ? 0.18 : 0) -
        playerRecovering * 0.5),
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
    hasLineOfSight: los,
    openness: botOpenness,
    playerTrapped,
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

  // Blend lateral dodge slightly forward-flanking when healthy so bot stays in riposte range
  const toPlayerX = playerOrg.x - botOrg.x;
  const toPlayerY = playerOrg.y - botOrg.y;
  const toPlayerDist = Math.hypot(toPlayerX, toPlayerY);
  const flankForward = botOrg.vitality > 44 && toPlayerDist > 68 ? 0.24 : -0.14;
  const fwdX = toPlayerDist > 1e-4 ? (toPlayerX / toPlayerDist) * flankForward : 0;
  const fwdY = toPlayerDist > 1e-4 ? (toPlayerY / toPlayerDist) * flankForward : 0;

  const step = 76;
  const dirAX = perpAX + fwdX;
  const dirAY = perpAY + fwdY;
  const lenA = Math.hypot(dirAX, dirAY) || 1;
  const dirBX = perpBX + fwdX;
  const dirBY = perpBY + fwdY;
  const lenB = Math.hypot(dirBX, dirBY) || 1;

  const pad = botOrg.bodyRadius * 1.3;
  const rawAX = botOrg.x + (dirAX / lenA) * step;
  const rawAY = botOrg.y + (dirAY / lenA) * step;
  const rawBX = botOrg.x + (dirBX / lenB) * step;
  const rawBY = botOrg.y + (dirBY / lenB) * step;

  const candA =
    world.walls.length > 0
      ? projectToFreePoint(world, rawAX, rawAY, pad)
      : clampToArena(world, rawAX, rawAY, pad);
  const candB =
    world.walls.length > 0
      ? projectToFreePoint(world, rawBX, rawBY, pad)
      : clampToArena(world, rawBX, rawBY, pad);

  const wallA = distanceToNearestWall(world, candA.x, candA.y);
  const wallB = distanceToNearestWall(world, candB.x, candB.y);
  const openA = world.walls.length > 0 ? sampleOpenness(world.nav, candA.x, candA.y) * 38 : 0;
  const openB = world.walls.length > 0 ? sampleOpenness(world.nav, candB.x, candB.y) * 38 : 0;
  const coverA =
    world.walls.length > 0 && !hasLineOfSight(world, candA.x, candA.y, playerOrg.x, playerOrg.y, 2.5)
      ? 24
      : 0;
  const coverB =
    world.walls.length > 0 && !hasLineOfSight(world, candB.x, candB.y, playerOrg.x, playerOrg.y, 2.5)
      ? 24
      : 0;

  const velAlignA = dot2D(botOrg.vx, botOrg.vy, dirAX / lenA, dirAY / lenA) * 0.22;
  const velAlignB = dot2D(botOrg.vx, botOrg.vy, dirBX / lenB, dirBY / lenB) * 0.22;

  const balance = computeLimbBalance(botOrg);
  const skewBias = balance.balanceSkew * 14;

  const scoreA = wallA + openA + coverA + velAlignA + skewBias;
  const scoreB = wallB + openB + coverB + velAlignB - skewBias;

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
  const los = factors.hasLineOfSight;
  const playerRecovering = playerOrg.attack.phase === 'recovering';
  const playerAttackingNow =
    playerOrg.attack.phase === 'preparing' ||
    playerOrg.attack.phase === 'committed' ||
    playerOrg.attack.phase === 'active';
  const underThreat = threat !== null || factors.predictedInterception > 0.52;
  const openingProbePhase = world.time < 0.45 && !underThreat;
  const alreadyOrientingStrike =
    los &&
    botOrg.attack.phase === 'orienting' &&
    dist <= NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance + 28;
  const inStrikeBand =
    los && dist <= NEUROPHAGE_CONFIG.attackProfiles.tendril.maxTriggerDistance * 1.04;

  const profile = world.cortex.getAdaptationProfile();
  const noiseScale = profile.adaptationWeight > 0 ? profile.imperfectionScale : 1;
  const noise = () =>
    (nextRandom(world) - 0.5) * NEUROPHAGE_CONFIG.botImperfectionAmplitude * noiseScale;

  const scores: Record<BotTactic, number> = {
    evade_lateral:
      (underThreat ? 0.62 + factors.escapeProbability * 0.42 : 0.08) +
      (threat && threat.estimatedImpactTime < 0.65 ? 0.3 : 0) +
      (los && playerAttackingNow && dist < 134 ? 0.3 : 0) +
      (threat && threat.attackerVenomReady ? 0.16 : 0) -
      factors.boundaryRisk * 0.14 -
      repetitionPenalty(bot.recentTactics, 'evade_lateral', 0.07) +
      noise(),

    retreat:
      factors.recoveryOpportunity * 0.58 +
      (underThreat && dist > 84 ? 0.32 : 0.04) +
      (botOrg.venom.poisonActive && !inStrikeBand ? 0.24 : 0) -
      factors.boundaryRisk * 0.38 -
      repetitionPenalty(bot.recentTactics, 'retreat', 0.09) +
      noise(),

    circle:
      (los ? 0.24 : 0.08) +
      (openingProbePhase ? 0.18 : 0) +
      factors.distanceAdvantage * 0.2 +
      (botOrg.attack.phase === 'recovering' ? 0.4 : 0) +
      (!botOrg.venom.ready && playerOrg.venom.ready ? 0.18 : 0) -
      repetitionPenalty(bot.recentTactics, 'circle', 0.1) +
      noise(),

    close_in:
      (!los ? 0.72 : dist > 122 ? 0.68 : dist > 94 ? 0.42 : 0.14) +
      factors.playerTrapped * 0.28 +
      Math.max(0, factors.limbIntegrityAdvantage) * 0.28 +
      Math.max(0, factors.venomAdvantage) * 0.22 +
      (playerOrg.venom.poisonActive ? 0.22 : 0) +
      (playerRecovering && !inStrikeBand ? 0.36 : 0) -
      (openingProbePhase ? 0.12 : 0) -
      factors.counterattackRisk * 0.16 -
      repetitionPenalty(bot.recentTactics, 'close_in', 0.06) +
      noise(),

    counterattack:
      (openingProbePhase ? 0.12 : factors.attackOpportunity * 1.18) +
      (los && playerRecovering ? 0.52 : 0) +
      (alreadyOrientingStrike ? 0.36 : 0) +
      (los && underThreat && dist < 72 && botOrg.venom.ready ? 0.32 : 0) +
      factors.playerTrapped * (los ? 0.24 : 0) +
      Math.max(0, factors.limbIntegrityAdvantage) * (los ? 0.2 : 0.04) +
      (playerOrg.venom.poisonActive && inStrikeBand ? 0.22 : 0) -
      factors.counterattackRisk * 0.18 -
      (botOrg.attack.phase === 'recovering' ? 0.9 : 0) -
      (!los ? 0.42 : 0) -
      repetitionPenalty(bot.recentTactics, 'counterattack', 0.035) +
      noise(),

    bait:
      (dist >= 96 && dist <= 172 && !underThreat && !botOrg.venom.ready ? 0.36 : 0.08) +
      (playerOrg.venom.ready && !botOrg.venom.ready ? 0.26 : 0) +
      (world.walls.length > 0 && !los && dist < 142 ? 0.16 : 0) +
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
      (factors.boundaryRisk > 0.52 && botOrg.vitality > 34 ? 0.66 : 0.05) +
      (underThreat && factors.escapeProbability < 0.38 && botOrg.vitality > 32 ? 0.36 : 0) -
      repetitionPenalty(bot.recentTactics, 'trade_position', 0.1) +
      noise(),

    hold:
      (dist > 145 && factors.recoveryOpportunity > 0.55 ? 0.28 : 0.04) +
      (countFunctionalLimbs(botOrg) <= 2 && !underThreat ? 0.24 : 0) -
      (underThreat ? 0.45 : 0) -
      repetitionPenalty(bot.recentTactics, 'hold', 0.1) +
      noise(),
  };

  if (world.cortex.isEnabled() && profile.adaptationWeight > 0) {
    const decision = world.cortex.choose(
      'neurophage',
      bot.lastCue,
      PLAYER_MODES,
      CORTEX_STRATEGIES,
      { prevAction: bot.lastObservedAction }
    );

    const botBalance = computeLimbBalance(botOrg);
    const playerBalance = computeLimbBalance(playerOrg);
    STATE_BUF[0] = botOrg.x;
    STATE_BUF[1] = botOrg.y;
    STATE_BUF[2] = botOrg.vx;
    STATE_BUF[3] = botOrg.vy;
    STATE_BUF[4] = botOrg.angle;
    STATE_BUF[5] = botOrg.vitality / Math.max(1, botOrg.maxVitality);
    STATE_BUF[6] = botOrg.venom.ready ? 1 : 0;
    STATE_BUF[7] = botOrg.venom.poisonActive ? 1 : 0;
    STATE_BUF[8] = clamp(botBalance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1);
    STATE_BUF[9] = botBalance.balanceSkew;
    STATE_BUF[10] = mapAttackPhaseToInt(botOrg.attack.phase);
    STATE_BUF[11] = botOrg.attack.phaseTimer;

    STATE_BUF[12] = playerOrg.x;
    STATE_BUF[13] = playerOrg.y;
    STATE_BUF[14] = playerOrg.vx;
    STATE_BUF[15] = playerOrg.vy;
    STATE_BUF[16] = playerOrg.angle;
    STATE_BUF[17] = playerOrg.vitality / Math.max(1, playerOrg.maxVitality);
    STATE_BUF[18] = playerOrg.venom.ready ? 1 : 0;
    STATE_BUF[19] = playerOrg.venom.poisonActive ? 1 : 0;
    STATE_BUF[20] = clamp(playerBalance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1);
    STATE_BUF[21] = playerBalance.balanceSkew;
    STATE_BUF[22] = mapAttackPhaseToInt(playerOrg.attack.phase);
    STATE_BUF[23] = playerOrg.attack.phaseTimer;

    STATE_BUF[24] = world.arenaWidth;
    STATE_BUF[25] = world.arenaHeight;
    STATE_BUF[26] = world.wallMargin;
    STATE_BUF[27] = profile.threatLevel;
    STATE_BUF[28] = ((world.rngState ^ Math.round(world.time * 1000)) & 0x00ffffff) || 1;
    STATE_BUF[29] = profile.rolloutsPerTactic;
    STATE_BUF[30] = profile.horizonSteps;
    STATE_BUF[31] = bot.orbitSign;

    for (let i = 0; i < PLAYER_MODES.length; i += 1) {
      PRIORS_BUF[i] = decision.prediction[PLAYER_MODES[i]] ?? 1 / PLAYER_MODES.length;
    }
    for (let i = 0; i < PLANNER_TACTIC_COUNT; i += 1) {
      PRIORS_BUF[6 + i] = decision.scores[i]?.score ?? 0.5;
    }
    PRIORS_BUF[15] = decision.shift;

    packWallsBuffer(world.walls, WALLS_BUF);

    const { bestIndex, runtime } = evaluateNeurophageRollouts(
      STATE_BUF,
      PRIORS_BUF,
      WEIGHTS_BUF,
      SCORES_BUF,
      WALLS_BUF
    );

    bot.lastThreatLevel = profile.threatLevel;
    bot.lastPlannerRuntime = runtime;
    bot.lastOptimalAngle = SCORES_BUF[10];
    bot.lastRolloutBestTactic = NEUROPHAGE_TACTICS[bestIndex] ?? 'close_in';

    for (let i = 0; i < PLANNER_TACTIC_COUNT; i += 1) {
      const tactic = NEUROPHAGE_TACTICS[i];
      const rolloutUtil = SCORES_BUF[i];
      const cortexPrior = PRIORS_BUF[6 + i];
      const shiftBoost =
        decision.strategy === tactic && decision.shift > 0.25 ? 0.14 : 0;
      const adaptiveDelta =
        ((rolloutUtil - 0.5) * 0.92 + (cortexPrior - 0.5) * 0.62 + shiftBoost) *
        profile.adaptationWeight;
      scores[tactic] += adaptiveDelta;
    }
  } else {
    bot.lastThreatLevel = world.cortex.isEnabled() ? profile.threatLevel : 0;
    bot.lastPlannerRuntime = getCortexPlannerRuntime(world.cortex.isEnabled());
  }

  let bestTactic: BotTactic = 'close_in';
  let bestScore = -Infinity;
  for (let i = 0; i < NEUROPHAGE_TACTICS.length; i += 1) {
    const key = NEUROPHAGE_TACTICS[i];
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
  const pad = botOrg.bodyRadius * 1.35;
  const toValidPoint = (x: number, y: number): Vec2 =>
    world.walls.length > 0
      ? projectToFreePoint(world, x, y, pad)
      : clampToArena(world, x, y, pad);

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
    let target: Vec2;
    if (world.walls.length > 0) {
      target = findMazeEscapePoint(world, botOrg.x, botOrg.y, playerOrg.x, playerOrg.y);
    } else {
      const awayX = -toPlayerX;
      const awayY = -toPlayerY;
      const centerPullX = (centerX - botOrg.x) * 0.006;
      const centerPullY = (centerY - botOrg.y) * 0.006;
      const blendX = awayX + centerPullX;
      const blendY = awayY + centerPullY;
      const blendLen = Math.hypot(blendX, blendY);
      const dirX = blendLen > 1e-4 ? blendX / blendLen : awayX;
      const dirY = blendLen > 1e-4 ? blendY / blendLen : awayY;
      target = toValidPoint(botOrg.x + dirX * 102, botOrg.y + dirY * 102);
    }
    bot.preferredWaypoint = target;
    if (threat) {
      bot.evasionAttempts += 1;
    }
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'circle' || tactic === 'feint_shift') {
    if (tactic === 'feint_shift' || world.time - bot.lastOrbitFlipTime > 1.65) {
      bot.orbitSign = bot.orbitSign === 1 ? -1 : 1;
      bot.lastOrbitFlipTime = world.time;
    }
    const desiredRadius = clamp(
      NEUROPHAGE_CONFIG.botIdealCombatDistance + (botOrg.venom.ready ? -12 : 14),
      68,
      114
    );
    const tangentAngle = toPlayerAngle + Math.PI + bot.orbitSign * 0.82;
    const predictedPlayerX = playerOrg.x + playerOrg.vx * 0.18;
    const predictedPlayerY = playerOrg.y + playerOrg.vy * 0.18;
    const target = toValidPoint(
      predictedPlayerX + Math.cos(tangentAngle) * desiredRadius,
      predictedPlayerY + Math.sin(tangentAngle) * desiredRadius
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'bait') {
    let target: Vec2;
    if (world.walls.length > 0) {
      target = findMazeJunctionPoint(world, botOrg.x, botOrg.y, playerOrg.x, playerOrg.y, true);
    } else {
      const baitDist = NEUROPHAGE_CONFIG.botBaitDistance;
      const awayAngle = toPlayerAngle + Math.PI + bot.orbitSign * 0.28;
      target = toValidPoint(
        playerOrg.x + Math.cos(awayAngle) * baitDist,
        playerOrg.y + Math.sin(awayAngle) * baitDist
      );
    }
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'close_in') {
    // Predictive velocity interception aimed at player's weaker flank at pierce spacing (avoiding face-hugging)
    const playerBalance = computeLimbBalance(playerOrg);
    const flankBias = playerBalance.balanceSkew >= 0 ? -0.36 : 0.36;
    const approachAngle = toPlayerAngle + Math.PI + flankBias;
    const leadTime = clamp(dist / 390, 0.08, 0.32);
    const predictedX = playerOrg.x + playerOrg.vx * leadTime;
    const predictedY = playerOrg.y + playerOrg.vy * leadTime;
    const spacingOffset = hasLineOfSight(world, botOrg.x, botOrg.y, playerOrg.x, playerOrg.y, 2.5)
      ? 64
      : 24;
    const target = toValidPoint(
      predictedX + Math.cos(approachAngle) * spacingOffset,
      predictedY + Math.sin(approachAngle) * spacingOffset
    );
    bot.preferredWaypoint = target;
    setMoveIntent(botOrg, target);
    return;
  }

  if (tactic === 'trade_position') {
    const target =
      world.walls.length > 0
        ? findMazeJunctionPoint(world, botOrg.x, botOrg.y, playerOrg.x, playerOrg.y, false)
        : toValidPoint(
            centerX + (nextRandom(world) - 0.5) * 48,
            centerY + (nextRandom(world) - 0.5) * 48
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

  // Instant riposte wake-up: if player whiffs/recovers in sight and bot is ready to strike, react immediately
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

  const dx = playerOrg.x - botOrg.x;
  const dy = playerOrg.y - botOrg.y;
  const euclidDist = Math.hypot(dx, dy);
  const pathDist =
    world.walls.length > 0
      ? computePathDistance(world, botOrg.x, botOrg.y, playerOrg.x, playerOrg.y, 'player')
      : euclidDist;
  const cue = classifyCue(playerOrg, euclidDist, factors.hasLineOfSight, activeThreat);
  const playerAction = classifyPlayerAction(
    world,
    botOrg,
    playerOrg,
    euclidDist,
    factors.hasLineOfSight,
    activeThreat
  );

  const botVitalNorm = botOrg.vitality / Math.max(1, botOrg.maxVitality);
  const plVitalNorm = playerOrg.vitality / Math.max(1, playerOrg.maxVitality);

  if (world.cortex.isEnabled()) {
    if (bot.decisionsEvaluated > 1 && world.time > bot.evalStartTime + 0.05) {
      const botDelta = botVitalNorm - bot.evalStartBotVitality;
      const plDelta = plVitalNorm - bot.evalStartPlayerVitality;
      const distProgress =
        bot.currentTactic === 'close_in'
          ? clamp((bot.evalStartDist - pathDist) / 140, -0.15, 0.25)
          : 0;
      const rawReward = 0.5 + (botDelta - plDelta) * 2.2 + distProgress * 0.35;
      world.cortex.feedback('neurophage', bot.lastCue, bot.currentTactic, clamp(rawReward, 0, 1));
    }

    if (world.time - bot.lastActionObserveTime >= 0.14 || playerAction !== bot.lastObservedAction) {
      world.cortex.observe('neurophage', cue, playerAction, bot.lastObservedAction);
      bot.lastObservedAction = playerAction;
      bot.lastActionObserveTime = world.time;
    }
  }

  bot.lastCue = cue;
  bot.evalStartTime = world.time;
  bot.evalStartBotVitality = botVitalNorm;
  bot.evalStartPlayerVitality = plVitalNorm;
  bot.evalStartDist = pathDist;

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

  const profile = world.cortex.getAdaptationProfile();
  bot.decisionTimer = clamp(
    NEUROPHAGE_CONFIG.botDecisionInterval * profile.decisionIntervalScale,
    0.055,
    NEUROPHAGE_CONFIG.botDecisionInterval
  );
  const minCommit = NEUROPHAGE_CONFIG.botMinCommitment * (1 - profile.threatLevel * 0.25);
  const maxCommit = NEUROPHAGE_CONFIG.botMaxCommitment * (1 - profile.threatLevel * 0.12);
  bot.commitmentTimer =
    chosen === 'counterattack'
      ? maxCommit * 1.12
      : minCommit + nextRandom(world) * Math.max(0.02, maxCommit - minCommit);
}
