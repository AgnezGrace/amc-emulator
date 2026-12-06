import { NEUROPHAGE_CONFIG } from './config';
import { angleDiff, clamp, dot2D, nextRandom } from './arena';
import { resolveStrikeCollision } from './collision';
import {
  computePathDistance,
  hasLineOfSight,
  raycastSegmentAgainstWalls,
} from './labyrinth';
import {
  computeLimbBalance,
  countFunctionalLimbs,
  triggerHitFeedingPulse,
  triggerLethalFeeding,
} from './morphology';
import { applyVenomInjection, consumeVenomOnCommit, getVenomContractionScale } from './venom';
import type {
  AttackExpression,
  NeurophageWorld,
  OrganismState,
  TargetingIntentEvent,
  Vec2,
} from './types';

export function spawnDissolveDroplets(
  world: NeurophageWorld,
  x: number,
  y: number,
  count: number,
  tone: 'player' | 'enemy' | 'venom',
  speedScale = 1
): void {
  let spawned = 0;
  for (let i = 0; i < world.droplets.length && spawned < count; i += 1) {
    const d = world.droplets[i];
    if (d.active) {
      continue;
    }
    const a = nextRandom(world) * Math.PI * 2;
    const spd = (24 + nextRandom(world) * 68) * speedScale;
    d.active = true;
    d.x = x + (nextRandom(world) - 0.5) * 8;
    d.y = y + (nextRandom(world) - 0.5) * 8;
    d.vx = Math.cos(a) * spd;
    d.vy = Math.sin(a) * spd;
    d.radius = 2.0 + nextRandom(world) * 3.1;
    d.age = 0;
    d.maxAge = 0.38 + nextRandom(world) * 0.34;
    d.tone = tone;
    spawned += 1;
  }
}

export function pushSurfaceRipple(
  world: NeurophageWorld,
  x: number,
  y: number,
  kind: 'move' | 'target' | 'hit' | 'venom'
): void {
  if (world.ripples.length >= NEUROPHAGE_CONFIG.maxRipples) {
    world.ripples.shift();
  }
  world.ripples.push({
    x,
    y,
    age: 0,
    maxAge: kind === 'move' ? 0.45 : kind === 'target' ? 0.52 : 0.42,
    kind,
  });
}

export function selectAttackExpression(
  attacker: OrganismState,
  distance: number
): AttackExpression {
  const functional = countFunctionalLimbs(attacker);
  if (distance <= NEUROPHAGE_CONFIG.attackProfiles.lunge.maxTriggerDistance || functional <= 1) {
    return 'lunge';
  }
  if (distance <= NEUROPHAGE_CONFIG.attackProfiles.pierce.maxTriggerDistance) {
    return 'pierce';
  }
  return 'tendril';
}

export function estimateTimeUntilImpact(
  attacker: OrganismState,
  target: OrganismState,
  world?: Pick<NeurophageWorld, 'walls' | 'nav'>
): number {
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const euclidDist = Math.hypot(dx, dy);
  const dist =
    world && world.walls.length > 0
      ? computePathDistance(
          world,
          attacker.x,
          attacker.y,
          target.x,
          target.y,
          target.side === 'player' ? 'player' : 'bot'
        )
      : euclidDist;
  const expr = selectAttackExpression(attacker, euclidDist);
  const profile = NEUROPHAGE_CONFIG.attackProfiles[expr];

  const dirX = euclidDist > 1e-4 ? dx / euclidDist : 1;
  const dirY = euclidDist > 1e-4 ? dy / euclidDist : 0;
  const closingVel = Math.max(0, dot2D(attacker.vx - target.vx, attacker.vy - target.vy, dirX, dirY));
  const balance = computeLimbBalance(attacker);
  const speedRatio = NEUROPHAGE_CONFIG.maxSpeed / 335;
  const crawlSpeed =
    (92 + 158 * clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1)) *
    speedRatio *
    getVenomContractionScale(attacker);
  const effectiveSpeed = Math.max(60, Math.max(crawlSpeed, closingVel));

  const remainingApproach = Math.max(0, dist - profile.reach * 0.86);
  const approachTime = remainingApproach / effectiveSpeed;
  return clamp(approachTime + profile.prepDuration + profile.commitDuration + profile.activeDuration * 0.45, 0.14, 3.2);
}

export function createTargetingIntentEvent(
  world: NeurophageWorld,
  attacker: OrganismState,
  target: OrganismState
): TargetingIntentEvent {
  const dx = target.x - attacker.x;
  const dy = target.y - attacker.y;
  const distance = Math.hypot(dx, dy);
  const incomingAngle = Math.atan2(dy, dx);
  const event: TargetingIntentEvent = {
    id: world.nextEventId,
    timestamp: world.time,
    attackerSide: attacker.side,
    targetSide: target.side,
    attackerPos: { x: attacker.x, y: attacker.y },
    attackerVel: { x: attacker.vx, y: attacker.vy },
    targetPos: { x: target.x, y: target.y },
    distance,
    incomingAngle,
    estimatedImpactTime: estimateTimeUntilImpact(attacker, target, world),
    attackerVenomReady: attacker.venom.ready,
    attackerFunctionalLimbs: countFunctionalLimbs(attacker),
    acknowledgedByBot: false,
  };
  world.nextEventId += 1;
  world.intentEvents.push(event);
  if (world.intentEvents.length > NEUROPHAGE_CONFIG.maxIntentEventLog) {
    world.intentEvents.shift();
  }
  return event;
}

export function canCancelCurrentAttack(org: OrganismState): boolean {
  return (
    org.attack.phase === 'idle' ||
    org.attack.phase === 'orienting' ||
    org.attack.phase === 'preparing'
  );
}

export function setMoveIntent(org: OrganismState, target: Vec2): void {
  if (!org.alive) {
    return;
  }
  if (canCancelCurrentAttack(org)) {
    org.attack.phase = 'idle';
    org.attack.targetSide = null;
    org.attack.extension = 0;
    org.attack.phaseTimer = 0;
  }
  org.intent = { kind: 'move', target: { x: target.x, y: target.y } };
  org.navCache.valid = false;
  org.navCache.repathTimer = 0;
}

export function setAttackIntent(
  org: OrganismState,
  target: OrganismState
): boolean {
  if (!org.alive || !target.alive) {
    return false;
  }
  if (org.attack.phase === 'committed' || org.attack.phase === 'active') {
    return false;
  }
  org.intent = { kind: 'attack', targetSide: target.side };
  org.navCache.valid = false;
  org.navCache.repathTimer = 0;
  if (org.attack.phase === 'idle') {
    const dist = Math.hypot(target.x - org.x, target.y - org.y);
    const expr = selectAttackExpression(org, dist);
    const profile = NEUROPHAGE_CONFIG.attackProfiles[expr];
    org.attack.phase = 'orienting';
    org.attack.expression = expr;
    org.attack.targetSide = target.side;
    org.attack.reach = profile.reach;
    org.attack.phaseTimer = 0;
  }
  return true;
}

export function damageAppendage(
  world: NeurophageWorld,
  defender: OrganismState,
  limbId: number,
  damage: number,
  hitPoint: Vec2
): boolean {
  const limb = defender.limbs[limbId];
  if (!limb || limb.state === 'severed') {
    return false;
  }
  limb.integrity = Math.max(0, limb.integrity - damage);
  limb.recoveryDelay = NEUROPHAGE_CONFIG.limbRecoveryDelayAfterDamage;
  defender.lastDamageTimer = 0;

  if (limb.integrity <= 0.05) {
    limb.integrity = 0;
    limb.state = 'severed';
    limb.tension = 0;
    limb.extension = 0;
    limb.regrowProgress = 0;
    limb.detachFade = 1;
    limb.detachPos = { x: hitPoint.x, y: hitPoint.y };
    spawnDissolveDroplets(world, hitPoint.x, hitPoint.y, 7, defender.side, 1.15);
    world.soundQueue.push('limbSever');
    return true;
  }
  return false;
}

function applyStrikeImpact(
  world: NeurophageWorld,
  attacker: OrganismState,
  defender: OrganismState,
  kind: 'body' | 'limb',
  hitPoint: Vec2,
  limbId: number | null
): void {
  const profile = NEUROPHAGE_CONFIG.attackProfiles[attacker.attack.expression];
  const balance = computeLimbBalance(attacker);
  const attackerStability = 0.72 + 0.28 * clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0, 1);
  const cosA = Math.cos(attacker.attack.lockedAngle);
  const sinA = Math.sin(attacker.attack.lockedAngle);
  const relVelBonus = clamp(
    dot2D(attacker.vx - defender.vx, attacker.vy - defender.vy, cosA, sinA) * 0.0016,
    -0.15,
    0.22
  );
  const effectiveness = clamp(attackerStability + relVelBonus, 0.58, 1.24);
  const venomBonus = attacker.attack.venomInfused ? NEUROPHAGE_CONFIG.venomDirectBonusDamage : 0;

  attacker.hitsLanded += 1;
  defender.lastDamageTimer = 0;
  defender.deformation.hitFlash = 1;
  defender.deformation.recoilX += cosA * 5.2;
  defender.deformation.recoilY += sinA * 5.2;

  // Post-hit recoil separates organisms after impact instead of rewarding face-to-face sticking
  const attackerRecoil = attacker.attack.expression === 'lunge' ? 92 : 42;
  attacker.vx -= cosA * attackerRecoil;
  attacker.vy -= sinA * attackerRecoil;

  for (let i = 0; i < defender.limbs.length; i += 1) {
    if (defender.limbs[i].state === 'severed') {
      defender.limbs[i].recoveryDelay = Math.max(
        defender.limbs[i].recoveryDelay,
        NEUROPHAGE_CONFIG.limbRecoveryDelayAfterDamage * 0.65
      );
    }
  }

  if (kind === 'limb' && limbId !== null) {
    const limbDamage = profile.limbDamage * effectiveness;
    const severed = damageAppendage(world, defender, limbId, limbDamage, hitPoint);
    const glancingVitality =
      (profile.bodyDamage * NEUROPHAGE_CONFIG.glancingBodyDamageRatio + venomBonus * 0.5) *
      effectiveness;
    defender.vitality = Math.max(0, defender.vitality - glancingVitality);
    defender.vx += cosA * profile.knockback * 0.56;
    defender.vy += sinA * profile.knockback * 0.56;
    world.hitstopTimer = Math.max(world.hitstopTimer, severed ? 0.055 : 0.032);
    world.cameraShake = Math.max(world.cameraShake, severed ? 4.4 : 2.6);
    if (!severed) {
      world.soundQueue.push('hitLimb');
    }
    spawnDissolveDroplets(world, hitPoint.x, hitPoint.y, 5, defender.side, 0.9);
  } else {
    const bodyDamage = (profile.bodyDamage + venomBonus) * effectiveness;
    defender.vitality = Math.max(0, defender.vitality - bodyDamage);
    defender.vx += cosA * profile.knockback;
    defender.vy += sinA * profile.knockback;
    world.hitstopTimer = Math.max(world.hitstopTimer, 0.048);
    world.cameraShake = Math.max(world.cameraShake, 4.0);
    world.soundQueue.push('hitBody');
    spawnDissolveDroplets(world, hitPoint.x, hitPoint.y, 7, defender.side, 1.05);

    let closestLimbId: number | null = null;
    let closestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < defender.limbs.length; i += 1) {
      const l = defender.limbs[i];
      if (l.state === 'severed') {
        continue;
      }
      const d = Math.hypot(l.socketWorld.x - hitPoint.x, l.socketWorld.y - hitPoint.y);
      if (d < closestDist) {
        closestDist = d;
        closestLimbId = l.id;
      }
    }
    if (closestLimbId !== null && closestDist < defender.bodyRadius * 1.35) {
      damageAppendage(
        world,
        defender,
        closestLimbId,
        NEUROPHAGE_CONFIG.directBodyLimbSplashDamage * effectiveness,
        hitPoint
      );
    }
  }

  pushSurfaceRipple(
    world,
    hitPoint.x,
    hitPoint.y,
    attacker.attack.venomInfused ? 'venom' : 'hit'
  );

  triggerHitFeedingPulse(attacker, hitPoint);
  const slimePool = world.slimeTrail;
  if (slimePool.length > 0) {
    const slot = slimePool[world.slimeCursor % slimePool.length];
    world.slimeCursor = (world.slimeCursor + 1) % slimePool.length;
    slot.active = true;
    slot.x = hitPoint.x;
    slot.y = hitPoint.y;
    slot.radius = kind === 'body' ? 3.2 : 2.3;
    slot.angle = attacker.attack.lockedAngle;
    slot.stretch = 1.55;
    slot.age = 0;
    slot.maxAge = 1.4;
    slot.side = defender.side;
  }

  if (attacker.attack.venomInfused) {
    applyVenomInjection(defender);
    spawnDissolveDroplets(world, hitPoint.x, hitPoint.y, 6, 'venom', 0.85);
    world.soundQueue.push('poisonInject');
  }

  if (defender.vitality <= 0 && defender.alive) {
    defender.vitality = 0;
    defender.alive = false;
    defender.intent = { kind: 'idle' };
    defender.attack.phase = 'idle';
    defender.attack.extension = 0;
    triggerLethalFeeding(attacker, defender);
    world.hitstopTimer = 0.075;
    world.cameraShake = 6.2;
    spawnDissolveDroplets(world, defender.x, defender.y, 16, defender.side, 1.3);
  }
}

function updateClampedAttackTip(
  world: NeurophageWorld,
  originX: number,
  originY: number,
  cosA: number,
  sinA: number,
  length: number,
  out: Vec2
): void {
  const rawX = originX + cosA * length;
  const rawY = originY + sinA * length;
  if (world.walls.length > 0) {
    const hit = raycastSegmentAgainstWalls(world.walls, originX, originY, rawX, rawY, 1.5);
    if (hit.hit) {
      out.x = hit.x;
      out.y = hit.y;
      return;
    }
  }
  out.x = rawX;
  out.y = rawY;
}

export function stepOrganismCombat(
  world: NeurophageWorld,
  attacker: OrganismState,
  defender: OrganismState,
  dt: number
): void {
  const atk = attacker.attack;

  if (!attacker.alive) {
    atk.phase = 'idle';
    atk.extension = 0;
    return;
  }

  if (atk.phase === 'idle') {
    if (attacker.intent.kind === 'attack' && defender.alive) {
      const dist = Math.hypot(defender.x - attacker.x, defender.y - attacker.y);
      const expr = selectAttackExpression(attacker, dist);
      const profile = NEUROPHAGE_CONFIG.attackProfiles[expr];
      atk.phase = 'orienting';
      atk.expression = expr;
      atk.targetSide = defender.side;
      atk.reach = profile.reach;
      atk.phaseTimer = 0;
    }
    return;
  }

  if (atk.phase === 'orienting') {
    if (attacker.intent.kind !== 'attack' || !defender.alive) {
      atk.phase = 'idle';
      atk.targetSide = null;
      return;
    }

    const dx = defender.x - attacker.x;
    const dy = defender.y - attacker.y;
    const dist = Math.hypot(dx, dy);
    const expr = selectAttackExpression(attacker, dist);
    const profile = NEUROPHAGE_CONFIG.attackProfiles[expr];
    atk.expression = expr;
    atk.reach = profile.reach;

    const desiredAngle = Math.atan2(dy, dx);
    const facingError = Math.abs(angleDiff(attacker.angle, desiredAngle));
    const clearLos = hasLineOfSight(world, attacker.x, attacker.y, defender.x, defender.y, 2.5);

    if (clearLos && dist <= profile.maxTriggerDistance && facingError <= 0.66) {
      const balance = computeLimbBalance(attacker);
      const limbFactor = clamp(balance.totalIntegrity / NEUROPHAGE_CONFIG.limbCount, 0.25, 1);
      const poisonSlow = getVenomContractionScale(attacker);
      const prepScale = 1 + (1 - limbFactor) * 0.28 + (1 - poisonSlow) * 0.25;

      atk.phase = 'preparing';
      atk.phaseTimer = 0;
      atk.prepDuration = profile.prepDuration * prepScale;
      atk.commitDuration = profile.commitDuration;
      atk.activeDuration = profile.activeDuration;
      atk.recoveryDuration = profile.recoveryDuration * (1 + (1 - limbFactor) * 0.24);
      atk.extension = 0;
      atk.hitResolved = false;
      atk.hitKind = 'none';
      atk.hitLimbId = null;
      atk.hitPoint = null;
      atk.lungeApplied = false;
      world.soundQueue.push('prep');
    }
    return;
  }

  if (atk.phase === 'preparing') {
    if (attacker.intent.kind !== 'attack' || !defender.alive) {
      atk.phase = 'idle';
      atk.extension = 0;
      return;
    }
    atk.phaseTimer += dt;
    const dx = defender.x - attacker.x;
    const dy = defender.y - attacker.y;
    const dist = Math.hypot(dx, dy);

    const lostLosEarly =
      atk.phaseTimer < atk.prepDuration * 0.65 &&
      !hasLineOfSight(world, attacker.x, attacker.y, defender.x, defender.y, 2.5);
    if ((dist > atk.reach * 1.24 && atk.phaseTimer < atk.prepDuration * 0.5) || lostLosEarly) {
      atk.phase = 'orienting';
      atk.phaseTimer = 0;
      return;
    }

    if (atk.phaseTimer >= atk.prepDuration) {
      const leadSeconds = clamp(dist / 560, 0.03, 0.14);
      const predictedX = defender.x + defender.vx * leadSeconds * 0.68;
      const predictedY = defender.y + defender.vy * leadSeconds * 0.68;
      const aimAngle = Math.atan2(predictedY - attacker.y, predictedX - attacker.x);
      const maxCorrection = 0.58;
      const clampedDelta = clamp(angleDiff(attacker.angle, aimAngle), -maxCorrection, maxCorrection);

      atk.lockedAngle = attacker.angle + clampedDelta;
      atk.lockedOrigin = { x: attacker.x, y: attacker.y };
      atk.venomInfused = consumeVenomOnCommit(attacker);
      atk.phase = 'committed';
      atk.phaseTimer = 0;
      atk.extension = 0.1;
      atk.hitResolved = false;
      atk.hitKind = 'none';
      atk.hitLimbId = null;
      atk.hitPoint = null;
      atk.lungeApplied = false;
      attacker.attacksCommitted += 1;
      world.soundQueue.push(atk.venomInfused ? 'strikeVenom' : 'strike');
    }
    return;
  }

  if (atk.phase === 'committed') {
    atk.phaseTimer += dt;
    atk.lockedOrigin.x = attacker.x;
    atk.lockedOrigin.y = attacker.y;
    const cosA = Math.cos(atk.lockedAngle);
    const sinA = Math.sin(atk.lockedAngle);
    atk.extension = clamp(0.1 + (atk.phaseTimer / Math.max(0.01, atk.commitDuration)) * 0.25, 0.1, 0.35);
    updateClampedAttackTip(
      world,
      atk.lockedOrigin.x,
      atk.lockedOrigin.y,
      cosA,
      sinA,
      atk.reach * atk.extension,
      atk.tipWorld
    );

    if (atk.phaseTimer >= atk.commitDuration) {
      atk.phase = 'active';
      atk.phaseTimer = 0;
      const profile = NEUROPHAGE_CONFIG.attackProfiles[atk.expression];
      if (!atk.lungeApplied) {
        atk.lungeApplied = true;
        const contraction = getVenomContractionScale(attacker);
        attacker.vx += cosA * profile.lungeImpulse * contraction;
        attacker.vy += sinA * profile.lungeImpulse * contraction;
      }
    }
    return;
  }

  if (atk.phase === 'active') {
    atk.phaseTimer += dt;
    const u = clamp(atk.phaseTimer / Math.max(0.01, atk.activeDuration), 0, 1);
    const curve = u < 0.48
      ? 0.35 + (u / 0.48) * 0.65
      : 1 - ((u - 0.48) / 0.52) * 0.32;
    atk.extension = clamp(curve, 0.2, 1);
    atk.lockedOrigin.x = attacker.x;
    atk.lockedOrigin.y = attacker.y;
    const cosA = Math.cos(atk.lockedAngle);
    const sinA = Math.sin(atk.lockedAngle);
    updateClampedAttackTip(
      world,
      atk.lockedOrigin.x,
      atk.lockedOrigin.y,
      cosA,
      sinA,
      atk.reach * atk.extension,
      atk.tipWorld
    );

    if (!atk.hitResolved) {
      const collision = resolveStrikeCollision(attacker, defender);
      if (collision.hit) {
        atk.hitResolved = true;
        atk.hitKind = collision.kind;
        atk.hitPoint = collision.point;
        atk.hitLimbId = collision.kind === 'limb' ? collision.limbId : null;
        applyStrikeImpact(
          world,
          attacker,
          defender,
          collision.kind,
          collision.point,
          atk.hitLimbId
        );
      }
    }

    if (atk.phaseTimer >= atk.activeDuration) {
      if (!atk.hitResolved) {
        attacker.attacksMissed += 1;
        world.soundQueue.push('miss');
      }
      atk.phase = 'recovering';
      atk.phaseTimer = 0;
      if (attacker.intent.kind === 'attack') {
        attacker.intent = { kind: 'idle' };
      }
    }
    return;
  }

  if (atk.phase === 'recovering') {
    atk.phaseTimer += dt;
    const u = clamp(atk.phaseTimer / Math.max(0.01, atk.recoveryDuration), 0, 1);
    atk.extension = Math.max(0, (1 - u) * 0.65);
    const cosA = Math.cos(atk.lockedAngle);
    const sinA = Math.sin(atk.lockedAngle);
    updateClampedAttackTip(
      world,
      attacker.x,
      attacker.y,
      cosA,
      sinA,
      atk.reach * atk.extension,
      atk.tipWorld
    );

    if (atk.phaseTimer >= atk.recoveryDuration) {
      atk.phase = 'idle';
      atk.targetSide = null;
      atk.extension = 0;
      atk.phaseTimer = 0;
      atk.venomInfused = false;
    }
  }
}
