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

export function computeLimbSocketWorld(
  orgX: number,
  orgY: number,
  orgAngle: number,
  bodyRadius: number,
  limb: Pick<Appendage, 'mountAngle' | 'mountRadiusFactor'>
): Vec2 {
  const worldAngle = orgAngle + limb.mountAngle;
  const r = bodyRadius * limb.mountRadiusFactor;
  return {
    x: orgX + Math.cos(worldAngle) * r,
    y: orgY + Math.sin(worldAngle) * r,
  };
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
    const mountRadiusFactor = 0.78 + (i % 2 === 0 ? 0.05 : -0.03);
    const maxReach = NEUROPHAGE_CONFIG.limbBaseReach * reachFactor;
    const socket = computeLimbSocketWorld(
      originX,
      originY,
      headingAngle,
      bodyRadius,
      { mountAngle, mountRadiusFactor }
    );
    const worldAngle = headingAngle + mountAngle;
    const restDist = maxReach * 0.62;
    const tipX = socket.x + Math.cos(worldAngle) * restDist;
    const tipY = socket.y + Math.sin(worldAngle) * restDist;
    const midX = (socket.x + tipX) * 0.5 - Math.sin(worldAngle) * 5;
    const midY = (socket.y + tipY) * 0.5 + Math.cos(worldAngle) * 5;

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
      extension: 0.68,
      phaseTimer: (i * 0.17) % 1,
      tension: 0.15,
      recoveryDelay: 0,
      regrowProgress: 0,
      sideSign: Math.sin(mountAngle),
      thickness,
      bendBias: i % 2 === 0 ? 1 : -1,
      detachFade: 0,
      detachPos: { x: tipX, y: tipY },
      gripEfficiency: 1,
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

export function buildOrganismContour(
  org: OrganismState,
  cx: number,
  cy: number,
  headingAngle: number,
  time: number,
  outPoints: Vec2[]
): Vec2[] {
  const segments = 16;
  const baseR = computeEffectiveBodyRadius(org);
  const def = org.deformation;
  const stretchCos = Math.cos(def.stretchAngle);
  const stretchSin = Math.sin(def.stretchAngle);
  const pulse = Math.sin(def.pulsePhase) * 0.042;
  const poisonWobble = org.venom.poisonActive ? org.venom.poisonIntensity * 0.07 : 0;
  const dissolveScale = org.alive ? 1 : clamp(1 - org.dissolveProgress * 0.72, 0.25, 1);

  if (outPoints.length !== segments) {
    outPoints.length = 0;
    for (let i = 0; i < segments; i += 1) {
      outPoints.push({ x: 0, y: 0 });
    }
  }

  for (let i = 0; i < segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    const worldTheta = headingAngle + theta;
    const lobeIdx = i % def.lobePhases.length;
    const harmonicA = Math.sin(theta * 2 + def.lobePhases[lobeIdx] + time * 1.9) * def.lobeAmps[lobeIdx];
    const harmonicB = Math.cos(theta * 3 - time * 2.6 + def.lobePhases[(lobeIdx + 3) % def.lobePhases.length]) * 0.042;
    const poisonRipple = poisonWobble > 0 ? Math.sin(theta * 5 + time * 9.5) * poisonWobble : 0;
    const frontPolar = Math.cos(theta) * (org.side === 'player' ? 0.09 : 0.06);

    let limbBulge = 0;
    for (let l = 0; l < org.limbs.length; l += 1) {
      const limb = org.limbs[l];
      if (limb.state === 'severed') {
        continue;
      }
      const dAngle = Math.atan2(
        Math.sin(theta - limb.mountAngle),
        Math.cos(theta - limb.mountAngle)
      );
      const proximity = Math.exp(-(dAngle * dAngle) / 0.24);
      limbBulge += proximity * (0.08 + limb.tension * 0.12) * limb.integrity;
    }

    const r =
      baseR *
      dissolveScale *
      (1 + pulse + harmonicA + harmonicB + poisonRipple + frontPolar + limbBulge - def.compression * 0.14);

    const localX = Math.cos(worldTheta) * r;
    const localY = Math.sin(worldTheta) * r;

    const projAlong = localX * stretchCos + localY * stretchSin;
    const projPerp = -localX * stretchSin + localY * stretchCos;

    const sx = projAlong * def.stretchX;
    const sy = projPerp * def.stretchY;

    const finalX = sx * stretchCos - sy * stretchSin + def.recoilX;
    const finalY = sx * stretchSin + sy * stretchCos + def.recoilY;

    outPoints[i].x = cx + finalX;
    outPoints[i].y = cy + finalY;
  }

  return outPoints;
}
