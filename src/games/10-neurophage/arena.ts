import { NEUROPHAGE_CONFIG } from './config';
import {
  distanceToNearestObstacle,
  projectToFreePoint,
  resolveCircleWallCollisions,
} from './labyrinth';
import type {
  ArenaViewportTransform,
  NeurophageWorld,
  OrganismState,
  Vec2,
} from './types';

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function wrapAngle(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) {
    a -= Math.PI * 2;
  } else if (a < -Math.PI) {
    a += Math.PI * 2;
  }
  return a;
}

export function angleDiff(from: number, to: number): number {
  return wrapAngle(to - from);
}

export function lerpAngle(from: number, to: number, t: number): number {
  return wrapAngle(from + angleDiff(from, to) * t);
}

export function vecLength(x: number, y: number): number {
  return Math.hypot(x, y);
}

export function distanceBetween(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function cross2D(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx;
}

export function dot2D(ax: number, ay: number, bx: number, by: number): number {
  return ax * bx + ay * by;
}

export function nextRandom(world: NeurophageWorld): number {
  let s = (world.rngState + 0x6d2b79f5) | 0;
  world.rngState = s;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function clampToArena(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin'>,
  x: number,
  y: number,
  padding = 0
): Vec2 {
  const inset = world.wallMargin + padding;
  return {
    x: clamp(x, inset, world.arenaWidth - inset),
    y: clamp(y, inset, world.arenaHeight - inset),
  };
}

export function clampToArenaInto(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin'>,
  x: number,
  y: number,
  padding: number,
  out: Vec2
): Vec2 {
  const inset = world.wallMargin + padding;
  out.x = clamp(x, inset, world.arenaWidth - inset);
  out.y = clamp(y, inset, world.arenaHeight - inset);
  return out;
}

export function enforceArenaBoundaries(world: NeurophageWorld, org: OrganismState): void {
  if (world.walls.length > 0) {
    resolveCircleWallCollisions(world, org);
  }

  const minX = world.wallMargin + org.bodyRadius;
  const maxX = world.arenaWidth - world.wallMargin - org.bodyRadius;
  const minY = world.wallMargin + org.bodyRadius;
  const maxY = world.arenaHeight - world.wallMargin - org.bodyRadius;

  if (org.x < minX) {
    org.x = minX;
    if (org.vx < 0) {
      org.vx = -org.vx * NEUROPHAGE_CONFIG.wallRestitution;
    }
  } else if (org.x > maxX) {
    org.x = maxX;
    if (org.vx > 0) {
      org.vx = -org.vx * NEUROPHAGE_CONFIG.wallRestitution;
    }
  }

  if (org.y < minY) {
    org.y = minY;
    if (org.vy < 0) {
      org.vy = -org.vy * NEUROPHAGE_CONFIG.wallRestitution;
    }
  } else if (org.y > maxY) {
    org.y = maxY;
    if (org.vy > 0) {
      org.vy = -org.vy * NEUROPHAGE_CONFIG.wallRestitution;
    }
  }
}

export function computeArenaTransform(
  canvasWidth: number,
  canvasHeight: number,
  arenaWidth: number = NEUROPHAGE_CONFIG.arenaWidth,
  arenaHeight: number = NEUROPHAGE_CONFIG.arenaHeight
): ArenaViewportTransform {
  const safeW = Math.max(1, canvasWidth);
  const safeH = Math.max(1, canvasHeight);
  const scale = Math.min(safeW / arenaWidth, safeH / arenaHeight);
  const drawWidth = arenaWidth * scale;
  const drawHeight = arenaHeight * scale;
  return {
    scale,
    offsetX: (safeW - drawWidth) * 0.5,
    offsetY: (safeH - drawHeight) * 0.5,
    drawWidth,
    drawHeight,
  };
}

export function screenToArena(
  screenX: number,
  screenY: number,
  canvasWidth: number,
  canvasHeight: number,
  arenaWidth: number = NEUROPHAGE_CONFIG.arenaWidth,
  arenaHeight: number = NEUROPHAGE_CONFIG.arenaHeight
): Vec2 {
  const t = computeArenaTransform(canvasWidth, canvasHeight, arenaWidth, arenaHeight);
  return {
    x: clamp((screenX - t.offsetX) / Math.max(1e-4, t.scale), 0, arenaWidth),
    y: clamp((screenY - t.offsetY) / Math.max(1e-4, t.scale), 0, arenaHeight),
  };
}

export function classifyTapOnArena(
  world: NeurophageWorld,
  tapX: number,
  tapY: number
): { kind: 'enemy' } | { kind: 'surface'; point: Vec2 } {
  const enemy = world.enemy;
  if (enemy.alive) {
    const distToEnemy = Math.hypot(tapX - enemy.x, tapY - enemy.y);
    if (distToEnemy <= NEUROPHAGE_CONFIG.tapEnemyHitRadius) {
      return { kind: 'enemy' };
    }
  }
  const pad = world.player.bodyRadius * 0.85;
  return {
    kind: 'surface',
    point:
      world.walls.length > 0
        ? projectToFreePoint(world, tapX, tapY, pad)
        : clampToArena(world, tapX, tapY, pad),
  };
}

export function distanceToNearestWall(world: NeurophageWorld, x: number, y: number): number {
  return distanceToNearestObstacle(world, x, y);
}
