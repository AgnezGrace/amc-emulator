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
  clampPointAlongWallRayInto,
  computeNavWaypointInto,
  hasLineOfSight,
} from './labyrinth';
import {
  computeEffectiveBodyRadius,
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
const WAYPOINT_SCRATCH: Vec2 = { x: 0, y: 0 };

function limbHash(seed: number, stepIndex: number): number {
  const x = Math.sin(seed * 12.9898 + stepIndex * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function resolveNavSteerTargetInto(
  world: NeurophageWorld,
  org: OrganismState,
  goalX: number,
  goalY: number,
  fieldSlot: 'player' | 'bot' | 'scratch',
  dt: number,
  out: Vec2
): Vec2 {
  if (world.walls.length === 0) {
    out.x = goalX;
    out.y = goalY;
    return out;
  }

  const cache = org.navCache;
  cache.repathTimer = Math.max(0, cache.repathTimer - dt);
  const goalMovedSq =
    (goalX - cache.goalX) * (goalX - cache.goalX) +
    (goalY - cache.goalY) * (goalY - cache.goalY);
  const wpDistSq =
    (org.x - cache.waypointX) * (org.x - cache.waypointX) +
    (org.y - cache.waypointY) * (org.y - cache.waypointY);

  if (!cache.valid || cache.repathTimer <= 0 || goalMovedSq > 196 || wpDistSq < 324) {
    computeNavWaypointInto(
      world,
      org.x,
      org.y,
      goalX,
      goalY,
      org.bodyRadius,
      fieldSlot,
      WAYPOINT_SCRATCH
    );
    cache.goalX = goalX;
    cache.goalY = goalY;
    cache.waypointX = WAYPOINT_SCRATCH.x;
    cache.waypointY = WAYPOINT_SCRATCH.y;
    cache.repathTimer = 0.085;
    cache.valid = true;
  }

  out.x = cache.waypointX;
  out.y = cache.waypointY;
  return out;
}

function computeDesiredDriveVector(
  world: NeurophageWorld,
  org: OrganismState,
  opponent: OrganismState,
  dt: number,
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
    out.driveStrength = org.attack.expression === 'lunge' ? 0.52 : 0.14;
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
    out.driveStrength = 0.18;
    out.targetAngle = desiredAngle;
    return out;
  }

  if (org.attack.phase === 'recovering') {
    if (org.intent.kind === 'move') {
      const goalX = org.intent.target.x;
      const goalY = org.intent.target.y;
      const goalDist = Math.hypot(goalX - org.x, goalY - org.y);
      if (goalDist > NEUROPHAGE_CONFIG.arrivalStopRadius) {
        const steer = resolveNavSteerTargetInto(
          world,
          org,
          goalX,
          goalY,
          'scratch',
          dt,
          WAYPOINT_SCRATCH
        );
        const dx = steer.x - org.x;
        const dy = steer.y - org.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-4) {
          out.dirX = dx / dist;
          out.dirY = dy / dist;
          out.driveStrength = 0.44;
          out.targetAngle = Math.atan2(dy, dx);
          return out;
        }
      }
    }
    out.dirX = 0;
    out.dirY = 0;
    out.driveStrength = 0;
    out.targetAngle = null;
    return out;
  }

  if (org.intent.kind === 'attack') {
    const directLos =
      world.walls.length === 0 ||
      hasLineOfSight(world, org.x, org.y, opponent.x, opponent.y, org.bodyRadius * 0.78);

    if (!directLos) {
      const fieldSlot = opponent.side === 'player' ? 'player' : 'bot';
      const steer = resolveNavSteerTargetInto(
        world,
        org,
        opponent.x,
        opponent.y,
        fieldSlot,
        dt,
        WAYPOINT_SCRATCH
      );
      const dx = steer.x - org.x;
      const dy = steer.y - org.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1e-4) {
        out.dirX = dx / dist;
        out.dirY = dy / dist;
        out.driveStrength = 1;
        out.targetAngle = Math.atan2(dy, dx);
        return out;
      }
    }

    const dx = opponent.x - org.x;
    const dy = opponent.y - org.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-4) {
      const dirX = dx / dist;
      const dirY = dy / dist;
      // Hold slightly further back than face-to-face contact to reward spacing over body-sticking
      const idealStop = Math.max(54, org.attack.reach * 0.78);
      const strength =
        dist > idealStop ? 1 : clamp((dist - 40) / Math.max(1, idealStop - 40), 0.14, 0.85);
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
    const goalX = org.intent.target.x;
    const goalY = org.intent.target.y;
    const goalDist = Math.hypot(goalX - org.x, goalY - org.y);
    if (goalDist <= NEUROPHAGE_CONFIG.arrivalStopRadius) {
      const speed = Math.hypot(org.vx, org.vy);
      if (speed < 26) {
        org.intent = { kind: 'idle' };
      }
      out.dirX = 0;
      out.dirY = 0;
      out.driveStrength = 0;
      out.targetAngle = null;
      return out;
    }

    const steer = resolveNavSteerTargetInto(
      world,
      org,
      goalX,
      goalY,
      'scratch',
      dt,
      WAYPOINT_SCRATCH
    );
    const dx = steer.x - org.x;
    const dy = steer.y - org.y;
    const steerDist = Math.hypot(dx, dy);
    if (steerDist <= 1e-4) {
      out.dirX = 0;
      out.dirY = 0;
      out.driveStrength = 0;
      out.targetAngle = null;
      return out;
    }

    const steeringToFinal = Math.hypot(steer.x - goalX, steer.y - goalY) < 6;
    const slowScale = steeringToFinal
      ? clamp(
          (goalDist - NEUROPHAGE_CONFIG.arrivalStopRadius) /
            Math.max(1, NEUROPHAGE_CONFIG.arrivalSlowRadius - NEUROPHAGE_CONFIG.arrivalStopRadius),
          0.26,
          1
        )
      : 1;
    out.dirX = dx / steerDist;
    out.dirY = dy / steerDist;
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

  const restFactor = driveStrength > 0.08 ? 0.74 : limb.restDistFactor;
  const restDist = limb.maxReach * restFactor;
  let targetX = socket.x + natX * restDist;
  let targetY = socket.y + natY * restDist;

  // Predictive velocity + drive lead so tentacles reach forward into motion & turns
  const strideLead = driveStrength > 0.06 ? limb.maxReach * 0.36 * driveStrength : 0;
  const velLeadTime = 0.13;
  targetX += dirX * strideLead + org.vx * velLeadTime;
  targetY += dirY * strideLead + org.vy * velLeadTime;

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

  const relX = targetX - socket.x;
  const relY = targetY - socket.y;
  const relDist = Math.hypot(relX, relY);
  const maxStepReach = limb.maxReach * 0.94;
  if (relDist > maxStepReach && relDist > 1e-4) {
    const scale = maxStepReach / relDist;
    targetX = socket.x + relX * scale;
    targetY = socket.y + relY * scale;
  }

  return world.walls.length > 0
    ? clampPointAlongWallRayInto(world, org.x, org.y, targetX, targetY, 2.2, out)
    : clampToArenaInto(world, targetX, targetY, 4, out);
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
  if (world.walls.length > 0) {
    clampPointAlongWallRayInto(world, org.x, org.y, limb.tipWorld.x, limb.tipWorld.y, 2.0, limb.tipWorld);
  }
  limb.stepStartWorld.x = limb.tipWorld.x;
  limb.stepStartWorld.y = limb.tipWorld.y;
  limb.stepProgress = 0;
  limb.liftHeight = 0;

  const speedRatio = clamp(speed / NEUROPHAGE_CONFIG.maxSpeed, 0, 1);
  const baseDur = lerp(
    NEUROPHAGE_CONFIG.limbStepMaxDuration,
    NEUROPHAGE_CONFIG.limbStepMinDuration,
    speedRatio
  );
  const agilityScale = Math.max(0.45, (0.68 + 0.32 * limb.integrity) * contractionScale);
  limb.stepDuration = clamp(baseDur / agilityScale, 0.055, 0.24);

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

function beginIdleProbeStep(
  world: NeurophageWorld,
  org: OrganismState,
  limb: Appendage,
  socket: Vec2,
  hashStep: number
): void {
  limb.state = 'extending';
  limb.phaseTimer = 0;
  limb.tension = 0.09;
  limb.stepStartWorld.x = limb.tipWorld.x;
  limb.stepStartWorld.y = limb.tipWorld.y;
  limb.stepProgress = 0;
  limb.liftHeight = 0;
  limb.stepDuration = 0.42 + limbHash(limb.visualSeed, hashStep) * 0.24;

  const angleJitter = (limbHash(limb.visualSeed + 2.13, hashStep) - 0.5) * 0.42;
  const probeAngle = org.angle + limb.mountAngle + angleJitter;
  const targetFactor =
    limb.spontaneousKind === 'stretch'
      ? clamp(limb.restDistFactor + 0.16, 0.52, 0.88)
      : clamp(limb.restDistFactor - 0.14, 0.42, 0.78);
  const probeDist = limb.maxReach * targetFactor;

  const rawX = socket.x + Math.cos(probeAngle) * probeDist;
  const rawY = socket.y + Math.sin(probeAngle) * probeDist;
  if (world.walls.length > 0) {
    clampPointAlongWallRayInto(world, org.x, org.y, rawX, rawY, 2.2, limb.targetAnchorWorld);
  } else {
    clampToArenaInto(world, rawX, rawY, 4, limb.targetAnchorWorld);
  }
}

function spawnSlimeResidue(
  world: NeurophageWorld,
  x: number,
  y: number,
  radius: number,
  angle: number,
  stretch: number,
  side: OrganismState['side'],
  duration = 1.25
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
  slot.maxAge = duration;
  slot.side = side;
}

function spawnFeedingDropletDeterministic(
  world: NeurophageWorld,
  x: number,
  y: number,
  tone: 'player' | 'enemy',
  hashStep: number
): void {
  for (let i = 0; i < world.droplets.length; i += 1) {
    const d = world.droplets[i];
    if (d.active) {
      continue;
    }
    const a = limbHash(hashStep + 0.7, i) * Math.PI * 2;
    const spd = 18 + limbHash(hashStep + 1.9, i) * 34;
    d.active = true;
    d.x = x + (limbHash(hashStep + 2.3, i) - 0.5) * 8;
    d.y = y + (limbHash(hashStep + 3.1, i) - 0.5) * 8;
    d.vx = Math.cos(a) * spd;
    d.vy = Math.sin(a) * spd;
    d.radius = 1.6 + limbHash(hashStep + 4.7, i) * 2.1;
    d.age = 0;
    d.maxAge = 0.42 + limbHash(hashStep + 5.9, i) * 0.25;
    d.tone = tone;
    return;
  }
}

function stepSpontaneousLimbGesture(
  org: OrganismState,
  limb: Appendage,
  dt: number
): { env: number; justStarted: boolean; hashIdx: number } {
  const speedScale = 1 + org.feeding.intensity * 1.35 + (org.venom.poisonActive ? 0.85 : 0);
  limb.peristalsisPhase = (limb.peristalsisPhase + dt * limb.peristalsisSpeed * speedScale) % 1;
  limb.spontaneousElapsed += dt;
  limb.spontaneousTimer -= dt;

  const hashIdx = Math.floor(
    org.deformation.breathPhase * 3.7 + limb.visualSeed * 13.1 + limb.peristalsisPhase * 7.0
  );
  let justStarted = false;

  if (limb.spontaneousTimer <= 0) {
    const rKind = limbHash(limb.visualSeed, hashIdx);
    const rDur = limbHash(limb.visualSeed + 1.7, hashIdx);
    const rCooldown = limbHash(limb.visualSeed + 3.9, hashIdx);
    const rAmp = limbHash(limb.visualSeed + 5.3, hashIdx);

    if (rKind < 0.34) limb.spontaneousKind = 'curl';
    else if (rKind < 0.64) limb.spontaneousKind = 'stretch';
    else if (rKind < 0.88) limb.spontaneousKind = 'twist';
    else limb.spontaneousKind = 'none';

    limb.spontaneousDuration = 0.65 + rDur * 1.0;
    limb.spontaneousElapsed = 0;
    limb.spontaneousAmp = 0.55 + rAmp * 0.45;
    limb.spontaneousTimer = limb.spontaneousDuration + 0.45 + rCooldown * 1.4;
    justStarted = limb.spontaneousKind !== 'none';
  }

  if (limb.spontaneousKind === 'none' || limb.spontaneousElapsed >= limb.spontaneousDuration) {
    return { env: 0, justStarted: false, hashIdx };
  }
  const u = clamp(limb.spontaneousElapsed / Math.max(0.05, limb.spontaneousDuration), 0, 1);
  return { env: Math.sin(u * Math.PI) * limb.spontaneousAmp, justStarted, hashIdx };
}

function stepFeedingDynamics(
  world: NeurophageWorld,
  org: OrganismState,
  opponent: OrganismState,
  dt: number
): void {
  const feed = org.feeding;
  const limbs = org.limbs;

  if (!org.alive) {
    feed.active = false;
    feed.intensity = Math.max(0, feed.intensity - dt * 2.0);
    feed.engorgement = Math.max(0, feed.engorgement - dt * 1.4);
    for (let i = 0; i < limbs.length; i += 1) {
      limbs[i].coilWeight = Math.max(0, limbs[i].coilWeight - dt * 4.5);
    }
    return;
  }

  if (!feed.active) {
    for (let i = 0; i < limbs.length; i += 1) {
      if (limbs[i].coilWeight > 0) {
        limbs[i].coilWeight = Math.max(0, limbs[i].coilWeight - dt * 4.5);
      }
    }
    return;
  }

  feed.phaseTimer += dt;
  let targetCoil = 0;

  if (feed.isLethal) {
    feed.pullProgress = clamp(feed.phaseTimer / 1.55, 0, 1);
    const u = feed.pullProgress;

    if (!opponent.alive) {
      feed.preyPos.x = opponent.x;
      feed.preyPos.y = opponent.y;

      if (u < 0.24) {
        feed.intensity = 1.0;
      } else if (u < 0.88) {
        const pullFactor = 1 - Math.exp(-3.2 * dt);
        opponent.x = lerp(opponent.x, org.x, pullFactor);
        opponent.y = lerp(opponent.y, org.y, pullFactor);
        opponent.vx *= 0.82;
        opponent.vy *= 0.82;
        enforceArenaBoundaries(world, opponent);
        feed.preyPos.x = opponent.x;
        feed.preyPos.y = opponent.y;

        feed.engorgement = Math.min(1, feed.engorgement + dt * 0.95);
        feed.intensity = 0.88 + 0.12 * Math.sin(feed.phaseTimer * 9.0);

        const dragDist = Math.hypot(opponent.x - org.x, opponent.y - org.y);
        if (dragDist > 4 && Math.floor((feed.phaseTimer - dt) * 14) !== Math.floor(feed.phaseTimer * 14)) {
          const hashStep = feed.phaseTimer * 17.3 + (org.side === 'player' ? 1.1 : 5.7);
          const dragAngle = Math.atan2(org.y - opponent.y, org.x - opponent.x);
          spawnSlimeResidue(
            world,
            opponent.x + (limbHash(hashStep, 1) - 0.5) * 8,
            opponent.y + (limbHash(hashStep, 2) - 0.5) * 8,
            2.2 + limbHash(hashStep, 3) * 1.6,
            dragAngle,
            1.45,
            opponent.side,
            1.35
          );
          spawnFeedingDropletDeterministic(world, opponent.x, opponent.y, opponent.side, hashStep);
        }
      } else {
        feed.engorgement *= Math.exp(-0.85 * dt);
        feed.intensity *= Math.exp(-1.1 * dt);
      }
    } else {
      feed.engorgement *= Math.exp(-0.85 * dt);
      feed.intensity *= Math.exp(-1.1 * dt);
    }

    targetCoil = u < 0.34 ? clamp(u / 0.28, 0, 1) : u < 0.85 ? 1 : clamp(1 - (u - 0.85) / 0.15, 0, 1);

    if (feed.phaseTimer > 2.2 && feed.engorgement < 0.03 && feed.intensity < 0.03) {
      feed.active = false;
      feed.isLethal = false;
      feed.engorgement = 0;
      feed.intensity = 0;
      feed.coilingLimbIds.length = 0;
    }
  } else {
    feed.pullProgress = clamp(feed.phaseTimer / 0.42, 0, 1);
    const u = feed.pullProgress;
    targetCoil = u < 0.65 ? Math.sin((u / 0.65) * Math.PI) * 0.78 : 0;
    feed.engorgement *= Math.exp(-1.15 * dt);
    feed.intensity *= Math.exp(-1.35 * dt);

    if (feed.phaseTimer > 0.42 && feed.engorgement < 0.02 && feed.intensity < 0.02) {
      feed.active = false;
      feed.engorgement = 0;
      feed.intensity = 0;
      feed.coilingLimbIds.length = 0;
    }
  }

  const preyR = !opponent.alive ? computeEffectiveBodyRadius(opponent) * 0.95 : 7.5;
  const toPreyAngle = Math.atan2(feed.preyPos.y - org.y, feed.preyPos.x - org.x);

  for (let i = 0; i < limbs.length; i += 1) {
    const limb = limbs[i];
    const coilIndex = feed.coilingLimbIds.indexOf(limb.id);
    if (coilIndex >= 0 && limb.state !== 'severed' && targetCoil > 0.01) {
      const sideSign = coilIndex % 2 === 0 ? 1 : -1;
      const wrapAngle = toPreyAngle + sideSign * (1.25 + feed.pullProgress * 0.85 + Math.floor(coilIndex / 2) * 0.45);
      limb.coilTarget.x = feed.preyPos.x + Math.cos(wrapAngle) * preyR;
      limb.coilTarget.y = feed.preyPos.y + Math.sin(wrapAngle) * preyR;
      limb.coilWeight = lerp(limb.coilWeight, targetCoil, clamp(dt * (feed.isLethal ? 12 : 16), 0, 1));
    } else {
      limb.coilWeight = Math.max(0, limb.coilWeight - dt * 5.2);
    }
  }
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
      limb.midVel.x = 0;
      limb.midVel.y = 0;
      limb.whipWorld.x = limb.socketWorld.x;
      limb.whipWorld.y = limb.socketWorld.y;
      limb.whipVel.x = 0;
      limb.whipVel.y = 0;
      limb.tipCurl = 0;
      limb.tipCurlVel = 0;
      limb.coilWeight = 0;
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

  stepFeedingDynamics(world, org, opponent, dt);

  const drive = computeDesiredDriveVector(world, org, opponent, dt, DRIVE_SCRATCH);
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
  const isStationaryIdle =
    org.alive && drive.driveStrength < 0.05 && currentSpeed < 16 && !org.feeding.active;
  const animClock = world.time + org.deformation.breathPhase * 0.25;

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
      limb.midVel.x = 0;
      limb.midVel.y = 0;
      limb.whipWorld.x = socket.x;
      limb.whipWorld.y = socket.y;
      limb.whipVel.x = 0;
      limb.whipVel.y = 0;
      limb.tipCurl = 0;
      limb.tipCurlVel = 0;
      limb.coilWeight = 0;
      continue;
    }

    limb.phaseTimer += dt;
    const gesture = stepSpontaneousLimbGesture(org, limb, dt);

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
      const wallBlocked =
        world.walls.length > 0 &&
        !hasLineOfSight(world, org.x, org.y, limb.anchorWorld.x, limb.anchorWorld.y, 1.5);
      const tooCramped = dist < org.bodyRadius * 0.56 && drive.driveStrength > 0.12;
      const strideThreshold =
        limb.maxReach *
        (drive.driveStrength > 0.1 ? NEUROPHAGE_CONFIG.limbStepTriggerRatio : 0.58);
      const strideExceeded = footError > strideThreshold;
      const trailingBehind =
        drive.driveStrength > 0.12 && alignment < -0.24 && dist > limb.maxReach * 0.4;

      const otherGroupSwinging = limb.gaitGroup === 0 ? swingingGroup1 : swingingGroup0;
      const gaitAllowed = otherGroupSwinging === 0 || balance.functionalCount <= 3;
      const canStep =
        overStretched || wallBlocked || ((anchoredCount > 2 || balance.functionalCount <= 2) && gaitAllowed);

      const idleProbeTrigger =
        isStationaryIdle &&
        gesture.justStarted &&
        (limb.spontaneousKind === 'stretch' || limb.spontaneousKind === 'curl') &&
        anchoredCount >= 5 &&
        otherGroupSwinging === 0;

      if (idleProbeTrigger) {
        anchoredCount = Math.max(0, anchoredCount - 1);
        if (limb.gaitGroup === 0) swingingGroup0 += 1;
        else swingingGroup1 += 1;
        beginIdleProbeStep(world, org, limb, socket, gesture.hashIdx);
      } else if ((overStretched || wallBlocked || tooCramped || strideExceeded || trailingBehind) && canStep) {
        anchoredCount = Math.max(0, anchoredCount - 1);
        if (limb.gaitGroup === 0) swingingGroup0 += 1;
        else swingingGroup1 += 1;
        beginLimbStep(world, org, limb, socket, drive, currentSpeed, contractionScale);
      } else {
        if (world.walls.length > 0) {
          clampPointAlongWallRayInto(
            world,
            org.x,
            org.y,
            limb.anchorWorld.x,
            limb.anchorWorld.y,
            2.0,
            limb.anchorWorld
          );
        }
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
            const brakeScale = 3.8 * limb.integrity * grip * contractionScale;
            limbFx = -org.vx * brakeScale * 0.42;
            limbFy = -org.vy * brakeScale * 0.42;
            limb.tension = clamp(currentSpeed / 180, 0.12, 0.72);
          } else {
            const restDist = limb.maxReach * limb.restDistFactor;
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
      const stepRateScale = limb.stepDuration > 0.28 && drive.driveStrength > 0.2 ? 2.8 : 1;
      limb.stepProgress = clamp(
        limb.stepProgress + (dt * stepRateScale) / Math.max(0.045, limb.stepDuration),
        0,
        1
      );
      const u = limb.stepProgress;
      const ease = u * u * (3 - 2 * u);
      const lift = Math.sin(u * Math.PI);
      limb.liftHeight = lift;

      const startToEndX = limb.targetAnchorWorld.x - limb.stepStartWorld.x;
      const startToEndY = limb.targetAnchorWorld.y - limb.stepStartWorld.y;
      const stepDist = Math.hypot(startToEndX, startToEndY);
      const sweepPerpX = stepDist > 1e-4 ? (-startToEndY / stepDist) * limb.bendBias : 0;
      const sweepPerpY = stepDist > 1e-4 ? (startToEndX / stepDist) * limb.bendBias : 0;
      const sweepMag = Math.min(9.5, stepDist * 0.22) * lift;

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
      if (world.walls.length > 0) {
        clampPointAlongWallRayInto(world, org.x, org.y, limb.tipWorld.x, limb.tipWorld.y, 2.0, limb.tipWorld);
      }
      limb.extension = clamp(curDist / Math.max(1, limb.maxReach), 0, 1);
      limb.tension = 0.06 + lift * 0.14;

      if (limb.stepProgress >= 1) {
        if (world.walls.length > 0) {
          clampPointAlongWallRayInto(
            world,
            org.x,
            org.y,
            limb.tipWorld.x,
            limb.tipWorld.y,
            2.0,
            limb.anchorWorld
          );
        } else {
          clampToArenaInto(world, limb.tipWorld.x, limb.tipWorld.y, 4, limb.anchorWorld);
        }
        limb.tipWorld.x = limb.anchorWorld.x;
        limb.tipWorld.y = limb.anchorWorld.y;
        limb.state = 'anchored';
        limb.phaseTimer = 0;
        limb.liftHeight = 0;
        anchoredCount += 1;

        if (currentSpeed > 32 && nextRandom(world) < 0.58) {
          spawnSlimeResidue(
            world,
            limb.anchorWorld.x,
            limb.anchorWorld.y,
            1.3 + nextRandom(world) * 1.1,
            Math.atan2(org.vy, org.vx),
            1.2 + clamp(currentSpeed / 240, 0, 0.9),
            org.side,
            1.05 + nextRandom(world) * 0.55
          );
        }
      }
    } else {
      beginLimbStep(world, org, limb, socket, drive, currentSpeed, contractionScale);
    }

    // Apply feeding coil pull toward prey target without perturbing anchorWorld
    if (limb.coilWeight > 0.01) {
      const blend = org.feeding.isLethal ? limb.coilWeight : limb.coilWeight * 0.72;
      const tx = lerp(limb.tipWorld.x, limb.coilTarget.x, blend);
      const ty = lerp(limb.tipWorld.y, limb.coilTarget.y, blend);
      const cdx = tx - socket.x;
      const cdy = ty - socket.y;
      const cDist = Math.hypot(cdx, cdy);
      const maxCoilReach = limb.maxReach * 1.15;
      if (cDist > maxCoilReach && cDist > 1e-4) {
        const scale = maxCoilReach / cDist;
        limb.tipWorld.x = socket.x + cdx * scale;
        limb.tipWorld.y = socket.y + cdy * scale;
      } else {
        limb.tipWorld.x = tx;
        limb.tipWorld.y = ty;
      }
      if (world.walls.length > 0) {
        clampPointAlongWallRayInto(world, org.x, org.y, limb.tipWorld.x, limb.tipWorld.y, 2.0, limb.tipWorld);
      }
    }

    // Independent multi-frequency tentacle waves, delayed directional inertia, spontaneous gestures, & 2nd-order springs
    const chordX = limb.tipWorld.x - socket.x;
    const chordY = limb.tipWorld.y - socket.y;
    const chordLen = Math.hypot(chordX, chordY);
    const invChord = chordLen > 1e-4 ? 1 / chordLen : 0;
    const perpX = -chordY * invChord;
    const perpY = chordX * invChord;

    const segLen = limb.maxReach * 0.62;
    const halfChord = Math.min(chordLen * 0.5, segLen * 0.98);
    const ikArch = Math.sqrt(Math.max(0, segLen * segLen - halfChord * halfChord)) * 0.68;

    const speedWaveBoost = 1 + clamp(currentSpeed / 190, 0, 0.85) + org.feeding.intensity * 0.75;
    const primaryWave = Math.sin(animClock * limb.oscFreq * speedWaveBoost + limb.phaseOffset);
    const secondaryWave = Math.sin(animClock * limb.subOscFreq + limb.visualSeed * 3.7);
    const waveVal = primaryWave * 0.65 + secondaryWave * 0.45;
    const whipWaveVal =
      Math.sin(animClock * limb.oscFreq * speedWaveBoost + limb.phaseOffset - 1.65) * 0.7 +
      Math.sin(animClock * limb.subOscFreq + limb.visualSeed * 3.7 - 1.1) * 0.42;

    const slackFactor = 1.0 - limb.tension * 0.34;
    const def = org.deformation;
    const spanLen = Math.min(chordLen, limb.maxReach);
    const rotLagMid = -def.headingLag * spanLen * 0.34;
    const rotLagWhip = -def.headingLag * spanLen * 0.56;
    const inertiaX = -org.vx * 0.045 - (org.vx - def.lagVelX) * 0.14;
    const inertiaY = -org.vy * 0.045 - (org.vy - def.lagVelY) * 0.14;
    const velPerpSway = clamp(inertiaX * perpX + inertiaY * perpY, -14, 14);

    let archScale = 1.0;
    let gestureMidPerp = 0;
    let gestureWhipPerp = 0;
    let gestureWhipInward = 0;
    let gestureTipCurl = 0;

    if (gesture.env > 0.01) {
      if (limb.spontaneousKind === 'curl') {
        gestureWhipPerp = 9.5 * limb.bendBias * gesture.env;
        gestureWhipInward = -chordLen * 0.12 * gesture.env;
        gestureTipCurl = 1.05 * limb.bendBias * gesture.env;
      } else if (limb.spontaneousKind === 'stretch') {
        archScale = 1 - 0.35 * gesture.env;
        gestureTipCurl = -0.32 * limb.bendBias * gesture.env;
      } else if (limb.spontaneousKind === 'twist') {
        gestureMidPerp = 8.5 * limb.bendBias * gesture.env;
        gestureWhipPerp = -12.5 * limb.bendBias * gesture.env;
        gestureTipCurl = -0.9 * limb.bendBias * gesture.env;
      }
    }

    let coilBowMid = 0;
    let coilBowWhip = 0;
    let coilTipBias = 0;
    if (limb.coilWeight > 0.02) {
      const coilSign = limb.id % 2 === 0 ? 1 : -1;
      coilBowMid = coilSign * 11 * limb.coilWeight;
      coilBowWhip = -coilSign * 14 * limb.coilWeight;
      coilTipBias = coilSign * 1.15 * limb.coilWeight;
    }

    let attackCurlBias = 0;
    if (
      (org.attack.phase === 'preparing' ||
        org.attack.phase === 'committed' ||
        org.attack.phase === 'active') &&
      Math.cos(limb.mountAngle) > 0.2
    ) {
      attackCurlBias = limb.bendBias * (org.attack.phase === 'preparing' ? 0.55 : -0.45);
    }

    const midWave = waveVal * (6.8 * slackFactor + limb.liftHeight * 4.8);
    const midArchOffset =
      (ikArch * archScale + limb.liftHeight * 14.5) * limb.bendBias +
      midWave +
      velPerpSway * 0.45 +
      rotLagMid +
      gestureMidPerp +
      coilBowMid;
    const targetMidX = socket.x + chordX * 0.34 + perpX * midArchOffset;
    const targetMidY = socket.y + chordY * 0.34 + perpY * midArchOffset;

    const midK = limb.springK * 1.35;
    const midC = limb.springC * 1.22;
    const midAx = (targetMidX - limb.midWorld.x) * midK - limb.midVel.x * midC;
    const midAy = (targetMidY - limb.midWorld.y) * midK - limb.midVel.y * midC;
    limb.midVel.x = clamp(limb.midVel.x + midAx * dt, -950, 950);
    limb.midVel.y = clamp(limb.midVel.y + midAy * dt, -950, 950);
    limb.midWorld.x += limb.midVel.x * dt;
    limb.midWorld.y += limb.midVel.y * dt;

    const mdx = limb.midWorld.x - targetMidX;
    const mdy = limb.midWorld.y - targetMidY;
    const mErr = Math.hypot(mdx, mdy);
    const maxMidDeviation = limb.maxReach * 0.44;
    if (mErr > maxMidDeviation && mErr > 1e-4) {
      const clampM = maxMidDeviation / mErr;
      limb.midWorld.x = targetMidX + mdx * clampM;
      limb.midWorld.y = targetMidY + mdy * clampM;
    }
    if (world.walls.length > 0) {
      clampPointAlongWallRayInto(world, org.x, org.y, limb.midWorld.x, limb.midWorld.y, 1.6, limb.midWorld);
    }

    const whipWave = whipWaveVal * (6.8 * slackFactor + limb.liftHeight * 5.6);
    const whipCounterCurl = -(ikArch * archScale * 0.62 + limb.liftHeight * 7.8) * limb.bendBias;
    const alongDirX = chordLen > 1e-4 ? chordX * invChord : 0;
    const alongDirY = chordLen > 1e-4 ? chordY * invChord : 0;
    const targetWhipX =
      socket.x +
      chordX * 0.7 +
      alongDirX * gestureWhipInward +
      perpX * (whipCounterCurl + whipWave + velPerpSway + rotLagWhip + gestureWhipPerp + coilBowWhip);
    const targetWhipY =
      socket.y +
      chordY * 0.7 +
      alongDirY * gestureWhipInward +
      perpY * (whipCounterCurl + whipWave + velPerpSway + rotLagWhip + gestureWhipPerp + coilBowWhip);

    const whipAx = (targetWhipX - limb.whipWorld.x) * limb.springK - limb.whipVel.x * limb.springC;
    const whipAy = (targetWhipY - limb.whipWorld.y) * limb.springK - limb.whipVel.y * limb.springC;
    limb.whipVel.x = clamp(limb.whipVel.x + whipAx * dt, -1050, 1050);
    limb.whipVel.y = clamp(limb.whipVel.y + whipAy * dt, -1050, 1050);
    limb.whipWorld.x += limb.whipVel.x * dt;
    limb.whipWorld.y += limb.whipVel.y * dt;

    const wdx = limb.whipWorld.x - targetWhipX;
    const wdy = limb.whipWorld.y - targetWhipY;
    const wErr = Math.hypot(wdx, wdy);
    const maxWhipDeviation = limb.maxReach * 0.5;
    if (wErr > maxWhipDeviation && wErr > 1e-4) {
      const clampS = maxWhipDeviation / wErr;
      limb.whipWorld.x = targetWhipX + wdx * clampS;
      limb.whipWorld.y = targetWhipY + wdy * clampS;
    }
    if (world.walls.length > 0) {
      clampPointAlongWallRayInto(world, org.x, org.y, limb.whipWorld.x, limb.whipWorld.y, 1.6, limb.whipWorld);
    }

    const targetTipCurl = clamp(
      -def.headingLag * 0.95 +
        clamp(velPerpSway * 0.045, -0.5, 0.5) +
        Math.sin(limb.phaseOffset + animClock * limb.oscFreq * 0.85) * 0.35 +
        gestureTipCurl +
        coilTipBias +
        attackCurlBias,
      -1.65,
      1.65
    );
    const curlAcc = (targetTipCurl - limb.tipCurl) * 72 - limb.tipCurlVel * 9.5;
    limb.tipCurlVel = clamp(limb.tipCurlVel + curlAcc * dt, -16, 16);
    limb.tipCurl = clamp(limb.tipCurl + limb.tipCurlVel * dt, -1.65, 1.65);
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
      org.side,
      1.05 + nextRandom(world) * 0.55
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
      ? Math.max(integritySpeedCap, NEUROPHAGE_CONFIG.maxSpeed * 1.12)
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
    steeringTorque = err * 2850 * turnAuthority;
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
  def.breathPhase +=
    dt *
    (1.72 +
      clamp(speed / 180, 0, 1.3) +
      org.feeding.intensity * 2.9 +
      (org.venom.poisonActive ? 1.85 : 0));

  def.trailingAngle = lerpAngle(def.trailingAngle, org.angle, 1 - Math.exp(-4.6 * dt));
  def.headingLag = clamp(angleDiff(def.trailingAngle, org.angle), -1.15, 1.15);

  const velLagBlend = 1 - Math.exp(-5.4 * dt);
  def.lagVelX = lerp(def.lagVelX, org.vx, velLagBlend);
  def.lagVelY = lerp(def.lagVelY, org.vy, velLagBlend);

  let targetStretchX =
    1 + clamp(speed * 0.0014 + accelMag * 0.00018, 0, 0.24) + org.feeding.engorgement * 0.08;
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
