import { NEUROPHAGE_CONFIG } from './config';
import {
  angleDiff,
  clamp,
  clampToArenaInto,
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
  computeLimbSocketWorldInto,
  countFunctionalLimbs,
} from './morphology';
import {
  getVenomContractionScale,
  getVenomRecoveryScale,
  getVenomTractionScale,
} from './venom';
import type { Appendage, NeurophageWorld, OrganismState, Vec2 } from './types';

type DriveVector = {
  dirX: number;
  dirY: number;
  driveStrength: number;
  targetAngle: number | null;
};

const DRIVE_SCRATCH: DriveVector = { dirX: 0, dirY: 0, driveStrength: 0, targetAngle: null };
const IDEAL_FOOT_SCRATCH: Vec2 = { x: 0, y: 0 };

function computeDesiredDriveVector(
  org: OrganismState,
  opponent: OrganismState,
  out: DriveVector
): DriveVector {
  if (!org.alive) {
    out.dirX = 0;
    out.dirY = 0;
    out.driveStrength = 0;
    out.targetAngle = null;
    return out;
  }

  if (org.attack.phase === 'committed' || org.attack.phase === 'active') {
    out.dirX = Math.cos(org.attack.lockedAngle);
    out.dirY = Math.sin(org.attack.lockedAngle);
    out.driveStrength = org.attack.expression === 'lunge' ? 0.58 : 0.16;
    out.targetAngle = org.attack.lockedAngle;
    return out;
  }

  if (org.attack.phase === 'preparing') {
    const toOppX = opponent.x - org.x;
    const toOppY = opponent.y - org.y;
    const dist = Math.hypot(toOppX, toOppY);
    const desiredAngle = dist > 1e-4 ? Math.atan2(toOppY, toOppX) : org.angle;
    out.dirX = dist > 1e-4 ? toOppX / dist : 0;
    out.dirY = dist > 1e-4 ? toOppY / dist : 0;
    out.driveStrength = 0.2;
    out.targetAngle = desiredAngle;
    return out;
  }

  if (org.attack.phase === 'recovering') {
    if (org.intent.kind === 'move') {
      const dx = org.intent.target.x - org.x;
      const dy = org.intent.target.y - org.y;
      const dist = Math.hypot(dx, dy);
      if (dist > NEUROPHAGE_CONFIG.arrivalStopRadius) {
        out.dirX = dx / dist;
        out.dirY = dy / dist;
        out.driveStrength = 0.36;
        out.targetAngle = Math.atan2(dy, dx);
        return out;
      }
    }
    out.dirX = 0;
    out.dirY = 0;
    out.driveStrength = 0;
    out.targetAngle = null;
    return out;
  }

  if (org.intent.kind === 'attack') {
    const dx = opponent.x - org.x;
    const dy = opponent.y - org.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-4) {
      const dirX = dx / dist;
      const dirY = dy / dist;
      const idealStop = Math.max(44, org.attack.reach * 0.72);
      const strength =
        dist > idealStop ? 1 : clamp((dist - 34) / Math.max(1, idealStop - 34), 0.2, 0.88);
      out.dirX = dirX;
      out.dirY = dirY;
      out.driveStrength = strength;
      out.targetAngle = Math.atan2(dy, dx);
      return out;
    }
    out.dirX = 0;
    out.dirY = 0;
    out.driveStrength = 0;
    out.targetAngle = null;
    return out;
  }

  if (org.intent.kind === 'move') {
    const dx = org.intent.target.x - org.x;
    const dy = org.intent.target.y - org.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= NEUROPHAGE_CONFIG.arrivalStopRadius) {
      const speed = Math.hypot(org.vx, org.vy);
      if (speed < 20) {
        org.intent = { kind: 'idle' };
      }
      out.dirX = 0;
      out.dirY = 0;
      out.driveStrength = 0;
      out.targetAngle = null;
      return out;
    }
    const slowScale = clamp(
      (dist - NEUROPHAGE_CONFIG.arrivalStopRadius) /
        (NEUROPHAGE_CONFIG.arrivalSlowRadius - NEUROPHAGE_CONFIG.arrivalStopRadius),
      0.26,
      1
    );
    out.dirX = dx / dist;
    out.dirY = dy / dist;
    out.driveStrength = slowScale;
    out.targetAngle = Math.atan2(dy, dx);
    return out;
  }

  out.dirX = 0;
  out.dirY = 0;
  out.driveStrength = 0;
  out.targetAngle = null;
  return out;
}

function computeIdealFootTargetInto(
  world: NeurophageWorld,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  dirX: number,
  dirY: number,
  driveStrength: number,
  withJitter: boolean,
  out: Vec2
): Vec2 {
  const naturalAngle = org.angle + limb.mountAngle;
  const natX = Math.cos(naturalAngle);
  const natY = Math.sin(naturalAngle);

  // Rest stance radiates wide around the spider core
  const restDist = limb.maxReach * (driveStrength > 0.08 ? 0.74 : 0.68);
  let targetX = socket.x + natX * restDist;
  let targetY = socket.y + natY * restDist;

  // Predictive velocity + drive lead so legs reach forward into motion & turns
  const strideLead = driveStrength > 0.06 ? limb.maxReach * 0.34 * driveStrength : 0;
  const velLeadTime = 0.14;
  targetX += dirX * strideLead + org.vx * velLeadTime;
  targetY += dirY * strideLead + org.vy * velLeadTime;

  // Rotational lead when pivoting rapidly
  if (Math.abs(org.angularVelocity) > 0.2) {
    const tangX = -natY;
    const tangY = natX;
    const turnLead = clamp(org.angularVelocity * 0.16, -0.5, 0.5) * limb.maxReach * 0.42;
    targetX += tangX * turnLead;
    targetY += tangY * turnLead;
  }

  if (withJitter) {
    const jitterAngle = (nextRandom(world) - 0.5) * 0.22;
    const dx = targetX - socket.x;
    const dy = targetY - socket.y;
    const cosJ = Math.cos(jitterAngle);
    const sinJ = Math.sin(jitterAngle);
    targetX = socket.x + dx * cosJ - dy * sinJ;
    targetY = socket.y + dx * sinJ + dy * cosJ;
  }

  // Keep target inside reachable radius from socket
  const relX = targetX - socket.x;
  const relY = targetY - socket.y;
  const relDist = Math.hypot(relX, relY);
  const maxStepReach = limb.maxReach * 0.94;
  if (relDist > maxStepReach && relDist > 1e-4) {
    const scale = maxStepReach / relDist;
    targetX = socket.x + relX * scale;
    targetY = socket.y + relY * scale;
  }

  return clampToArenaInto(world, targetX, targetY, 4, out);
}

function beginLimbStep(
  world: NeurophageWorld,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  drive: DriveVector,
  speed: number,
  contractionScale: number
): void {
  limb.state = 'extending';
  limb.phaseTimer = 0;
  limb.tension = 0.08;
  limb.stepStartWorld.x = limb.tipWorld.x;
  limb.stepStartWorld.y = limb.tipWorld.y;
  limb.stepProgress = 0;
  limb.liftHeight = 0;

  // Faster, snappier skitter steps at higher speed; slowed when poisoned or damaged
  const speedRatio = clamp(speed / NEUROPHAGE_CONFIG.maxSpeed, 0, 1);
  const baseDur = lerp(
    NEUROPHAGE_CONFIG.limbStepMaxDuration,
    NEUROPHAGE_CONFIG.limbStepMinDuration,
    speedRatio
  );
  const agilityScale = Math.max(0.45, (0.68 + 0.32 * limb.integrity) * contractionScale);
  limb.stepDuration = clamp(baseDur / agilityScale, 0.072, 0.26);

  computeIdealFootTargetInto(
    world,
    org,
    limb,
    socket,
    drive.dirX,
    drive.dirY,
    drive.driveStrength,
    true,
    limb.targetAnchorWorld
  );
}

function spawnSlimeResidue(
  world: NeurophageWorld,
  x: number,
  y: number,
  radius: number,
  angle: number,
  stretch: number,
  side: OrganismState['side']
): void {
  const pool = world.slimeTrail;
  const len = pool.length;
  if (len === 0) {
    return;
  }
  const slot = pool[world.slimeCursor % len];
  world.slimeCursor = (world.slimeCursor + 1) % len;
  slot.active = true;
  slot.x = x;
  slot.y = y;
  slot.radius = radius;
  slot.angle = angle;
  slot.stretch = stretch;
  slot.age = 0;
  slot.maxAge = 1.05 + nextRandom(world) * 0.55;
  slot.side = side;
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
      limb.stepProgress = 1;
      limb.liftHeight = 0;
      limb.tipWorld.x = limb.socketWorld.x;
      limb.tipWorld.y = limb.socketWorld.y;
      limb.anchorWorld.x = limb.socketWorld.x;
      limb.anchorWorld.y = limb.socketWorld.y;
      limb.midWorld.x = limb.socketWorld.x;
      limb.midWorld.y = limb.socketWorld.y;
      limb.whipWorld.x = limb.socketWorld.x;
      limb.whipWorld.y = limb.socketWorld.y;
      limb.whipVel.x = 0;
      limb.whipVel.y = 0;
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

  const drive = computeDesiredDriveVector(org, opponent, DRIVE_SCRATCH);
  const balance = computeLimbBalance(org);
  const contractionScale = getVenomContractionScale(org);
  const tractionScale = getVenomTractionScale(org);
  const currentSpeed = Math.hypot(org.vx, org.vy);

  let anchoredCount = 0;
  let swingingGroup0 = 0;
  let swingingGroup1 = 0;
  const limbs = org.limbs;
  const limbLen = limbs.length;
  for (let i = 0; i < limbLen; i += 1) {
    const l = limbs[i];
    if (l.state === 'anchored') {
      anchoredCount += 1;
    } else if (l.state === 'extending' || l.state === 'releasing') {
      if (l.gaitGroup === 0) swingingGroup0 += 1;
      else swingingGroup1 += 1;
    }
  }

  let forceX = 0;
  let forceY = 0;
  let limbTorque = 0;
  let totalTraction = 0;
  const midSmooth = 1 - Math.exp(-22 * dt);

  for (let i = 0; i < limbLen; i += 1) {
    const limb = limbs[i];
    const socket = computeLimbSocketWorldInto(
      org.x,
      org.y,
      org.angle,
      org.bodyRadius,
      limb,
      limb.socketWorld
    );

    updateLimbRecovery(org, limb, dt);

    if (limb.state === 'severed' || limb.integrity <= 0.05) {
      limb.state = 'severed';
      limb.integrity = 0;
      limb.tension = 0;
      limb.extension = 0;
      limb.liftHeight = 0;
      limb.tipWorld.x = socket.x;
      limb.tipWorld.y = socket.y;
      limb.midWorld.x = socket.x;
      limb.midWorld.y = socket.y;
      limb.whipWorld.x = socket.x;
      limb.whipWorld.y = socket.y;
      limb.whipVel.x = 0;
      limb.whipVel.y = 0;
      continue;
    }

    limb.phaseTimer += dt;

    if (limb.state === 'anchored') {
      limb.liftHeight = 0;
      const toAnchorX = limb.anchorWorld.x - socket.x;
      const toAnchorY = limb.anchorWorld.y - socket.y;
      const dist = Math.hypot(toAnchorX, toAnchorY);
      const dirToAnchorX = dist > 1e-4 ? toAnchorX / dist : Math.cos(org.angle + limb.mountAngle);
      const dirToAnchorY = dist > 1e-4 ? toAnchorY / dist : Math.sin(org.angle + limb.mountAngle);

      const alignment =
        drive.driveStrength > 0.05
          ? dot2D(dirToAnchorX, dirToAnchorY, drive.dirX, drive.dirY)
          : 0;

      // Compute velocity-predicted ideal foot position to decide whether to step
      computeIdealFootTargetInto(
        world,
        org,
        limb,
        socket,
        drive.dirX,
        drive.dirY,
        drive.driveStrength,
        false,
        IDEAL_FOOT_SCRATCH
      );
      const footError = Math.hypot(
        IDEAL_FOOT_SCRATCH.x - limb.anchorWorld.x,
        IDEAL_FOOT_SCRATCH.y - limb.anchorWorld.y
      );

      const overStretched = dist > limb.maxReach * NEUROPHAGE_CONFIG.limbMaxAnchorStretchRatio;
      const tooCramped = dist < org.bodyRadius * 0.56 && drive.driveStrength > 0.12;
      const strideThreshold =
        limb.maxReach *
        (drive.driveStrength > 0.1 ? NEUROPHAGE_CONFIG.limbStepTriggerRatio : 0.58);
      const strideExceeded = footError > strideThreshold;
      const trailingBehind =
        drive.driveStrength > 0.12 && alignment < -0.24 && dist > limb.maxReach * 0.4;

      const otherGroupSwinging = limb.gaitGroup === 0 ? swingingGroup1 : swingingGroup0;
      const gaitAllowed = otherGroupSwinging === 0 || balance.functionalCount <= 3;
      const canStep = overStretched || ((anchoredCount > 2 || balance.functionalCount <= 2) && gaitAllowed);

      if ((overStretched || tooCramped || strideExceeded || trailingBehind) && canStep) {
        anchoredCount = Math.max(0, anchoredCount - 1);
        if (limb.gaitGroup === 0) swingingGroup0 += 1;
        else swingingGroup1 += 1;
        beginLimbStep(world, org, limb, socket, drive, currentSpeed, contractionScale);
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
          const pullAlign = clamp((alignment + 0.38) / 1.38, 0, 1);
          const pullMag =
            limb.basePullForce *
            limb.integrity *
            grip *
            contractionScale *
            drive.driveStrength *
            (0.35 + 0.65 * pullAlign);

          const blendPullX = dirToAnchorX * 0.48 + drive.dirX * 0.52;
          const blendPullY = dirToAnchorY * 0.48 + drive.dirY * 0.52;
          const blendLen = Math.hypot(blendPullX, blendPullY);
          if (blendLen > 1e-4) {
            limbFx = (blendPullX / blendLen) * pullMag;
            limbFy = (blendPullY / blendLen) * pullMag;
          }
          limb.tension = clamp(0.28 + pullAlign * 0.64 * drive.driveStrength, 0.16, 1);
        } else {
          if (currentSpeed > 4) {
            const brakeScale = 2.8 * limb.integrity * grip * contractionScale;
            limbFx = -org.vx * brakeScale * 0.35;
            limbFy = -org.vy * brakeScale * 0.35;
            limb.tension = clamp(currentSpeed / 160, 0.12, 0.68);
          } else {
            const restDist = limb.maxReach * 0.68;
            const springErr = dist - restDist;
            limbFx = dirToAnchorX * springErr * 1.1 * limb.integrity;
            limbFy = dirToAnchorY * springErr * 1.1 * limb.integrity;
            limb.tension = 0.16;
          }
        }

        forceX += limbFx;
        forceY += limbFy;

        const offsetX = socket.x - org.x;
        const offsetY = socket.y - org.y;
        limbTorque += cross2D(offsetX, offsetY, limbFx, limbFy) * 0.42;
      }
    } else if (limb.state === 'releasing') {
      beginLimbStep(world, org, limb, socket, drive, currentSpeed, contractionScale);
    } else if (limb.state === 'extending') {
      limb.stepProgress = clamp(limb.stepProgress + dt / Math.max(0.045, limb.stepDuration), 0, 1);
      const u = limb.stepProgress;
      // Snappy whip-ease: quick launch, supple snap into plant
      const ease = u * u * (3 - 2 * u);
      const lift = Math.sin(u * Math.PI);
      limb.liftHeight = lift;

      // Expressive outward whip-sweep during mid-swing
      const startToEndX = limb.targetAnchorWorld.x - limb.stepStartWorld.x;
      const startToEndY = limb.targetAnchorWorld.y - limb.stepStartWorld.y;
      const stepDist = Math.hypot(startToEndX, startToEndY);
      const sweepPerpX = stepDist > 1e-4 ? (-startToEndY / stepDist) * limb.bendBias : 0;
      const sweepPerpY = stepDist > 1e-4 ? (startToEndX / stepDist) * limb.bendBias : 0;
      const sweepMag = Math.min(14, stepDist * 0.24) * lift;

      limb.tipWorld.x = lerp(limb.stepStartWorld.x, limb.targetAnchorWorld.x, ease) + sweepPerpX * sweepMag;
      limb.tipWorld.y = lerp(limb.stepStartWorld.y, limb.targetAnchorWorld.y, ease) + sweepPerpY * sweepMag;

      const curDx = limb.tipWorld.x - socket.x;
      const curDy = limb.tipWorld.y - socket.y;
      const curDist = Math.hypot(curDx, curDy);
      if (curDist > limb.maxReach) {
        const s = limb.maxReach / curDist;
        limb.tipWorld.x = socket.x + curDx * s;
        limb.tipWorld.y = socket.y + curDy * s;
      }
      limb.extension = clamp(curDist / Math.max(1, limb.maxReach), 0, 1);
      limb.tension = 0.06 + lift * 0.14;

      if (limb.stepProgress >= 1) {
        clampToArenaInto(world, limb.tipWorld.x, limb.tipWorld.y, 4, limb.anchorWorld);
        limb.tipWorld.x = limb.anchorWorld.x;
        limb.tipWorld.y = limb.anchorWorld.y;
        limb.state = 'anchored';
        limb.phaseTimer = 0;
        limb.liftHeight = 0;
        anchoredCount += 1;

        // Leave tiny glistening mucoid foot-smear when skittering fast
        if (currentSpeed > 32 && nextRandom(world) < 0.58) {
          spawnSlimeResidue(
            world,
            limb.anchorWorld.x,
            limb.anchorWorld.y,
            1.7 + nextRandom(world) * 1.4,
            Math.atan2(org.vy, org.vx),
            1.2 + clamp(currentSpeed / 240, 0, 0.9),
            org.side
          );
        }
      }
    } else {
      beginLimbStep(world, org, limb, socket, drive, currentSpeed, contractionScale);
    }

    // Supple 2-joint S-curve tentacle kinematics:
    // 1) Proximal muscular arch (midWorld at 34% along chord)
    // 2) Distal spring-damped whip joint (whipWorld at 70% along chord with phase-delayed wave & elastic inertia!)
    const chordX = limb.tipWorld.x - socket.x;
    const chordY = limb.tipWorld.y - socket.y;
    const chordLen = Math.hypot(chordX, chordY);
    const invChord = chordLen > 1e-4 ? 1 / chordLen : 0;
    const perpX = -chordY * invChord;
    const perpY = chordX * invChord;

    const segLen = limb.maxReach * 0.62;
    const halfChord = Math.min(chordLen * 0.5, segLen * 0.98);
    const ikArch = Math.sqrt(Math.max(0, segLen * segLen - halfChord * halfChord)) * 0.68;
    const waveFreq = 8.4 + clamp(currentSpeed / 120, 0, 3.2);
    const wavePhase = world.time * waveFreq + limb.phaseOffset;
    const slackFactor = 1.0 - limb.tension * 0.36;

    // Velocity-coupled soft gelatinous inertia sway perpendicular to tentacle
    const velPerpSway = clamp((-org.vx * perpX - org.vy * perpY) * 0.032, -9, 9);

    const midWave = Math.sin(wavePhase) * (6.2 * slackFactor + limb.liftHeight * 4.8);
    const midArchOffset = (ikArch + limb.liftHeight * 14.5) * limb.bendBias + midWave + velPerpSway * 0.45;
    const targetMidX = socket.x + chordX * 0.34 + perpX * midArchOffset;
    const targetMidY = socket.y + chordY * 0.34 + perpY * midArchOffset;
    limb.midWorld.x = lerp(limb.midWorld.x, targetMidX, midSmooth);
    limb.midWorld.y = lerp(limb.midWorld.y, targetMidY, midSmooth);

    // Opposite counter-curl + phase-delayed peristaltic wave creates dramatic sinuous S-whip
    const whipWave = Math.sin(wavePhase - 1.75) * (9.4 * slackFactor + limb.liftHeight * 8.2);
    const whipCounterCurl = -(ikArch * 0.62 + limb.liftHeight * 11.5) * limb.bendBias;
    const targetWhipX = socket.x + chordX * 0.7 + perpX * (whipCounterCurl + whipWave + velPerpSway);
    const targetWhipY = socket.y + chordY * 0.7 + perpY * (whipCounterCurl + whipWave + velPerpSway);

    // Elastic spring-damper on whipWorld: supple flex, whip lag during dashes & sharp turns
    const springK = 165;
    const springC = 13.5;
    const whipAx = (targetWhipX - limb.whipWorld.x) * springK - limb.whipVel.x * springC;
    const whipAy = (targetWhipY - limb.whipWorld.y) * springK - limb.whipVel.y * springC;
    limb.whipVel.x = clamp(limb.whipVel.x + whipAx * dt, -1050, 1050);
    limb.whipVel.y = clamp(limb.whipVel.y + whipAy * dt, -1050, 1050);
    limb.whipWorld.x += limb.whipVel.x * dt;
    limb.whipWorld.y += limb.whipVel.y * dt;

    // Keep whip joint safely bounded near the tentacle span
    const wdx = limb.whipWorld.x - targetWhipX;
    const wdy = limb.whipWorld.y - targetWhipY;
    const wErr = Math.hypot(wdx, wdy);
    const maxWhipDeviation = limb.maxReach * 0.48;
    if (wErr > maxWhipDeviation && wErr > 1e-4) {
      const clampS = maxWhipDeviation / wErr;
      limb.whipWorld.x = targetWhipX + wdx * clampS;
      limb.whipWorld.y = targetWhipY + wdy * clampS;
    }
  }

  // Occasional slimy core trail smear when darting fast
  if (org.alive && currentSpeed > 115 && nextRandom(world) < dt * 7.5) {
    spawnSlimeResidue(
      world,
      org.x + (nextRandom(world) - 0.5) * 6,
      org.y + (nextRandom(world) - 0.5) * 6,
      2.6 + nextRandom(world) * 1.8,
      Math.atan2(org.vy, org.vx),
      1.65 + clamp(currentSpeed / 220, 0, 1.1),
      org.side
    );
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
      const driftMag = balance.balanceSkew * drive.driveStrength * 118 * contractionScale;
      forceX += driftPerpX * driftMag;
      forceY += driftPerpY * driftMag;
      limbTorque += balance.balanceSkew * drive.driveStrength * 580 * contractionScale;
    }
  }

  const dragCoeff =
    NEUROPHAGE_CONFIG.linearViscousDrag +
    currentSpeed * NEUROPHAGE_CONFIG.quadraticViscousDrag +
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
    (0.22 + 0.78 * clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1)) *
    contractionScale;
  const nextSpeed = Math.hypot(org.vx, org.vy);
  const cap =
    org.attack.phase === 'active' && org.attack.expression === 'lunge'
      ? Math.max(integritySpeedCap, 355)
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
      (0.24 + 0.76 * clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1)) *
      contractionScale;
    steeringTorque = err * 2250 * turnAuthority;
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
