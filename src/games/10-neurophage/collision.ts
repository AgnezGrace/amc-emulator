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

  const uLenSq = ux * ux + uy * uy;
  const vLenSq = vx * vx + vy * vy;

  // Candidate 1: q1 projected onto p1-p2
  const t1 = uLenSq > 1e-6 ? clamp(((q1x - p1x) * ux + (q1y - p1y) * uy) / uLenSq, 0, 1) : 0;
  let bestPx = p1x + ux * t1;
  let bestPy = p1y + uy * t1;
  let bestDist = Math.hypot(q1x - bestPx, q1y - bestPy);
  let bestTA = t1;

  // Candidate 2: q2 projected onto p1-p2
  const t2 = uLenSq > 1e-6 ? clamp(((q2x - p1x) * ux + (q2y - p1y) * uy) / uLenSq, 0, 1) : 0;
  const c2x = p1x + ux * t2;
  const c2y = p1y + uy * t2;
  const d2 = Math.hypot(q2x - c2x, q2y - c2y);
  if (d2 < bestDist) {
    bestDist = d2;
    bestTA = t2;
    bestPx = c2x;
    bestPy = c2y;
  }

  // Candidate 3: p1 projected onto q1-q2
  const t3 = vLenSq > 1e-6 ? clamp(((p1x - q1x) * vx + (p1y - q1y) * vy) / vLenSq, 0, 1) : 0;
  const c3x = q1x + vx * t3;
  const c3y = q1y + vy * t3;
  const d3 = Math.hypot(p1x - c3x, p1y - c3y);
  if (d3 < bestDist) {
    bestDist = d3;
    bestTA = 0;
    bestPx = (p1x + c3x) * 0.5;
    bestPy = (p1y + c3y) * 0.5;
  }

  // Candidate 4: p2 projected onto q1-q2
  const t4 = vLenSq > 1e-6 ? clamp(((p2x - q1x) * vx + (p2y - q1y) * vy) / vLenSq, 0, 1) : 0;
  const c4x = q1x + vx * t4;
  const c4y = q1y + vy * t4;
  const d4 = Math.hypot(p2x - c4x, p2y - c4y);
  if (d4 < bestDist) {
    bestDist = d4;
    bestTA = 1;
    bestPx = (p2x + c4x) * 0.5;
    bestPy = (p2y + c4y) * 0.5;
  }

  return { dist: bestDist, tA: bestTA, point: { x: bestPx, y: bestPy } };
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

  const defRadius = Math.max(11.8, computeEffectiveBodyRadius(defender) * 1.32);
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
      limb.whipWorld.x,
      limb.whipWorld.y
    );
    const seg3 = segmentToSegmentDistance(
      startX,
      startY,
      tipX,
      tipY,
      limb.whipWorld.x,
      limb.whipWorld.y,
      limb.tipWorld.x,
      limb.tipWorld.y
    );
    let hitSeg = seg1.dist <= seg2.dist ? seg1 : seg2;
    if (seg3.dist < hitSeg.dist) {
      hitSeg = seg3;
    }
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
  const minDist = computeEffectiveBodyRadius(a) + computeEffectiveBodyRadius(b) + 7.5;
  if (dist >= minDist) {
    return;
  }

  const nx = dist > 1e-4 ? dx / dist : 0;
  const ny = dist > 1e-4 ? dy / dist : 1;
  const overlap = minDist - dist;
  const push = overlap * 0.54;

  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;

  const relVx = b.vx - a.vx;
  const relVy = b.vy - a.vy;
  const closingSpeed = relVx * nx + relVy * ny;
  if (closingSpeed < 0) {
    const impulse = -closingSpeed * 1.12 + 28;
    a.vx -= nx * impulse;
    a.vy -= ny * impulse;
    b.vx += nx * impulse;
    b.vy += ny * impulse;
  } else {
    const repel = Math.min(36, overlap * 5.5);
    a.vx -= nx * repel;
    a.vy -= ny * repel;
    b.vx += nx * repel;
    b.vy += ny * repel;
  }

  enforceArenaBoundaries(world, a);
  enforceArenaBoundaries(world, b);
}
