import { NEUROPHAGE_CONFIG } from './config';
import type {
  ArenaLayout,
  LabyrinthNavGrid,
  NeurophageWorld,
  OrganismState,
  Vec2,
  WallRect,
} from './types';

export const LABYRINTH_CELL_SIZE = 16;

// 180-degree rotationally symmetric intricate tactical labyrinth inside 360x640 (margin 12, 16u thick walls).
// Must stay identical to src/games/10-neurophage/labyrinthLayout.json.
export const WHITE_LABYRINTH_WALLS: readonly WallRect[] = [
  { x: 60, y: 72, w: 128, h: 16 },
  { x: 228, y: 72, w: 72, h: 16 },
  { x: 12, y: 132, w: 64, h: 16 },
  { x: 172, y: 132, w: 72, h: 16 },
  { x: 60, y: 192, w: 240, h: 16 },
  { x: 12, y: 252, w: 64, h: 16 },
  { x: 172, y: 252, w: 72, h: 16 },
  { x: 116, y: 312, w: 128, h: 16 },
  { x: 116, y: 372, w: 72, h: 16 },
  { x: 284, y: 372, w: 64, h: 16 },
  { x: 60, y: 432, w: 240, h: 16 },
  { x: 116, y: 492, w: 72, h: 16 },
  { x: 284, y: 492, w: 64, h: 16 },
  { x: 60, y: 552, w: 72, h: 16 },
  { x: 172, y: 552, w: 128, h: 16 },
  { x: 60, y: 12, w: 16, h: 76 },
  { x: 60, y: 312, w: 16, h: 76 },
  { x: 60, y: 432, w: 16, h: 136 },
  { x: 116, y: 72, w: 16, h: 76 },
  { x: 116, y: 192, w: 16, h: 76 },
  { x: 116, y: 372, w: 16, h: 76 },
  { x: 116, y: 552, w: 16, h: 76 },
  { x: 172, y: 132, w: 16, h: 76 },
  { x: 172, y: 432, w: 16, h: 76 },
  { x: 228, y: 12, w: 16, h: 76 },
  { x: 228, y: 192, w: 16, h: 76 },
  { x: 228, y: 372, w: 16, h: 76 },
  { x: 228, y: 492, w: 16, h: 76 },
  { x: 284, y: 72, w: 16, h: 136 },
  { x: 284, y: 252, w: 16, h: 76 },
  { x: 284, y: 552, w: 16, h: 76 },
];

export const EMPTY_WALLS: readonly WallRect[] = [];

export function getWallsForLayout(layout: ArenaLayout): readonly WallRect[] {
  return layout === 'labyrinth' ? WHITE_LABYRINTH_WALLS : EMPTY_WALLS;
}

export function distancePointToRect(px: number, py: number, rect: WallRect): number {
  const cx = px < rect.x ? rect.x : px > rect.x + rect.w ? rect.x + rect.w : px;
  const cy = py < rect.y ? rect.y : py > rect.y + rect.h ? rect.y + rect.h : py;
  return Math.hypot(px - cx, py - cy);
}

export function pointInsideRect(px: number, py: number, rect: WallRect, pad = 0): boolean {
  return (
    px >= rect.x - pad &&
    px <= rect.x + rect.w + pad &&
    py >= rect.y - pad &&
    py <= rect.y + rect.h + pad
  );
}

export function distanceToNearestObstacle(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls'>,
  x: number,
  y: number
): number {
  const left = x - world.wallMargin;
  const right = world.arenaWidth - world.wallMargin - x;
  const top = y - world.wallMargin;
  const bottom = world.arenaHeight - world.wallMargin - y;
  let minDist = Math.min(left, right, top, bottom);

  const walls = world.walls;
  for (let i = 0; i < walls.length; i += 1) {
    const d = distancePointToRect(x, y, walls[i]);
    if (d < minDist) {
      minDist = d;
    }
  }
  return Math.max(0, minDist);
}

// Liang-Barsky segment-vs-AABB intersection against all walls inflated by `pad`.
export function raycastSegmentAgainstWalls(
  walls: readonly WallRect[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
  pad = 0
): { hit: boolean; t: number; x: number; y: number } {
  const dx = bx - ax;
  const dy = by - ay;
  let bestT = 2;

  for (let i = 0; i < walls.length; i += 1) {
    const r = walls[i];
    const minX = r.x - pad;
    const maxX = r.x + r.w + pad;
    const minY = r.y - pad;
    const maxY = r.y + r.h + pad;

    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-7) {
      if (ax < minX || ax > maxX) continue;
    } else {
      const invD = 1 / dx;
      let t1 = (minX - ax) * invD;
      let t2 = (maxX - ax) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (Math.abs(dy) < 1e-7) {
      if (ay < minY || ay > maxY) continue;
    } else {
      const invD = 1 / dy;
      let t1 = (minY - ay) * invD;
      let t2 = (maxY - ay) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (tMin >= 0 && tMin <= 1 && tMin < bestT) {
      bestT = tMin;
    }
  }

  if (bestT <= 1) {
    return {
      hit: true,
      t: bestT,
      x: ax + dx * bestT,
      y: ay + dy * bestT,
    };
  }
  return { hit: false, t: 1, x: bx, y: by };
}

export function hasLineOfSight(
  world: Pick<NeurophageWorld, 'walls'>,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  pad = 2
): boolean {
  if (world.walls.length === 0) {
    return true;
  }
  return !raycastSegmentAgainstWalls(world.walls, ax, ay, bx, by, pad).hit;
}

export function resolveCircleWallCollisions(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls'>,
  org: OrganismState
): boolean {
  const walls = world.walls;
  const r = org.bodyRadius;
  const restitution = NEUROPHAGE_CONFIG.wallRestitution;
  let collided = false;

  for (let pass = 0; pass < 2; pass += 1) {
    let passHit = false;
    for (let i = 0; i < walls.length; i += 1) {
      const rect = walls[i];
      const rx0 = rect.x;
      const ry0 = rect.y;
      const rx1 = rect.x + rect.w;
      const ry1 = rect.y + rect.h;

      const cx = org.x < rx0 ? rx0 : org.x > rx1 ? rx1 : org.x;
      const cy = org.y < ry0 ? ry0 : org.y > ry1 ? ry1 : org.y;
      const dx = org.x - cx;
      const dy = org.y - cy;
      const distSq = dx * dx + dy * dy;

      if (distSq >= r * r) {
        continue;
      }

      passHit = true;
      collided = true;

      let nx = 0;
      let ny = 0;
      let pen = 0;

      if (distSq > 1e-8) {
        const dist = Math.sqrt(distSq);
        nx = dx / dist;
        ny = dy / dist;
        pen = r - dist;
      } else {
        // Circle center is inside the rectangle: push along shallowest exit axis
        const dLeft = org.x - rx0;
        const dRight = rx1 - org.x;
        const dTop = org.y - ry0;
        const dBottom = ry1 - org.y;
        const minExit = Math.min(dLeft, dRight, dTop, dBottom);
        if (minExit === dLeft) {
          nx = -1;
          pen = dLeft + r;
        } else if (minExit === dRight) {
          nx = 1;
          pen = dRight + r;
        } else if (minExit === dTop) {
          ny = -1;
          pen = dTop + r;
        } else {
          ny = 1;
          pen = dBottom + r;
        }
      }

      org.x += nx * pen;
      org.y += ny * pen;

      // Reflect inward normal velocity while preserving tangential wall-slide momentum
      const vn = org.vx * nx + org.vy * ny;
      if (vn < 0) {
        const impulse = -(1 + restitution) * vn;
        org.vx += nx * impulse;
        org.vy += ny * impulse;
      }
    }

    if (!passHit) {
      break;
    }
  }

  return collided;
}

export function buildLabyrinthNavGrid(
  arenaWidth: number,
  arenaHeight: number,
  wallMargin: number,
  walls: readonly WallRect[],
  inflateRadius: number = NEUROPHAGE_CONFIG.bodyRadius * 0.92
): LabyrinthNavGrid {
  const cellSize = LABYRINTH_CELL_SIZE;
  const cols = Math.max(1, Math.floor(arenaWidth / cellSize));
  const rows = Math.max(1, Math.floor(arenaHeight / cellSize));
  const total = cols * rows;

  const blocked = new Uint8Array(total);
  const openness = new Float32Array(total);
  const clearance = new Float32Array(total);

  const worldStub = { arenaWidth, arenaHeight, wallMargin, walls };

  for (let r = 0; r < rows; r += 1) {
    const cy = (r + 0.5) * cellSize;
    for (let c = 0; c < cols; c += 1) {
      const cx = (c + 0.5) * cellSize;
      const idx = r * cols + c;
      const d = distanceToNearestObstacle(worldStub, cx, cy);
      clearance[idx] = d;
      blocked[idx] = d < inflateRadius ? 1 : 0;
    }
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      if (blocked[idx]) {
        openness[idx] = 0;
        continue;
      }
      let freeCount = 0;
      let sampleCount = 0;
      for (let dr = -2; dr <= 2; dr += 1) {
        const nr = r + dr;
        for (let dc = -2; dc <= 2; dc += 1) {
          const nc = c + dc;
          sampleCount += 1;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !blocked[nr * cols + nc]) {
            freeCount += 1;
          }
        }
      }
      openness[idx] = freeCount / sampleCount;
    }
  }

  const playerDist = new Int16Array(total);
  const botDist = new Int16Array(total);
  const scratchDist = new Int16Array(total);
  playerDist.fill(-1);
  botDist.fill(-1);
  scratchDist.fill(-1);

  return {
    cellSize,
    cols,
    rows,
    arenaWidth,
    arenaHeight,
    wallMargin,
    blocked,
    openness,
    clearance,
    playerDist,
    playerCell: -1,
    botDist,
    botCell: -1,
    scratchDist,
    scratchGoalCell: -1,
    bfsQueue: new Int16Array(total),
  };
}

export function worldToCellIndex(nav: LabyrinthNavGrid, x: number, y: number): number {
  const c = Math.max(0, Math.min(nav.cols - 1, Math.floor(x / nav.cellSize)));
  const r = Math.max(0, Math.min(nav.rows - 1, Math.floor(y / nav.cellSize)));
  return r * nav.cols + c;
}

export function nearestFreeCell(nav: LabyrinthNavGrid, x: number, y: number): number {
  const startC = Math.max(0, Math.min(nav.cols - 1, Math.floor(x / nav.cellSize)));
  const startR = Math.max(0, Math.min(nav.rows - 1, Math.floor(y / nav.cellSize)));
  const startIdx = startR * nav.cols + startC;
  if (!nav.blocked[startIdx]) {
    return startIdx;
  }

  let bestIdx = startIdx;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let rad = 1; rad <= 5; rad += 1) {
    const r0 = Math.max(0, startR - rad);
    const r1 = Math.min(nav.rows - 1, startR + rad);
    const c0 = Math.max(0, startC - rad);
    const c1 = Math.min(nav.cols - 1, startC + rad);
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const idx = r * nav.cols + c;
        if (nav.blocked[idx]) continue;
        const cx = (c + 0.5) * nav.cellSize;
        const cy = (r + 0.5) * nav.cellSize;
        const dSq = (cx - x) * (cx - x) + (cy - y) * (cy - y);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }
    if (bestDistSq < Number.POSITIVE_INFINITY) {
      return bestIdx;
    }
  }
  return bestIdx;
}

export function cellCenterX(nav: LabyrinthNavGrid, idx: number): number {
  return ((idx % nav.cols) + 0.5) * nav.cellSize;
}

export function cellCenterY(nav: LabyrinthNavGrid, idx: number): number {
  return (Math.floor(idx / nav.cols) + 0.5) * nav.cellSize;
}

export function sampleOpenness(nav: LabyrinthNavGrid, x: number, y: number): number {
  const idx = nearestFreeCell(nav, x, y);
  return nav.openness[idx] ?? 0.5;
}

function runBfsFromCell(nav: LabyrinthNavGrid, startCell: number, outDist: Int16Array): void {
  outDist.fill(-1);
  if (startCell < 0 || startCell >= nav.cols * nav.rows || nav.blocked[startCell]) {
    return;
  }
  const cols = nav.cols;
  const rows = nav.rows;
  const blocked = nav.blocked;
  const queue = nav.bfsQueue;

  let head = 0;
  let tail = 0;
  outDist[startCell] = 0;
  queue[tail++] = startCell;

  while (head < tail) {
    const cur = queue[head++];
    const nextD = outDist[cur] + 1;
    const c = cur % cols;
    const r = (cur - c) / cols;

    if (c > 0) {
      const n = cur - 1;
      if (!blocked[n] && outDist[n] === -1) {
        outDist[n] = nextD;
        queue[tail++] = n;
      }
    }
    if (c + 1 < cols) {
      const n = cur + 1;
      if (!blocked[n] && outDist[n] === -1) {
        outDist[n] = nextD;
        queue[tail++] = n;
      }
    }
    if (r > 0) {
      const n = cur - cols;
      if (!blocked[n] && outDist[n] === -1) {
        outDist[n] = nextD;
        queue[tail++] = n;
      }
    }
    if (r + 1 < rows) {
      const n = cur + cols;
      if (!blocked[n] && outDist[n] === -1) {
        outDist[n] = nextD;
        queue[tail++] = n;
      }
    }
  }
}

export function ensureBfsField(
  nav: LabyrinthNavGrid,
  targetX: number,
  targetY: number,
  slot: 'player' | 'bot' | 'scratch'
): Int16Array {
  const goalCell = nearestFreeCell(nav, targetX, targetY);
  if (slot === 'player') {
    if (nav.playerCell !== goalCell) {
      runBfsFromCell(nav, goalCell, nav.playerDist);
      nav.playerCell = goalCell;
    }
    return nav.playerDist;
  }
  if (slot === 'bot') {
    if (nav.botCell !== goalCell) {
      runBfsFromCell(nav, goalCell, nav.botDist);
      nav.botCell = goalCell;
    }
    return nav.botDist;
  }
  if (nav.scratchGoalCell !== goalCell) {
    runBfsFromCell(nav, goalCell, nav.scratchDist);
    nav.scratchGoalCell = goalCell;
  }
  return nav.scratchDist;
}

export function pushPointOutOfWallsInto(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls' | 'nav'>,
  x: number,
  y: number,
  padding: number,
  out: Vec2
): Vec2 {
  const inset = world.wallMargin + padding;
  let px = Math.max(inset, Math.min(world.arenaWidth - inset, x));
  let py = Math.max(inset, Math.min(world.arenaHeight - inset, y));

  const walls = world.walls;
  if (walls.length === 0) {
    out.x = px;
    out.y = py;
    return out;
  }

  for (let pass = 0; pass < 2; pass += 1) {
    let pushed = false;
    for (let i = 0; i < walls.length; i += 1) {
      const rect = walls[i];
      const rx0 = rect.x - padding;
      const ry0 = rect.y - padding;
      const rx1 = rect.x + rect.w + padding;
      const ry1 = rect.y + rect.h + padding;
      if (px > rx0 && px < rx1 && py > ry0 && py < ry1) {
        const dL = px - rx0;
        const dR = rx1 - px;
        const dT = py - ry0;
        const dB = ry1 - py;
        const m = Math.min(dL, dR, dT, dB);
        if (m === dL) px = rx0;
        else if (m === dR) px = rx1;
        else if (m === dT) py = ry0;
        else py = ry1;
        pushed = true;
      }
    }
    px = Math.max(inset, Math.min(world.arenaWidth - inset, px));
    py = Math.max(inset, Math.min(world.arenaHeight - inset, py));
    if (!pushed) break;
  }

  // Fallback to nearest free nav cell if trapped in a tight inner corner between two walls
  if (distanceToNearestObstacle(world, px, py) < padding * 0.72) {
    const freeIdx = nearestFreeCell(world.nav, px, py);
    px = cellCenterX(world.nav, freeIdx);
    py = cellCenterY(world.nav, freeIdx);
  }

  out.x = px;
  out.y = py;
  return out;
}

// Clamp a limb/appendage point along the ray from (originX, originY) so it stops at the near wall face
// and can never visually or physically step across a labyrinth wall.
export function clampPointAlongWallRayInto(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls'>,
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  padding: number,
  out: Vec2
): Vec2 {
  const inset = world.wallMargin + padding;
  let px = Math.max(inset, Math.min(world.arenaWidth - inset, targetX));
  let py = Math.max(inset, Math.min(world.arenaHeight - inset, targetY));

  const walls = world.walls;
  if (walls.length > 0) {
    const hit = raycastSegmentAgainstWalls(walls, originX, originY, px, py, padding);
    if (hit.hit) {
      const safeT = Math.max(0, hit.t * 0.96 - 0.01);
      px = originX + (px - originX) * safeT;
      py = originY + (py - originY) * safeT;
    }
    px = Math.max(inset, Math.min(world.arenaWidth - inset, px));
    py = Math.max(inset, Math.min(world.arenaHeight - inset, py));
  }

  out.x = px;
  out.y = py;
  return out;
}

export function projectToFreePoint(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls' | 'nav'>,
  x: number,
  y: number,
  padding: number = NEUROPHAGE_CONFIG.bodyRadius * 1.15
): Vec2 {
  const out: Vec2 = { x, y };
  return pushPointOutOfWallsInto(world, x, y, padding, out);
}

export function computePathDistance(
  world: Pick<NeurophageWorld, 'walls' | 'nav'>,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  fieldSlot: 'player' | 'bot' | 'scratch' = 'scratch'
): number {
  const euclid = Math.hypot(bx - ax, by - ay);
  if (world.walls.length === 0 || hasLineOfSight(world, ax, ay, bx, by, NEUROPHAGE_CONFIG.bodyRadius * 0.85)) {
    return euclid;
  }
  const field = ensureBfsField(world.nav, bx, by, fieldSlot);
  const startCell = nearestFreeCell(world.nav, ax, ay);
  const steps = field[startCell];
  if (steps < 0) {
    return euclid * 2.2;
  }
  return Math.max(euclid, steps * world.nav.cellSize);
}

const STEP_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

// Computes the furthest line-of-sight smoothed waypoint along the BFS shortest path.
export function computeNavWaypointInto(
  world: Pick<NeurophageWorld, 'walls' | 'nav'>,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  bodyRadius: number,
  fieldSlot: 'player' | 'bot' | 'scratch',
  out: Vec2
): Vec2 {
  const pad = bodyRadius * 0.92;
  if (world.walls.length === 0 || hasLineOfSight(world, fromX, fromY, toX, toY, pad)) {
    out.x = toX;
    out.y = toY;
    return out;
  }

  const nav = world.nav;
  const field = ensureBfsField(nav, toX, toY, fieldSlot);
  let cur = nearestFreeCell(nav, fromX, fromY);
  const startD = field[cur];
  if (startD <= 0) {
    out.x = toX;
    out.y = toY;
    return out;
  }

  let bestX = cellCenterX(nav, cur);
  let bestY = cellCenterY(nav, cur);
  const cols = nav.cols;
  const rows = nav.rows;
  const blocked = nav.blocked;

  // Walk up to 24 steps down the BFS gradient, extending the lookahead waypoint while LOS holds
  for (let step = 0; step < 24; step += 1) {
    const curD = field[cur];
    if (curD <= 0) {
      if (hasLineOfSight(world, fromX, fromY, toX, toY, pad)) {
        bestX = toX;
        bestY = toY;
      }
      break;
    }

    const c = cur % cols;
    const r = (cur - c) / cols;
    let nextCell = -1;
    let nextBestScore = curD * 1000;

    for (let k = 0; k < STEP_DIRS.length; k += 1) {
      const dc = STEP_DIRS[k][0];
      const dr = STEP_DIRS[k][1];
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (blocked[nIdx]) continue;
      const nd = field[nIdx];
      if (nd < 0 || nd >= curD) continue;
      // Diagonal steps require both cardinal neighbors to be free so we never clip wall corners
      if (dc !== 0 && dr !== 0) {
        if (blocked[r * cols + nc] || blocked[nr * cols + c]) {
          continue;
        }
      }
      // Prefer lower BFS distance, breaking ties toward higher wall clearance
      const score = nd * 1000 - Math.min(40, nav.clearance[nIdx]) * 3;
      if (score < nextBestScore) {
        nextBestScore = score;
        nextCell = nIdx;
      }
    }

    if (nextCell === -1) {
      break;
    }

    cur = nextCell;
    const wx = cellCenterX(nav, cur);
    const wy = cellCenterY(nav, cur);
    if (step === 0 || hasLineOfSight(world, fromX, fromY, wx, wy, pad)) {
      bestX = wx;
      bestY = wy;
    } else {
      break;
    }
  }

  out.x = bestX;
  out.y = bestY;
  return out;
}

// Finds the best navigable escape target in the labyrinth away from a threat, avoiding dead ends.
export function findMazeEscapePoint(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls' | 'nav'>,
  fromX: number,
  fromY: number,
  threatX: number,
  threatY: number
): Vec2 {
  const nav = world.nav;
  const fromField = ensureBfsField(nav, fromX, fromY, 'bot');
  const threatField = ensureBfsField(nav, threatX, threatY, 'player');

  const cols = nav.cols;
  const rows = nav.rows;
  let bestX = fromX;
  let bestY = fromY;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let r = 1; r < rows - 1; r += 2) {
    for (let c = 1; c < cols - 1; c += 2) {
      const idx = r * cols + c;
      if (nav.blocked[idx]) continue;
      const dFrom = fromField[idx];
      const dThreat = threatField[idx];
      if (dFrom < 2 || dFrom > 10 || dThreat < 0) continue;

      const wx = cellCenterX(nav, idx);
      const wy = cellCenterY(nav, idx);
      const breaksLos = !hasLineOfSight(world, wx, wy, threatX, threatY, 3) ? 1 : 0;
      const leadAdvantage = dThreat - dFrom;
      const open = nav.openness[idx];
      const clear = Math.min(1, nav.clearance[idx] / 48);

      const score =
        dThreat * 0.42 +
        leadAdvantage * 0.65 +
        open * 4.2 +
        clear * 1.4 +
        breaksLos * 1.35 -
        Math.abs(dFrom - 5.5) * 0.25;

      if (score > bestScore) {
        bestScore = score;
        bestX = wx;
        bestY = wy;
      }
    }
  }

  return projectToFreePoint(world, bestX, bestY, NEUROPHAGE_CONFIG.bodyRadius * 1.25);
}

// Finds a nearby high-openness junction or flanking hub for trade_position / ambush control.
export function findMazeJunctionPoint(
  world: Pick<NeurophageWorld, 'arenaWidth' | 'arenaHeight' | 'wallMargin' | 'walls' | 'nav'>,
  fromX: number,
  fromY: number,
  oppX: number,
  oppY: number,
  preferCover: boolean
): Vec2 {
  const nav = world.nav;
  const fromField = ensureBfsField(nav, fromX, fromY, 'bot');
  const oppField = ensureBfsField(nav, oppX, oppY, 'player');

  const cols = nav.cols;
  const rows = nav.rows;
  let bestX = world.arenaWidth * 0.5;
  let bestY = world.arenaHeight * 0.5;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let r = 1; r < rows - 1; r += 2) {
    for (let c = 1; c < cols - 1; c += 2) {
      const idx = r * cols + c;
      if (nav.blocked[idx]) continue;
      const dFrom = fromField[idx];
      const dOpp = oppField[idx];
      if (dFrom < 2 || dFrom > 11 || dOpp < 0) continue;

      const wx = cellCenterX(nav, idx);
      const wy = cellCenterY(nav, idx);
      const euclidOpp = Math.hypot(wx - oppX, wy - oppY);
      const open = nav.openness[idx];
      const hasLos = hasLineOfSight(world, wx, wy, oppX, oppY, 3);
      const coverBonus = preferCover ? (hasLos ? -1.4 : 2.1) : 0;
      const idealBand = preferCover
        ? 1 - Math.min(1, Math.abs(euclidOpp - 128) / 110)
        : 1 - Math.min(1, Math.abs(euclidOpp - 155) / 140);
      const centerBias = 1 - Math.min(1, Math.hypot(wx - world.arenaWidth * 0.5, wy - world.arenaHeight * 0.5) / 280);

      const score =
        open * 4.6 +
        idealBand * 2.2 +
        centerBias * 1.1 +
        coverBonus -
        dFrom * 0.24 +
        (dOpp >= 4 ? 0.8 : -0.9);

      if (score > bestScore) {
        bestScore = score;
        bestX = wx;
        bestY = wy;
      }
    }
  }

  return projectToFreePoint(world, bestX, bestY, NEUROPHAGE_CONFIG.bodyRadius * 1.25);
}
