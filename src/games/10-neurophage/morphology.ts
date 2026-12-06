import { NEUROPHAGE_CONFIG } from './config';
import { angleDiff, clamp } from './arena';
import type {
  Appendage,
  AttackState,
  BodyDeformation,
  FeedingState,
  LimbBalanceSummary,
  OrganismSide,
  OrganismState,
  Vec2,
  VenomState,
} from './types';

const MOUNT_RADIUS_FACTORS: readonly number[] = [0.64, 0.71, 0.61, 0.68, 0.66, 0.72, 0.62, 0.69];

export function computeLimbSocketWorldInto(
  orgX: number,
  orgY: number,
  orgAngle: number,
  bodyRadius: number,
  limb: Pick<Appendage, 'mountAngle' | 'mountRadiusFactor'>,
  out: Vec2
): Vec2 {
  const worldAngle = orgAngle + limb.mountAngle;
  const r = bodyRadius * limb.mountRadiusFactor;
  out.x = orgX + Math.cos(worldAngle) * r;
  out.y = orgY + Math.sin(worldAngle) * r;
  return out;
}

export function computeLimbSocketWorld(
  orgX: number,
  orgY: number,
  orgAngle: number,
  bodyRadius: number,
  limb: Pick<Appendage, 'mountAngle' | 'mountRadiusFactor'>
): Vec2 {
  const out: Vec2 = { x: 0, y: 0 };
  return computeLimbSocketWorldInto(orgX, orgY, orgAngle, bodyRadius, limb, out);
}

function createInitialAppendages(
  side: OrganismSide,
  originX: number,
  originY: number,
  headingAngle: number,
  bodyRadius: number
): Appendage[] {
  const limbs: Appendage[] = [];
  const sidePhaseOffset = side === 'player' ? 0.37 : 2.19;
  for (let i = 0; i < NEUROPHAGE_CONFIG.limbCount; i += 1) {
    const mountAngle = NEUROPHAGE_CONFIG.limbMountAngles[i];
    const reachFactor = NEUROPHAGE_CONFIG.limbReachFactors[i];
    const thickness = NEUROPHAGE_CONFIG.limbThicknesses[i];
    const restDistFactor = NEUROPHAGE_CONFIG.limbRestDistFactors[i] ?? 0.68;
    const oscFreq = NEUROPHAGE_CONFIG.limbOscFreqs[i] ?? 2.6;
    const subOscFreq = NEUROPHAGE_CONFIG.limbSubOscFreqs[i] ?? 1.1;
    const peristalsisSpeed = NEUROPHAGE_CONFIG.limbPeristalsisSpeeds[i] ?? 0.65;
    const springK = NEUROPHAGE_CONFIG.limbSpringKs[i] ?? 112;
    const springC = NEUROPHAGE_CONFIG.limbSpringCs[i] ?? 11.4;
    const bendBias = NEUROPHAGE_CONFIG.limbCurvatureBiases[i] ?? 1.0;
    const gaitGroup = NEUROPHAGE_CONFIG.limbGaitGroups[i] ?? (i % 2 === 0 ? 0 : 1);
    const mountRadiusFactor = MOUNT_RADIUS_FACTORS[i] ?? 0.66;
    const maxReach = NEUROPHAGE_CONFIG.limbBaseReach * reachFactor;
    const socket = computeLimbSocketWorld(
      originX,
      originY,
      headingAngle,
      bodyRadius,
      { mountAngle, mountRadiusFactor }
    );
    const worldAngle = headingAngle + mountAngle;
    const restDist = maxReach * restDistFactor;
    const cosW = Math.cos(worldAngle);
    const sinW = Math.sin(worldAngle);
    const tipX = socket.x + cosW * restDist;
    const tipY = socket.y + sinW * restDist;

    const sideSign = Math.sin(mountAngle);
    const midOffset = (12.5 + (i % 3) * 3.1) * bendBias;
    const whipOffset = (9.0 + ((i + 1) % 3) * 2.8) * bendBias;
    const midX = socket.x + (tipX - socket.x) * 0.35 - sinW * midOffset;
    const midY = socket.y + (tipY - socket.y) * 0.35 + cosW * midOffset;
    const whipX = socket.x + (tipX - socket.x) * 0.71 + sinW * whipOffset;
    const whipY = socket.y + (tipY - socket.y) * 0.71 - cosW * whipOffset;

    const visualSeed = (side === 'player' ? 1.7 : 4.9) + i * 1.37;
    const phaseOffset = sidePhaseOffset + i * 1.63 + ((i * 5) % 7) * 0.41;

    limbs.push({
      id: i,
      mountAngle,
      mountRadiusFactor,
      integrity: 1,
      maxReach,
      basePullForce: NEUROPHAGE_CONFIG.limbBasePullForce,
      state: 'anchored',
      anchorWorld: { x: tipX, y: tipY },
      targetAnchorWorld: { x: tipX, y: tipY },
      tipWorld: { x: tipX, y: tipY },
      midWorld: { x: midX, y: midY },
      socketWorld: socket,
      extension: restDistFactor,
      phaseTimer: (i * 0.17) % 1,
      tension: 0.18,
      recoveryDelay: 0,
      regrowProgress: 0,
      sideSign,
      thickness,
      bendBias,
      detachFade: 0,
      detachPos: { x: tipX, y: tipY },
      gripEfficiency: 1,
      gaitGroup,
      stepStartWorld: { x: tipX, y: tipY },
      stepProgress: 1,
      stepDuration: 0.085,
      liftHeight: 0,
      whipWorld: { x: whipX, y: whipY },
      whipVel: { x: 0, y: 0 },
      phaseOffset,
      restDistFactor,
      oscFreq,
      subOscFreq,
      peristalsisPhase: (i * 0.29 + (side === 'player' ? 0.11 : 0.53)) % 1,
      peristalsisSpeed,
      springK,
      springC,
      midVel: { x: 0, y: 0 },
      tipCurl: bendBias * 0.22,
      tipCurlVel: 0,
      spontaneousTimer: 0.25 + ((i * 0.41 + (side === 'player' ? 0.17 : 0.63)) % 1.35),
      spontaneousDuration: 0.95,
      spontaneousElapsed: 0,
      spontaneousKind: 'none',
      spontaneousAmp: 0,
      visualSeed,
      coilWeight: 0,
      coilTarget: { x: tipX, y: tipY },
    });
  }
  return limbs;
}

function createInitialAttackState(x: number, y: number, angle: number): AttackState {
  return {
    phase: 'idle',
    expression: 'pierce',
    targetSide: null,
    lockedAngle: angle,
    lockedOrigin: { x, y },
    reach: NEUROPHAGE_CONFIG.attackProfiles.pierce.reach,
    phaseTimer: 0,
    prepDuration: NEUROPHAGE_CONFIG.attackProfiles.pierce.prepDuration,
    commitDuration: NEUROPHAGE_CONFIG.attackProfiles.pierce.commitDuration,
    activeDuration: NEUROPHAGE_CONFIG.attackProfiles.pierce.activeDuration,
    recoveryDuration: NEUROPHAGE_CONFIG.attackProfiles.pierce.recoveryDuration,
    extension: 0,
    venomInfused: false,
    hitResolved: false,
    hitKind: 'none',
    hitLimbId: null,
    hitPoint: null,
    tipWorld: { x, y },
    lungeApplied: false,
  };
}

function createInitialVenomState(): VenomState {
  return {
    ready: true,
    cooldownRemaining: 0,
    cooldownDuration: NEUROPHAGE_CONFIG.venomCooldownDuration,
    poisonActive: false,
    poisonRemaining: 0,
    poisonDuration: NEUROPHAGE_CONFIG.venomPoisonDuration,
    poisonIntensity: 0,
  };
}

const CONTOUR_SEGMENTS = 20;
const TWO_PI = Math.PI * 2;
const CONTOUR_THETAS: readonly number[] = Array.from(
  { length: CONTOUR_SEGMENTS },
  (_, i) => (i / CONTOUR_SEGMENTS) * TWO_PI
);
const CONTOUR_COS_THETA: readonly number[] = CONTOUR_THETAS.map((t) => Math.cos(t));
const CONTOUR_SIN_THETA: readonly number[] = CONTOUR_THETAS.map((t) => Math.sin(t));

const INNER_FOLD_SEGMENTS = 14;
const INNER_FOLD_THETAS: readonly number[] = Array.from(
  { length: INNER_FOLD_SEGMENTS },
  (_, i) => (i / INNER_FOLD_SEGMENTS) * TWO_PI
);

function createInitialDeformation(side: OrganismSide, angle: number): BodyDeformation {
  const phaseSeed = side === 'player' ? 0.35 : 2.15;
  const s = side === 'player' ? 1 : -1;
  const twist = side === 'player' ? 0.34 : -0.41;
  const lobePhases: number[] = [];
  const lobeAmps: number[] = [];
  const lobeFreqs: number[] = [];
  const staticLobeShape: number[] = [];

  for (let i = 0; i < CONTOUR_SEGMENTS; i += 1) {
    const theta = CONTOUR_THETAS[i];
    lobePhases.push(phaseSeed + i * 0.73 + (i % 3) * 0.41);
    lobeAmps.push(0.055 + (i % 4) * 0.018);
    lobeFreqs.push(1.65 + (i % 5) * 0.43 + (i % 2) * 0.21);
    const shape =
      Math.cos(theta - 0.14 * s) * 0.16 +
      Math.sin(theta * 2 + twist + 0.7) * 0.14 +
      Math.cos(theta * 3 - 1.9 * twist + 1.1) * 0.11 +
      Math.sin(theta * 4 + 2.7 * twist - 0.4) * 0.065 +
      Math.cos(theta * 5 - 1.3 * twist) * 0.045;
    staticLobeShape.push(shape);
  }

  return {
    stretchX: 1,
    stretchY: 1,
    stretchAngle: angle,
    velStretchX: 0,
    velStretchY: 0,
    lobePhases,
    lobeAmps,
    lobeFreqs,
    staticLobeShape,
    hitFlash: 0,
    recoilX: 0,
    recoilY: 0,
    pulsePhase: phaseSeed,
    breathPhase: side === 'player' ? 0.4 : 2.3,
    trailingAngle: angle,
    headingLag: 0,
    lagVelX: 0,
    lagVelY: 0,
    compression: 0,
  };
}

function createInitialFeedingState(x: number, y: number): FeedingState {
  return {
    active: false,
    isLethal: false,
    intensity: 0,
    engorgement: 0,
    pullProgress: 0,
    phaseTimer: 0,
    preyPos: { x, y },
    coilingLimbIds: [],
  };
}

export function createOrganism(
  side: OrganismSide,
  x: number,
  y: number,
  angle: number
): OrganismState {
  const bodyRadius = NEUROPHAGE_CONFIG.bodyRadius;
  return {
    side,
    x,
    y,
    prevX: x,
    prevY: y,
    vx: 0,
    vy: 0,
    angle,
    prevAngle: angle,
    angularVelocity: 0,
    mass: NEUROPHAGE_CONFIG.bodyMass,
    momentOfInertia: NEUROPHAGE_CONFIG.momentOfInertia,
    bodyRadius,
    vitality: NEUROPHAGE_CONFIG.maxVitality,
    maxVitality: NEUROPHAGE_CONFIG.maxVitality,
    limbs: createInitialAppendages(side, x, y, angle, bodyRadius),
    intent: { kind: 'idle' },
    attack: createInitialAttackState(x, y, angle),
    venom: createInitialVenomState(),
    deformation: createInitialDeformation(side, angle),
    feeding: createInitialFeedingState(x, y),
    lastDamageTimer: 10,
    lastTraction: 0,
    lastTorque: 0,
    lastNetForceX: 0,
    lastNetForceY: 0,
    alive: true,
    dissolveProgress: 0,
    attacksCommitted: 0,
    attacksMissed: 0,
    hitsLanded: 0,
    navCache: {
      goalX: x,
      goalY: y,
      waypointX: x,
      waypointY: y,
      repathTimer: 0,
      valid: false,
    },
  };
}

export function countFunctionalLimbs(org: OrganismState): number {
  let count = 0;
  for (let i = 0; i < org.limbs.length; i += 1) {
    const limb = org.limbs[i];
    if (limb.state !== 'severed' && limb.integrity > 0.05) {
      count += 1;
    }
  }
  return count;
}

export function computeLimbBalance(org: OrganismState): LimbBalanceSummary {
  let functionalCount = 0;
  let totalIntegrity = 0;
  let leftIntegrity = 0;
  let rightIntegrity = 0;
  let frontIntegrity = 0;
  let backIntegrity = 0;

  for (let i = 0; i < org.limbs.length; i += 1) {
    const limb = org.limbs[i];
    if (limb.state === 'severed' || limb.integrity <= 0.05) {
      continue;
    }
    functionalCount += 1;
    totalIntegrity += limb.integrity;
    if (limb.sideSign < -0.1) {
      leftIntegrity += limb.integrity * Math.abs(limb.sideSign);
    } else if (limb.sideSign > 0.1) {
      rightIntegrity += limb.integrity * Math.abs(limb.sideSign);
    }
    const cosA = Math.cos(limb.mountAngle);
    if (cosA >= 0) {
      frontIntegrity += limb.integrity * (0.35 + cosA * 0.65);
    } else {
      backIntegrity += limb.integrity * (0.35 + Math.abs(cosA) * 0.65);
    }
  }

  const sideSum = leftIntegrity + rightIntegrity;
  const balanceSkew = sideSum > 1e-4 ? (rightIntegrity - leftIntegrity) / sideSum : 0;

  return {
    functionalCount,
    totalIntegrity,
    leftIntegrity,
    rightIntegrity,
    frontIntegrity,
    backIntegrity,
    balanceSkew,
  };
}

export function computeEffectiveBodyRadius(org: OrganismState): number {
  const vitalityFrac = clamp(org.vitality / org.maxVitality, 0, 1);
  return org.bodyRadius * (0.82 + 0.18 * vitalityFrac);
}

export function selectClosestLimbsToPoint(
  org: OrganismState,
  targetX: number,
  targetY: number,
  maxCount: number,
  outIds: number[]
): number[] {
  outIds.length = 0;
  if (maxCount <= 0) {
    return outIds;
  }
  const targetAngle = Math.atan2(targetY - org.y, targetX - org.x);
  const candidates: { id: number; score: number }[] = [];

  for (let i = 0; i < org.limbs.length; i += 1) {
    const limb = org.limbs[i];
    if (limb.state === 'severed' || limb.integrity <= 0.05) {
      continue;
    }
    const mountWorldAngle = org.angle + limb.mountAngle;
    const err = Math.abs(angleDiff(mountWorldAngle, targetAngle));
    const score = err - limb.integrity * 0.12;
    candidates.push({ id: limb.id, score });
  }

  candidates.sort((a, b) => a.score - b.score || a.id - b.id);
  const limit = Math.min(maxCount, candidates.length);
  for (let i = 0; i < limit; i += 1) {
    outIds.push(candidates[i].id);
  }
  return outIds;
}

export function triggerHitFeedingPulse(attacker: OrganismState, hitPoint: Vec2): void {
  if (!attacker.alive) {
    return;
  }
  const feed = attacker.feeding;
  if (feed.active && feed.isLethal) {
    return;
  }
  feed.active = true;
  feed.isLethal = false;
  feed.phaseTimer = 0;
  feed.pullProgress = 0;
  feed.intensity = Math.max(feed.intensity, 0.78);
  feed.engorgement = clamp(feed.engorgement + 0.34, 0, 0.64);
  feed.preyPos.x = hitPoint.x;
  feed.preyPos.y = hitPoint.y;
  selectClosestLimbsToPoint(attacker, hitPoint.x, hitPoint.y, 2, feed.coilingLimbIds);
}

export function triggerLethalFeeding(attacker: OrganismState, defender: OrganismState): void {
  if (!attacker.alive) {
    return;
  }
  const feed = attacker.feeding;
  feed.active = true;
  feed.isLethal = true;
  feed.phaseTimer = 0;
  feed.pullProgress = 0;
  feed.intensity = 1.0;
  feed.engorgement = Math.max(feed.engorgement, 0.36);
  feed.preyPos.x = defender.x;
  feed.preyPos.y = defender.y;
  selectClosestLimbsToPoint(attacker, defender.x, defender.y, 4, feed.coilingLimbIds);
}

function fastWrapDelta(delta: number): number {
  let d = delta % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  else if (d < -Math.PI) d += TWO_PI;
  return d;
}

export function buildOrganismContour(
  org: OrganismState,
  cx: number,
  cy: number,
  headingAngle: number,
  time: number,
  outPoints: Vec2[]
): Vec2[] {
  const baseR = computeEffectiveBodyRadius(org);
  const def = org.deformation;
  const feed = org.feeding;
  const stretchCos = Math.cos(def.stretchAngle);
  const stretchSin = Math.sin(def.stretchAngle);
  const breathWave = Math.sin(def.breathPhase) + 0.32 * Math.sin(def.breathPhase * 2 - 0.65);
  const breathScale = breathWave * (0.048 + feed.intensity * 0.045);
  const poisonWobble = org.venom.poisonActive ? org.venom.poisonIntensity * 0.065 : 0;
  const dissolveScale = org.alive ? 1 : clamp(1 - org.dissolveProgress * 0.72, 0.25, 1);
  const visualBaseR = baseR * 1.36 * dissolveScale;

  if (outPoints.length !== CONTOUR_SEGMENTS) {
    outPoints.length = 0;
    for (let i = 0; i < CONTOUR_SEGMENTS; i += 1) {
      outPoints.push({ x: 0, y: 0 });
    }
  }

  const lobeLen = def.lobePhases.length;
  const limbs = org.limbs;
  const limbLen = limbs.length;
  const compTerm = def.compression * 0.14;
  const engorge = feed.engorgement;
  const feedIntensity = feed.intensity;

  for (let i = 0; i < CONTOUR_SEGMENTS; i += 1) {
    const theta = CONTOUR_THETAS[i];
    const worldTheta = headingAngle + theta;
    const lobeIdx = i % lobeLen;
    const staticShape = def.staticLobeShape[i] ?? 0;
    const freq = def.lobeFreqs[lobeIdx] ?? 1.8;
    const tissueRipple =
      Math.sin(theta * 2 - def.breathPhase * 1.35 + def.lobePhases[lobeIdx] + time * freq * 0.42) *
      (def.lobeAmps[lobeIdx] + feedIntensity * 0.07);
    const cosT = CONTOUR_COS_THETA[i];
    const sinT = CONTOUR_SIN_THETA[i];
    const engorgeBulge =
      engorge *
      (0.28 +
        0.14 * Math.sin(theta * 3 + time * 6.5 + def.pulsePhase) +
        0.12 * Math.max(0, cosT) +
        0.06 * sinT);
    const poisonRipple =
      poisonWobble > 0
        ? Math.sin(theta * 5 + time * 9.5) * poisonWobble +
          Math.cos(theta * 3 - time * 11.2) * poisonWobble * 0.45
        : 0;

    let limbBulge = 0;
    for (let l = 0; l < limbLen; l += 1) {
      const limb = limbs[l];
      const dAngle = fastWrapDelta(theta - limb.mountAngle);
      const dSq = dAngle * dAngle;
      if (dSq < 0.72) {
        const proximity = Math.exp(-dSq * 5.2);
        if (limb.state === 'severed') {
          limbBulge -= proximity * 0.055;
        } else {
          limbBulge += proximity * (0.12 + limb.tension * 0.14) * limb.integrity;
        }
      }
    }

    const radialFactor = clamp(
      0.95 +
        staticShape +
        breathScale +
        tissueRipple +
        engorgeBulge +
        limbBulge +
        poisonRipple -
        compTerm,
      0.55,
      1.95
    );
    const r = visualBaseR * radialFactor;

    const localX = Math.cos(worldTheta) * r;
    const localY = Math.sin(worldTheta) * r;

    const projAlong = localX * stretchCos + localY * stretchSin;
    const projPerp = -localX * stretchSin + localY * stretchCos;

    const sx = projAlong * def.stretchX;
    const sy = projPerp * def.stretchY;

    outPoints[i].x = cx + sx * stretchCos - sy * stretchSin + def.recoilX;
    outPoints[i].y = cy + sx * stretchSin + sy * stretchCos + def.recoilY;
  }

  return outPoints;
}

export function buildInnerFoldContour(
  org: OrganismState,
  cx: number,
  cy: number,
  headingAngle: number,
  time: number,
  scale: number,
  angleShift: number,
  outPoints: Vec2[]
): Vec2[] {
  const baseR = computeEffectiveBodyRadius(org);
  const def = org.deformation;
  const dissolveScale = org.alive ? 1 : clamp(1 - org.dissolveProgress * 0.72, 0.25, 1);
  const foldBaseR = baseR * 1.36 * dissolveScale * scale * (1 + org.feeding.engorgement * 0.26);
  const breath = Math.sin(def.breathPhase + angleShift) * 0.08;
  const lagOffset = clamp(-def.headingLag * 0.28, -0.35, 0.35);

  if (outPoints.length !== INNER_FOLD_SEGMENTS) {
    outPoints.length = 0;
    for (let i = 0; i < INNER_FOLD_SEGMENTS; i += 1) {
      outPoints.push({ x: 0, y: 0 });
    }
  }

  const shapeLen = def.staticLobeShape.length;
  for (let i = 0; i < INNER_FOLD_SEGMENTS; i += 1) {
    const theta = INNER_FOLD_THETAS[i];
    const worldTheta = headingAngle + theta + angleShift * 0.4 + lagOffset * 0.25;
    const shapeIdx = Math.floor((i / INNER_FOLD_SEGMENTS) * shapeLen) % shapeLen;
    const lobeShape = def.staticLobeShape[shapeIdx] ?? 0;
    const crease =
      Math.sin(theta * 2 + angleShift + time * 1.6 + def.pulsePhase) * 0.14 +
      Math.cos(theta * 3 - angleShift * 1.7 + def.breathPhase * 0.8) * 0.09;
    const r = foldBaseR * clamp(0.92 + lobeShape * 0.72 + crease + breath, 0.45, 1.55);

    outPoints[i].x = cx + Math.cos(worldTheta) * r + def.recoilX * 0.7;
    outPoints[i].y = cy + Math.sin(worldTheta) * r + def.recoilY * 0.7;
  }

  return outPoints;
}

