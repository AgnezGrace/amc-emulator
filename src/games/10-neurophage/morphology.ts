import { NEUROPHAGE_CONFIG } from './config';
import { clamp } from './arena';
import type {
  Appendage,
  AttackState,
  BodyDeformation,
  LimbBalanceSummary,
  OrganismSide,
  OrganismState,
  Vec2,
  VenomState,
} from './types';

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
  originX: number,
  originY: number,
  headingAngle: number,
  bodyRadius: number
): Appendage[] {
  const limbs: Appendage[] = [];
  for (let i = 0; i < NEUROPHAGE_CONFIG.limbCount; i += 1) {
    const mountAngle = NEUROPHAGE_CONFIG.limbMountAngles[i];
    const reachFactor = NEUROPHAGE_CONFIG.limbReachFactors[i];
    const thickness = NEUROPHAGE_CONFIG.limbThicknesses[i];
    const gaitGroup = NEUROPHAGE_CONFIG.limbGaitGroups[i] ?? (i % 2 === 0 ? 0 : 1);
    const mountRadiusFactor = 0.66 + (i % 2 === 0 ? 0.04 : -0.02);
    const maxReach = NEUROPHAGE_CONFIG.limbBaseReach * reachFactor;
    const socket = computeLimbSocketWorld(
      originX,
      originY,
      headingAngle,
      bodyRadius,
      { mountAngle, mountRadiusFactor }
    );
    const worldAngle = headingAngle + mountAngle;
    const restDist = maxReach * 0.72;
    const cosW = Math.cos(worldAngle);
    const sinW = Math.sin(worldAngle);
    const tipX = socket.x + cosW * restDist;
    const tipY = socket.y + sinW * restDist;

    // Anatomical spider-parasite S-curve arch bias
    const sideSign = Math.sin(mountAngle);
    const isFront = Math.cos(mountAngle) >= 0;
    const bendBias = (sideSign < 0 ? 1 : -1) * (isFront ? 1 : -1);
    const midX = socket.x + (tipX - socket.x) * 0.36 - sinW * 16 * bendBias;
    const midY = socket.y + (tipY - socket.y) * 0.36 + cosW * 16 * bendBias;
    const whipX = socket.x + (tipX - socket.x) * 0.72 + sinW * 11 * bendBias;
    const whipY = socket.y + (tipY - socket.y) * 0.72 - cosW * 11 * bendBias;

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
      extension: 0.72,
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
      phaseOffset: i * 1.18 + (i % 2 === 0 ? 0.4 : 2.1),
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

function createInitialDeformation(side: OrganismSide, angle: number): BodyDeformation {
  const phaseSeed = side === 'player' ? 0.35 : 2.15;
  const lobePhases: number[] = [];
  const lobeAmps: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    lobePhases.push(phaseSeed + i * 0.87);
    lobeAmps.push(0.065 + (i % 3) * 0.024);
  }
  return {
    stretchX: 1,
    stretchY: 1,
    stretchAngle: angle,
    velStretchX: 0,
    velStretchY: 0,
    lobePhases,
    lobeAmps,
    hitFlash: 0,
    recoilX: 0,
    recoilY: 0,
    pulsePhase: phaseSeed,
    compression: 0,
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
    limbs: createInitialAppendages(x, y, angle, bodyRadius),
    intent: { kind: 'idle' },
    attack: createInitialAttackState(x, y, angle),
    venom: createInitialVenomState(),
    deformation: createInitialDeformation(side, angle),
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

const CONTOUR_SEGMENTS = 12;
const TWO_PI = Math.PI * 2;
const CONTOUR_THETAS: readonly number[] = Array.from(
  { length: CONTOUR_SEGMENTS },
  (_, i) => (i / CONTOUR_SEGMENTS) * TWO_PI
);
const CONTOUR_COS_THETA: readonly number[] = CONTOUR_THETAS.map((t) => Math.cos(t));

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
  const stretchCos = Math.cos(def.stretchAngle);
  const stretchSin = Math.sin(def.stretchAngle);
  const pulse = Math.sin(def.pulsePhase) * 0.032;
  const poisonWobble = org.venom.poisonActive ? org.venom.poisonIntensity * 0.06 : 0;
  const dissolveScale = org.alive ? 1 : clamp(1 - org.dissolveProgress * 0.72, 0.25, 1);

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

  for (let i = 0; i < CONTOUR_SEGMENTS; i += 1) {
    const theta = CONTOUR_THETAS[i];
    const worldTheta = headingAngle + theta;
    const lobeIdx = i % lobeLen;
    const harmonicA = Math.sin(theta * 2 + def.lobePhases[lobeIdx] + time * 2.1) * def.lobeAmps[lobeIdx] * 0.55;
    const poisonRipple = poisonWobble > 0 ? Math.sin(theta * 5 + time * 9.5) * poisonWobble : 0;
    // Sleek cephalothorax elongation along forward-rear axis
    const cosT = CONTOUR_COS_THETA[i];
    const arachnidAxis = cosT * (org.side === 'player' ? 0.14 : 0.11) + (cosT * cosT - 0.5) * 0.12;

    let limbBulge = 0;
    for (let l = 0; l < limbLen; l += 1) {
      const limb = limbs[l];
      if (limb.state === 'severed') {
        continue;
      }
      const dAngle = fastWrapDelta(theta - limb.mountAngle);
      const dSq = dAngle * dAngle;
      if (dSq < 0.72) {
        const proximity = Math.exp(-dSq * 4.5);
        limbBulge += proximity * (0.055 + limb.tension * 0.09) * limb.integrity;
      }
    }

    const r =
      baseR *
      dissolveScale *
      (0.92 + pulse + harmonicA + poisonRipple + arachnidAxis + limbBulge - compTerm);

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
