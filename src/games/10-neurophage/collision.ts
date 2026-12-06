import { NEUROPHAGE_CONFIG } from './config';
import { clamp, enforceArenaBoundaries } from './arena';
import { computeEffectiveBodyRadius } from './morphology';
import type {
  NeurophageWorld,
  OrganismState,
  StrikeCollisionResult,
  Vec2,
} from './types';

export function closestPointOnSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number
): { x: number; y: number; t: number; dist: number } {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  let t = 0;
  if (abLenSq > 1e-6) {
    t = clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1);
  }
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return {
    x: cx,
    y: cy,
    t,
    dist: Math.hypot(px - cx, py - cy),
  };
}

export function segmentToSegmentDistance(
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  q1x: number,
  q1y: number,
  q2x: number,
  q2y: number
): { dist: number; tA: number; point: Vec2 } {
  const candidates = [
    closestPointOnSegment(p1x, p1y, p2x, p2y, q1x, q1y),
    closestPointOnSegment(p1x, p1y, p2x, p2y, q2x, q2y),
  ];
  const revA = closestPointOnSegment(q1x, q1y, q2x, q2y, p1x, p1y);
  const revB = closestPointOnSegment(q1x, q1y, q2x, q2y, p2x, p2y);

  const ux = p2x - p1x;
  const uy = p2y - p1y;
  const vx = q2x - q1x;
  const vy = q2y - q1y;
  const denom = ux * vy - uy * vx;

  if (Math.abs(denom) > 1e-6) {
    const wx = q1x - p1x;
    const wy = q1y - p1y;
    const tA = (wx * vy - wy * vx) / denom;
    const tB = (wx * uy - wy * ux) / denom;
    if (tA >= 0 && tA <= 1 && tB >= 0 && tB <= 1) {
      return {
        dist: 0,
        tA,
        point: { x: p1x + ux * tA, y: p1y + uy * tA },
      };
    }
  }

  let bestDist = candidates[0].dist;
  let bestTA = candidates[0].t;
  let bestPoint: Vec2 = { x: candidates[0].x, y: candidates[0].y };

  if (candidates[1].dist < bestDist) {
    bestDist = candidates[1].dist;
    bestTA = candidates[1].t;
    bestPoint = { x: candidates[1].x, y: candidates[1].y };
  }

  if (revA.dist < bestDist) {
    bestDist = revA.dist;
    bestTA = 0;
    bestPoint = { x: (p1x + revA.x) * 0.5, y: (p1y + revA.y) * 0.5 };
  }

  if (revB.dist < bestDist) {
    bestDist = revB.dist;
    bestTA = 1;
    bestPoint = { x: (p2x + revB.x) * 0.5, y: (p2y + revB.y) * 0.5 };
  }

  return { dist: bestDist, tA: bestTA, point: bestPoint };
}

export function resolveStrikeCollision(
  attacker: OrganismState,
  defender: OrganismState
): StrikeCollisionResult {
  if (!defender.alive || attacker.attack.phase !== 'active' || attacker.attack.extension <= 0.08) {
    return { hit: false };
  }

  const profile = NEUROPHAGE_CONFIG.attackProfiles[attacker.attack.expression];
  const strikeRadius = profile.strikeRadius;
  const cosA = Math.cos(attacker.attack.lockedAngle);
  const sinA = Math.sin(attacker.attack.lockedAngle);
  const startOffset = attacker.bodyRadius * 0.6;
  const startX = attacker.attack.lockedOrigin.x + cosA * startOffset;
  const startY = attacker.attack.lockedOrigin.y + sinA * startOffset;
  const tipX = attacker.attack.tipWorld.x;
  const tipY = attacker.attack.tipWorld.y;

  const defRadius = computeEffectiveBodyRadius(defender) * 0.96;
  const bodyClosest = closestPointOnSegment(startX, startY, tipX, tipY, defender.x, defender.y);
  const bodyHit = bodyClosest.dist <= defRadius + strikeRadius;

  let bestLimbId: number | null = null;
  let bestLimbTA = Number.POSITIVE_INFINITY;
  let bestLimbPoint: Vec2 | null = null;
  const limbHitRadius = 5.4 + strikeRadius * 0.72;

  for (let i = 0; i < defender.limbs.length; i += 1) {
    const limb = defender.limbs[i];
    if (limb.state === 'severed' || limb.integrity <= 0.05) {
      continue;
    }
    const seg1 = segmentToSegmentDistance(
      startX,
      startY,
      tipX,
      tipY,
      limb.socketWorld.x,
      limb.socketWorld.y,
      limb.midWorld.x,
      limb.midWorld.y
    );
    const seg2 = segmentToSegmentDistance(
      startX,
      startY,
      tipX,
      tipY,
      limb.midWorld.x,
      limb.midWorld.y,
      limb.tipWorld.x,
      limb.tipWorld.y
    );
    const hitSeg = seg1.dist <= seg2.dist ? seg1 : seg2;
    if (hitSeg.dist <= limbHitRadius && hitSeg.tA < bestLimbTA) {
      bestLimbTA = hitSeg.tA;
      bestLimbId = limb.id;
      bestLimbPoint = hitSeg.point;
    }
  }

  if (bodyHit && (!bestLimbPoint || bodyClosest.t <= bestLimbTA + 0.14)) {
    return {
      hit: true,
      kind: 'body',
      point: { x: bodyClosest.x, y: bodyClosest.y },
    };
  }

  if (bestLimbId !== null && bestLimbPoint !== null) {
    return {
      hit: true,
      kind: 'limb',
      limbId: bestLimbId,
      point: bestLimbPoint,
    };
  }

  return { hit: false };
}

export function resolveOrganismBodySeparation(
  world: NeurophageWorld,
  a: OrganismState,
  b: OrganismState
): void {
  if (!a.alive || !b.alive) {
    return;
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = computeEffectiveBodyRadius(a) + computeEffectiveBodyRadius(b) + 2;
  if (dist >= minDist) {
    return;
  }

  const nx = dist > 1e-4 ? dx / dist : 0;
  const ny = dist > 1e-4 ? dy / dist : 1;
  const overlap = minDist - dist;
  const push = overlap * 0.5;

  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;

  const relVx = b.vx - a.vx;
  const relVy = b.vy - a.vy;
  const closingSpeed = relVx * nx + relVy * ny;
  if (closingSpeed < 0) {
    const impulse = -closingSpeed * 0.55;
    a.vx -= nx * impulse;
    a.vy -= ny * impulse;
    b.vx += nx * impulse;
    b.vy += ny * impulse;
  }

  enforceArenaBoundaries(world, a);
  enforceArenaBoundaries(world, b);
}
