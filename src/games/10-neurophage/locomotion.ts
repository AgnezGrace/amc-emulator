import { NEUROPHAGE_CONFIG } from './config';
import {
  angleDiff,
  clamp,
  clampToArena,
  cross2D,
  dot2D,
  enforceArenaBoundaries,
  lerp,
  lerpAngle,
  nextRandom,
  wrapAngle,
} from './arena';
import {
  computeLimbBalance,
  computeLimbSocketWorld,
  countFunctionalLimbs,
} from './morphology';
import {
  getVenomContractionScale,
  getVenomRecoveryScale,
  getVenomTractionScale,
} from './venom';
import type { Appendage, NeurophageWorld, OrganismState, Vec2 } from './types';

function computeDesiredDriveVector(
  org: OrganismState,
  opponent: OrganismState
): { dirX: number; dirY: number; driveStrength: number; targetAngle: number | null } {
  if (!org.alive) {
    return { dirX: 0, dirY: 0, driveStrength: 0, targetAngle: null };
  }

  if (org.attack.phase === 'committed' || org.attack.phase === 'active') {
    return {
      dirX: Math.cos(org.attack.lockedAngle),
      dirY: Math.sin(org.attack.lockedAngle),
      driveStrength: org.attack.expression === 'lunge' ? 0.55 : 0.14,
      targetAngle: org.attack.lockedAngle,
    };
  }

  if (org.attack.phase === 'preparing') {
    const toOppX = opponent.x - org.x;
    const toOppY = opponent.y - org.y;
    const dist = Math.hypot(toOppX, toOppY);
    const desiredAngle = dist > 1e-4 ? Math.atan2(toOppY, toOppX) : org.angle;
    return {
      dirX: dist > 1e-4 ? toOppX / dist : 0,
      dirY: dist > 1e-4 ? toOppY / dist : 0,
      driveStrength: 0.18,
      targetAngle: desiredAngle,
    };
  }

  if (org.attack.phase === 'recovering') {
    if (org.intent.kind === 'move') {
      const dx = org.intent.target.x - org.x;
      const dy = org.intent.target.y - org.y;
      const dist = Math.hypot(dx, dy);
      if (dist > NEUROPHAGE_CONFIG.arrivalStopRadius) {
        return {
          dirX: dx / dist,
          dirY: dy / dist,
          driveStrength: 0.32,
          targetAngle: Math.atan2(dy, dx),
        };
      }
    }
    return { dirX: 0, dirY: 0, driveStrength: 0, targetAngle: null };
  }

  if (org.intent.kind === 'attack') {
    const dx = opponent.x - org.x;
    const dy = opponent.y - org.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-4) {
      const dirX = dx / dist;
      const dirY = dy / dist;
      const idealStop = Math.max(46, org.attack.reach * 0.72);
      const strength = dist > idealStop ? 1 : clamp((dist - 36) / Math.max(1, idealStop - 36), 0.18, 0.85);
      return {
        dirX,
        dirY,
        driveStrength: strength,
        targetAngle: Math.atan2(dy, dx),
      };
    }
    return { dirX: 0, dirY: 0, driveStrength: 0, targetAngle: null };
  }

  if (org.intent.kind === 'move') {
    const dx = org.intent.target.x - org.x;
    const dy = org.intent.target.y - org.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= NEUROPHAGE_CONFIG.arrivalStopRadius) {
      const speed = Math.hypot(org.vx, org.vy);
      if (speed < 18) {
        org.intent = { kind: 'idle' };
      }
      return { dirX: 0, dirY: 0, driveStrength: 0, targetAngle: null };
    }
    const dirX = dx / dist;
    const dirY = dy / dist;
    const slowScale = clamp(
      (dist - NEUROPHAGE_CONFIG.arrivalStopRadius) /
        (NEUROPHAGE_CONFIG.arrivalSlowRadius - NEUROPHAGE_CONFIG.arrivalStopRadius),
      0.24,
      1
    );
    return {
      dirX,
      dirY,
      driveStrength: slowScale,
      targetAngle: Math.atan2(dy, dx),
    };
  }

  return { dirX: 0, dirY: 0, driveStrength: 0, targetAngle: null };
}

function chooseNextAnchorTarget(
  world: NeurophageWorld,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  dirX: number,
  dirY: number,
  driveStrength: number
): Vec2 {
  const naturalAngle = org.angle + limb.mountAngle;
  const natX = Math.cos(naturalAngle);
  const natY = Math.sin(naturalAngle);
  const jitterAngle = (nextRandom(world) - 0.5) * 0.34;
  const cosJ = Math.cos(jitterAngle);
  const sinJ = Math.sin(jitterAngle);

  const forwardBias = driveStrength > 0.08 ? 0.64 * driveStrength : 0.08;
  const rawX = natX * (1 - forwardBias * 0.45) + dirX * forwardBias + org.vx * 0.0022;
  const rawY = natY * (1 - forwardBias * 0.45) + dirY * forwardBias + org.vy * 0.0022;
  const rawLen = Math.hypot(rawX, rawY);
  const baseDirX = rawLen > 1e-4 ? rawX / rawLen : natX;
  const baseDirY = rawLen > 1e-4 ? rawY / rawLen : natY;

  const rotX = baseDirX * cosJ - baseDirY * sinJ;
  const rotY = baseDirX * sinJ + baseDirY * cosJ;

  const reachScale = driveStrength > 0.1 ? 0.78 + nextRandom(world) * 0.14 : 0.54 + nextRandom(world) * 0.12;
  const reachDist = limb.maxReach * reachScale;

  return clampToArena(
    world,
    socket.x + rotX * reachDist,
    socket.y + rotY * reachDist,
    4
  );
}

function updateLimbRecovery(org: OrganismState, limb: Appendage, dt: number): void {
  const recoveryScale = getVenomRecoveryScale(org);
  if (limb.detachFade > 0) {
    limb.detachFade = Math.max(0, limb.detachFade - dt * 1.9);
  }

  if (limb.recoveryDelay > 0) {
    limb.recoveryDelay = Math.max(0, limb.recoveryDelay - dt * recoveryScale);
    return;
  }

  if (limb.state === 'severed') {
    limb.regrowProgress += (dt / NEUROPHAGE_CONFIG.limbRegrowDuration) * recoveryScale;
    if (limb.regrowProgress >= 1) {
      limb.regrowProgress = 0;
      limb.integrity = NEUROPHAGE_CONFIG.limbReviveIntegrity;
      limb.state = 'retracted';
      limb.extension = 0.2;
      limb.tension = 0;
      limb.tipWorld = { ...limb.socketWorld };
      limb.anchorWorld = { ...limb.socketWorld };
      limb.midWorld = { ...limb.socketWorld };
    }
  } else if (limb.integrity < 1) {
    limb.integrity = Math.min(
      1,
      limb.integrity + NEUROPHAGE_CONFIG.limbPassiveHealRate * recoveryScale * dt
    );
  }
}

export function stepOrganismLocomotion(
  world: NeurophageWorld,
  org: OrganismState,
  opponent: OrganismState,
  dt: number
): void {
  org.prevX = org.x;
  org.prevY = org.y;
  org.prevAngle = org.angle;
  org.lastDamageTimer += dt;

  const drive = computeDesiredDriveVector(org, opponent);
  const balance = computeLimbBalance(org);
  const contractionScale = getVenomContractionScale(org);
  const tractionScale = getVenomTractionScale(org);

  let anchoredCount = 0;
  for (let i = 0; i < org.limbs.length; i += 1) {
    if (org.limbs[i].state === 'anchored') {
      anchoredCount += 1;
    }
  }

  let forceX = 0;
  let forceY = 0;
  let limbTorque = 0;
  let totalTraction = 0;

  for (let i = 0; i < org.limbs.length; i += 1) {
    const limb = org.limbs[i];
    const socket = computeLimbSocketWorld(org.x, org.y, org.angle, org.bodyRadius, limb);
    limb.socketWorld.x = socket.x;
    limb.socketWorld.y = socket.y;

    updateLimbRecovery(org, limb, dt);

    if (limb.state === 'severed' || limb.integrity <= 0.05) {
      limb.state = 'severed';
      limb.integrity = 0;
      limb.tension = 0;
      limb.extension = 0;
      limb.tipWorld.x = socket.x;
      limb.tipWorld.y = socket.y;
      limb.midWorld.x = socket.x;
      limb.midWorld.y = socket.y;
      continue;
    }

    limb.phaseTimer += dt;

    if (limb.state === 'anchored') {
      const toAnchorX = limb.anchorWorld.x - socket.x;
      const toAnchorY = limb.anchorWorld.y - socket.y;
      const dist = Math.hypot(toAnchorX, toAnchorY);
      const dirToAnchorX = dist > 1e-4 ? toAnchorX / dist : Math.cos(org.angle + limb.mountAngle);
      const dirToAnchorY = dist > 1e-4 ? toAnchorY / dist : Math.sin(org.angle + limb.mountAngle);

      const alignment = drive.driveStrength > 0.05
        ? dot2D(dirToAnchorX, dirToAnchorY, drive.dirX, drive.dirY)
        : 0;

      const overStretched = dist > limb.maxReach * NEUROPHAGE_CONFIG.limbMaxAnchorStretchRatio;
      const trailingBehind =
        drive.driveStrength > 0.14 &&
        alignment < -0.22 &&
        dist > limb.maxReach * 0.36;
      const tooCramped = dist < org.bodyRadius * 0.34 && drive.driveStrength > 0.15;
      const canRelease = anchoredCount > 2 || overStretched || balance.functionalCount <= 2;

      if ((overStretched || trailingBehind || tooCramped) && canRelease) {
        limb.state = 'releasing';
        limb.phaseTimer = 0;
        limb.tension = 0;
        anchoredCount = Math.max(0, anchoredCount - 1);
      } else {
        const stretchRatio = clamp(dist / Math.max(1, limb.maxReach), 0, 1.25);
        limb.tipWorld.x = limb.anchorWorld.x;
        limb.tipWorld.y = limb.anchorWorld.y;
        limb.extension = clamp(stretchRatio, 0.25, 1.15);

        const grip = limb.gripEfficiency * tractionScale;
        const limbTraction = limb.integrity * grip;
        totalTraction += limbTraction;

        let limbFx = 0;
        let limbFy = 0;

        if (drive.driveStrength > 0.05) {
          const pullAlign = clamp((alignment + 0.35) / 1.35, 0, 1);
          const pullMag =
            limb.basePullForce *
            limb.integrity *
            grip *
            contractionScale *
            drive.driveStrength *
            (0.28 + 0.72 * pullAlign);

          const blendPullX = dirToAnchorX * 0.58 + drive.dirX * 0.42;
          const blendPullY = dirToAnchorY * 0.58 + drive.dirY * 0.42;
          const blendLen = Math.hypot(blendPullX, blendPullY);
          if (blendLen > 1e-4) {
            limbFx = (blendPullX / blendLen) * pullMag;
            limbFy = (blendPullY / blendLen) * pullMag;
          }
          limb.tension = clamp(0.25 + pullAlign * 0.65 * drive.driveStrength, 0.15, 1);
        } else {
          const speed = Math.hypot(org.vx, org.vy);
          if (speed > 4) {
            const brakeScale = 2.4 * limb.integrity * grip * contractionScale;
            limbFx = -org.vx * brakeScale * 0.32;
            limbFy = -org.vy * brakeScale * 0.32;
            limb.tension = clamp(speed / 160, 0.1, 0.65);
          } else {
            const restDist = limb.maxReach * 0.62;
            const springErr = dist - restDist;
            limbFx = dirToAnchorX * springErr * 1.15 * limb.integrity;
            limbFy = dirToAnchorY * springErr * 1.15 * limb.integrity;
            limb.tension = 0.14;
          }
        }

        forceX += limbFx;
        forceY += limbFy;

        const offsetX = socket.x - org.x;
        const offsetY = socket.y - org.y;
        limbTorque += cross2D(offsetX, offsetY, limbFx, limbFy) * 0.46;
      }
    } else if (limb.state === 'releasing') {
      limb.tipWorld.x = lerp(limb.tipWorld.x, socket.x, clamp(dt * 14, 0, 1));
      limb.tipWorld.y = lerp(limb.tipWorld.y, socket.y, clamp(dt * 14, 0, 1));
      limb.extension = clamp(
        Math.hypot(limb.tipWorld.x - socket.x, limb.tipWorld.y - socket.y) / Math.max(1, limb.maxReach),
        0,
        1
      );
      limb.tension = 0;

      if (limb.phaseTimer >= NEUROPHAGE_CONFIG.limbReleaseDuration) {
        limb.state = 'extending';
        limb.phaseTimer = 0;
        limb.targetAnchorWorld = chooseNextAnchorTarget(
          world,
          org,
          limb,
          socket,
          drive.dirX,
          drive.dirY,
          drive.driveStrength
        );
      }
    } else if (limb.state === 'extending') {
      const extendSpeed =
        NEUROPHAGE_CONFIG.limbExtendRate *
        (0.65 + 0.35 * limb.integrity) *
        contractionScale;
      const stepFactor = clamp(dt * extendSpeed, 0, 1);
      limb.tipWorld.x = lerp(limb.tipWorld.x, limb.targetAnchorWorld.x, stepFactor);
      limb.tipWorld.y = lerp(limb.tipWorld.y, limb.targetAnchorWorld.y, stepFactor);

      const curDx = limb.tipWorld.x - socket.x;
      const curDy = limb.tipWorld.y - socket.y;
      const curDist = Math.hypot(curDx, curDy);
      if (curDist > limb.maxReach) {
        const s = limb.maxReach / curDist;
        limb.tipWorld.x = socket.x + curDx * s;
        limb.tipWorld.y = socket.y + curDy * s;
      }
      limb.extension = clamp(curDist / Math.max(1, limb.maxReach), 0, 1);
      limb.tension = 0.08;

      const distToTarget = Math.hypot(
        limb.targetAnchorWorld.x - limb.tipWorld.x,
        limb.targetAnchorWorld.y - limb.tipWorld.y
      );
      if (distToTarget < 6.5 || limb.phaseTimer > 0.24) {
        const clampedAnchor = clampToArena(world, limb.tipWorld.x, limb.tipWorld.y, 4);
        limb.anchorWorld.x = clampedAnchor.x;
        limb.anchorWorld.y = clampedAnchor.y;
        limb.tipWorld.x = clampedAnchor.x;
        limb.tipWorld.y = clampedAnchor.y;
        limb.state = 'anchored';
        limb.phaseTimer = 0;
        anchoredCount += 1;
      }
    } else {
      limb.state = 'extending';
      limb.phaseTimer = 0;
      limb.targetAnchorWorld = chooseNextAnchorTarget(
        world,
        org,
        limb,
        socket,
        drive.dirX,
        drive.dirY,
        drive.driveStrength
      );
    }

    const chordX = limb.tipWorld.x - socket.x;
    const chordY = limb.tipWorld.y - socket.y;
    const chordLen = Math.hypot(chordX, chordY);
    const perpX = chordLen > 1e-4 ? -chordY / chordLen : 0;
    const perpY = chordLen > 1e-4 ? chordX / chordLen : 0;
    const slackArch = (1 - limb.tension * 0.72) * (6.5 + Math.sin(world.time * 4.2 + limb.id * 1.3) * 2.2) * limb.bendBias;
    const targetMidX = (socket.x + limb.tipWorld.x) * 0.5 + perpX * slackArch;
    const targetMidY = (socket.y + limb.tipWorld.y) * 0.5 + perpY * slackArch;
    const midSmooth = 1 - Math.exp(-18 * dt);
    limb.midWorld.x = lerp(limb.midWorld.x, targetMidX, midSmooth);
    limb.midWorld.y = lerp(limb.midWorld.y, targetMidY, midSmooth);
  }

  const functionalLimbs = countFunctionalLimbs(org);
  if (drive.driveStrength > 0.05) {
    const pulseWave = 0.65 + 0.35 * Math.sin(org.deformation.pulsePhase * 2.2);
    const residualScale = functionalLimbs === 0 ? 1.0 : functionalLimbs <= 2 ? 0.45 : 0.14;
    const residualMag =
      NEUROPHAGE_CONFIG.residualDragForce *
      residualScale *
      drive.driveStrength *
      contractionScale *
      pulseWave;
    forceX += drive.dirX * residualMag;
    forceY += drive.dirY * residualMag;

    if (Math.abs(balance.balanceSkew) > 0.06 && functionalLimbs > 0) {
      const driftPerpX = -drive.dirY;
      const driftPerpY = drive.dirX;
      const driftMag = balance.balanceSkew * drive.driveStrength * 92 * contractionScale;
      forceX += driftPerpX * driftMag;
      forceY += driftPerpY * driftMag;
      limbTorque += balance.balanceSkew * drive.driveStrength * 520 * contractionScale;
    }
  }

  const speed = Math.hypot(org.vx, org.vy);
  const dragCoeff =
    NEUROPHAGE_CONFIG.linearViscousDrag +
    speed * NEUROPHAGE_CONFIG.quadraticViscousDrag +
    (functionalLimbs === 0 ? 1.65 : 0);
  const dragX = -org.vx * dragCoeff;
  const dragY = -org.vy * dragCoeff;

  const netForceX = forceX + dragX;
  const netForceY = forceY + dragY;
  const ax = netForceX / org.mass;
  const ay = netForceY / org.mass;

  org.vx += ax * dt;
  org.vy += ay * dt;

  const integritySpeedCap =
    NEUROPHAGE_CONFIG.maxSpeed *
    (0.24 + 0.76 * clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1)) *
    contractionScale;
  const nextSpeed = Math.hypot(org.vx, org.vy);
  const cap = org.attack.phase === 'active' && org.attack.expression === 'lunge'
    ? Math.max(integritySpeedCap, 250)
    : integritySpeedCap;
  if (nextSpeed > cap && nextSpeed > 1e-4) {
    const s = cap / nextSpeed;
    org.vx *= s;
    org.vy *= s;
  }

  org.x += org.vx * dt;
  org.y += org.vy * dt;
  enforceArenaBoundaries(world, org);

  let steeringTorque = 0;
  if (drive.targetAngle !== null) {
    const err = angleDiff(org.angle, drive.targetAngle);
    const turnAuthority =
      (0.22 + 0.78 * clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1)) *
      contractionScale;
    steeringTorque = err * 1550 * turnAuthority;
  }

  const angularDrag = -org.angularVelocity * NEUROPHAGE_CONFIG.angularDamping * org.momentOfInertia;
  const totalTorque = limbTorque + steeringTorque + angularDrag;
  const angularAccel = totalTorque / org.momentOfInertia;
  org.angularVelocity = clamp(
    org.angularVelocity + angularAccel * dt,
    -NEUROPHAGE_CONFIG.maxAngularSpeed,
    NEUROPHAGE_CONFIG.maxAngularSpeed
  );
  org.angle = wrapAngle(org.angle + org.angularVelocity * dt);

  org.lastTraction = totalTraction;
  org.lastTorque = totalTorque;
  org.lastNetForceX = netForceX;
  org.lastNetForceY = netForceY;

  updateBodyDeformation(org, ax, ay, dt);
}

function updateBodyDeformation(
  org: OrganismState,
  ax: number,
  ay: number,
  dt: number
): void {
  const def = org.deformation;
  const speed = Math.hypot(org.vx, org.vy);
  const accelMag = Math.hypot(ax, ay);

  def.pulsePhase += dt * (2.6 + (org.venom.poisonActive ? 2.4 : 0) + (speed / 120));

  let targetStretchX = 1 + clamp(speed * 0.0014 + accelMag * 0.00018, 0, 0.24);
  if (org.attack.phase === 'preparing') {
    targetStretchX = 0.86;
    def.compression = lerp(def.compression, 0.55, clamp(dt * 12, 0, 1));
  } else if (org.attack.phase === 'active' && org.attack.expression === 'lunge') {
    targetStretchX = 1.28;
    def.compression = lerp(def.compression, 0, clamp(dt * 14, 0, 1));
  } else {
    def.compression = lerp(def.compression, 0, clamp(dt * 8, 0, 1));
  }

  const targetStretchY = clamp(1 / Math.max(0.75, targetStretchX), 0.78, 1.24);
  const k = 120;
  const c = 15.5;
  const fx = -k * (def.stretchX - targetStretchX) - c * def.velStretchX;
  const fy = -k * (def.stretchY - targetStretchY) - c * def.velStretchY;
  def.velStretchX += fx * dt;
  def.velStretchY += fy * dt;
  def.stretchX = clamp(def.stretchX + def.velStretchX * dt, 0.78, 1.32);
  def.stretchY = clamp(def.stretchY + def.velStretchY * dt, 0.76, 1.26);

  if (speed > 16) {
    def.stretchAngle = lerpAngle(def.stretchAngle, Math.atan2(org.vy, org.vx), clamp(dt * 11, 0, 1));
  } else {
    def.stretchAngle = lerpAngle(def.stretchAngle, org.angle, clamp(dt * 6, 0, 1));
  }

  def.hitFlash = Math.max(0, def.hitFlash - dt * 5.2);
  const recoilDecay = Math.exp(-16 * dt);
  def.recoilX *= recoilDecay;
  def.recoilY *= recoilDecay;
}
