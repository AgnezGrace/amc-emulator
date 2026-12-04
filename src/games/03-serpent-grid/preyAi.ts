import type { ArenaRock, DifficultyProfile, GridPoint, PreyEntity } from './types';

const CARDINAL_DIRS: readonly GridPoint[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

const UNREACHABLE = 9999;

export type PreyDecision = {
  moved: boolean;
  nextX: number;
  nextY: number;
  facingX: number;
  facingY: number;
  alerted: boolean;
};

function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

function buildBlockedGrid(
  segments: readonly GridPoint[],
  rocks: readonly ArenaRock[],
  gridCols: number,
  gridRows: number
): Uint8Array {
  const blocked = new Uint8Array(gridCols * gridRows);
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i];
    if (s.x >= 0 && s.x < gridCols && s.y >= 0 && s.y < gridRows) {
      blocked[s.y * gridCols + s.x] = 1;
    }
  }
  for (let i = 0; i < rocks.length; i += 1) {
    const r = rocks[i];
    if (r.x >= 0 && r.x < gridCols && r.y >= 0 && r.y < gridRows) {
      blocked[r.y * gridCols + r.x] = 1;
    }
  }
  return blocked;
}

function computeDistanceMap(
  origins: readonly GridPoint[],
  blocked: Uint8Array,
  gridCols: number,
  gridRows: number,
  maxDepth: number
): Int16Array {
  const total = gridCols * gridRows;
  const dist = new Int16Array(total);
  dist.fill(UNREACHABLE);
  const queueX = new Int16Array(total);
  const queueY = new Int16Array(total);
  let headIdx = 0;
  let tailIdx = 0;

  for (let i = 0; i < origins.length; i += 1) {
    const o = origins[i];
    if (o.x < 0 || o.x >= gridCols || o.y < 0 || o.y >= gridRows) continue;
    const idx = o.y * gridCols + o.x;
    if (dist[idx] === 0) continue;
    dist[idx] = 0;
    queueX[tailIdx] = o.x;
    queueY[tailIdx] = o.y;
    tailIdx += 1;
  }

  while (headIdx < tailIdx) {
    const cx = queueX[headIdx];
    const cy = queueY[headIdx];
    headIdx += 1;
    const cd = dist[cy * gridCols + cx];
    if (cd >= maxDepth) continue;

    for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
      const d = CARDINAL_DIRS[i];
      const nx = cx + d.x;
      const ny = cy + d.y;
      if (nx < 0 || nx >= gridCols || ny < 0 || ny >= gridRows) continue;
      const nIdx = ny * gridCols + nx;
      if (blocked[nIdx] === 1 || dist[nIdx] !== UNREACHABLE) continue;
      dist[nIdx] = cd + 1;
      queueX[tailIdx] = nx;
      queueY[tailIdx] = ny;
      tailIdx += 1;
    }
  }

  return dist;
}

function evaluateCandidateTerritory(
  startX: number,
  startY: number,
  serpentDist: Int16Array,
  blocked: Uint8Array,
  gridCols: number,
  gridRows: number,
  maxDepth: number
): { reachableTiles: number; voronoiTiles: number; maxSafeDepth: number } {
  const total = gridCols * gridRows;
  const visited = new Int16Array(total);
  visited.fill(-1);
  const queueX = new Int16Array(total);
  const queueY = new Int16Array(total);
  let headIdx = 0;
  let tailIdx = 0;

  const startIdx = startY * gridCols + startX;
  visited[startIdx] = 0;
  queueX[tailIdx] = startX;
  queueY[tailIdx] = startY;
  tailIdx += 1;

  let reachableTiles = 0;
  let voronoiTiles = 0;
  let maxSafeDepth = 0;

  while (headIdx < tailIdx) {
    const cx = queueX[headIdx];
    const cy = queueY[headIdx];
    headIdx += 1;
    const idx = cy * gridCols + cx;
    const d = visited[idx];
    reachableTiles += 1;

    const sDist = serpentDist[idx];
    const preyArrival = d * 2 + 1;
    if (preyArrival < sDist) {
      voronoiTiles += 1;
      if (d > maxSafeDepth) {
        maxSafeDepth = d;
      }
    }

    if (d >= maxDepth) continue;

    for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
      const dir = CARDINAL_DIRS[i];
      const nx = cx + dir.x;
      const ny = cy + dir.y;
      if (nx < 0 || nx >= gridCols || ny < 0 || ny >= gridRows) continue;
      const nIdx = ny * gridCols + nx;
      if (blocked[nIdx] === 1 || visited[nIdx] !== -1) continue;
      visited[nIdx] = d + 1;
      queueX[tailIdx] = nx;
      queueY[tailIdx] = ny;
      tailIdx += 1;
    }
  }

  return { reachableTiles, voronoiTiles, maxSafeDepth };
}

function countOpenNeighbors(
  x: number,
  y: number,
  blocked: Uint8Array,
  gridCols: number,
  gridRows: number
): number {
  let open = 0;
  for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
    const d = CARDINAL_DIRS[i];
    const nx = x + d.x;
    const ny = y + d.y;
    if (nx < 0 || nx >= gridCols || ny < 0 || ny >= gridRows) continue;
    if (blocked[ny * gridCols + nx] === 0) {
      open += 1;
    }
  }
  return open;
}

export function decidePreyMove(
  prey: PreyEntity,
  segments: readonly GridPoint[],
  serpentDir: GridPoint,
  rocks: readonly ArenaRock[],
  gridCols: number,
  profile: DifficultyProfile,
  rng: () => number,
  gridRows: number = gridCols
): PreyDecision {
  const head = segments[0];
  const blocked = buildBlockedGrid(segments, rocks, gridCols, gridRows);
  const headIdx = head.y * gridCols + head.x;
  if (headIdx >= 0 && headIdx < blocked.length) {
    blocked[headIdx] = 0;
  }

  const serpentDistFromHead = computeDistanceMap([head], blocked, gridCols, gridRows, 28);
  const preyIdx = prey.y * gridCols + prey.x;
  const pathDistToPrey =
    preyIdx >= 0 && preyIdx < serpentDistFromHead.length && serpentDistFromHead[preyIdx] < UNREACHABLE
      ? serpentDistFromHead[preyIdx]
      : manhattan(prey.x, prey.y, head.x, head.y);

  const speciesRadiusBonus = prey.species === 'firefly' ? 1.5 : prey.species === 'frog' ? 0.8 : 0.2;
  const effectiveRadius = profile.senseRadius + speciesRadiusBonus;
  const alerted = pathDistToPrey <= effectiveRadius;

  if (!alerted) {
    const wanderChance = prey.species === 'firefly' ? 0.28 : prey.species === 'frog' ? 0.16 : 0.1;
    if (prey.fleeCooldown > 0 || rng() > wanderChance) {
      return {
        moved: false,
        nextX: prey.x,
        nextY: prey.y,
        facingX: prey.facingX,
        facingY: prey.facingY,
        alerted: false,
      };
    }
  }

  if (prey.fleeCooldown > 0) {
    const awayX = prey.x === head.x ? prey.facingX : Math.sign(prey.x - head.x);
    const awayY = prey.y === head.y ? prey.facingY : Math.sign(prey.y - head.y);
    return {
      moved: false,
      nextX: prey.x,
      nextY: prey.y,
      facingX: awayX || prey.facingX,
      facingY: awayY || prey.facingY,
      alerted,
    };
  }

  if (headIdx >= 0 && headIdx < blocked.length) {
    blocked[headIdx] = 1;
  }

  const futureThreats: GridPoint[] = [];
  for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
    const d = CARDINAL_DIRS[i];
    if (d.x === -serpentDir.x && d.y === -serpentDir.y) continue;
    const fx = head.x + d.x;
    const fy = head.y + d.y;
    if (fx < 0 || fx >= gridCols || fy < 0 || fy >= gridRows) continue;
    if (blocked[fy * gridCols + fx] === 0) {
      futureThreats.push({ x: fx, y: fy });
    }
  }

  const predicted1 = { x: head.x + serpentDir.x, y: head.y + serpentDir.y };
  const predicted2 = { x: head.x + serpentDir.x * 2, y: head.y + serpentDir.y * 2 };
  const predicted3 = { x: head.x + serpentDir.x * 3, y: head.y + serpentDir.y * 3 };

  const threatOrigins = futureThreats.length > 0 ? futureThreats : [head];
  const threatDistMap = computeDistanceMap(threatOrigins, blocked, gridCols, gridRows, 24);

  const smart = Math.max(0.15, Math.min(1, profile.smartness));
  const bfsDepth = prey.species === 'firefly' ? 12 : prey.species === 'frog' ? 10 : 8;
  const centerX = (gridCols - 1) * 0.5;
  const centerY = (gridRows - 1) * 0.5;

  const evaluateOption = (tx: number, ty: number, dx: number, dy: number, isStay: boolean): number => {
    const idx = ty * gridCols + tx;
    const pathEscape = Math.min(20, threatDistMap[idx] >= UNREACHABLE ? 20 : threatDistMap[idx]);
    const rawDist = manhattan(tx, ty, head.x, head.y);
    const exits = countOpenNeighbors(tx, ty, blocked, gridCols, gridRows);
    const wallMargin = Math.min(tx, gridCols - 1 - tx, ty, gridRows - 1 - ty);
    const territory = evaluateCandidateTerritory(
      tx,
      ty,
      threatDistMap,
      blocked,
      gridCols,
      gridRows,
      bfsDepth
    );

    let score = pathEscape * (2.6 + smart * 1.4) + rawDist * 0.85;

    if (tx === predicted1.x && ty === predicted1.y) {
      score -= 22;
    } else if (tx === predicted2.x && ty === predicted2.y) {
      score -= 8.5;
    } else if (tx === predicted3.x && ty === predicted3.y) {
      score -= 3.2;
    }

    for (let i = 0; i < futureThreats.length; i += 1) {
      if (futureThreats[i].x === tx && futureThreats[i].y === ty) {
        score -= 16;
      }
    }

    const spaceScore = Math.min(territory.reachableTiles, 65) * 0.24;
    const voronoiScore = Math.min(territory.voronoiTiles, 48) * 0.42;
    const depthScore = territory.maxSafeDepth * 0.85;
    score += (spaceScore + voronoiScore + depthScore) * (0.45 + smart * 0.85);

    if (territory.reachableTiles <= 4) {
      score -= 14 * smart;
    } else if (territory.reachableTiles <= 10) {
      score -= 6.5 * smart;
    }

    if (exits === 0) {
      score -= 18 * smart;
    } else if (exits === 1) {
      score -= 5.2 * smart;
    } else {
      score += Math.min(exits, 4) * (1.45 * smart);
    }

    score += Math.min(wallMargin, 3) * (0.9 * smart);

    const onHeadLine =
      (serpentDir.x !== 0 && ty === head.y && Math.sign(tx - head.x) === serpentDir.x) ||
      (serpentDir.y !== 0 && tx === head.x && Math.sign(ty - head.y) === serpentDir.y);
    if (onHeadLine && rawDist <= 5) {
      score -= (6 - rawDist) * (1.5 * smart);
    }

    if (!isStay) {
      const perpendicularDodge =
        (serpentDir.x !== 0 && dy !== 0 && Math.abs(prey.y - head.y) <= 1) ||
        (serpentDir.y !== 0 && dx !== 0 && Math.abs(prey.x - head.x) <= 1);
      if (perpendicularDodge && pathDistToPrey <= 5) {
        score += 3.2 * smart;
      }
      if (tx === prey.prevX && ty === prey.prevY && pathEscape >= 2) {
        score -= 1.6 * smart;
      }
    } else {
      score -= alerted ? 2.4 : 0.4;
    }

    if (prey.species === 'frog') {
      const distFromCenter = Math.abs(tx - centerX) + Math.abs(ty - centerY);
      score += (exits >= 3 ? 2.2 : 0) - distFromCenter * 0.14 * smart;
    } else if (prey.species === 'firefly') {
      score += voronoiScore * 0.35 + (wallMargin >= 2 ? 1.8 : -1.2) * smart;
    } else {
      score += spaceScore * 0.25 + (pathEscape >= pathDistToPrey ? 1.2 : 0);
    }

    const noise = (1 - smart) * 2.2 * (rng() - 0.5);
    return score + noise;
  };

  type Candidate = { x: number; y: number; dx: number; dy: number; isStay: boolean; score: number };
  const candidates: Candidate[] = [];

  for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
    const d = CARDINAL_DIRS[i];
    const nx = prey.x + d.x;
    const ny = prey.y + d.y;
    if (nx < 0 || nx >= gridCols || ny < 0 || ny >= gridRows) continue;
    if (blocked[ny * gridCols + nx] === 1) continue;
    candidates.push({
      x: nx,
      y: ny,
      dx: d.x,
      dy: d.y,
      isStay: false,
      score: evaluateOption(nx, ny, d.x, d.y, false),
    });
  }

  if (candidates.length === 0) {
    return {
      moved: false,
      nextX: prey.x,
      nextY: prey.y,
      facingX: prey.facingX,
      facingY: prey.facingY,
      alerted,
    };
  }

  if (alerted) {
    candidates.push({
      x: prey.x,
      y: prey.y,
      dx: prey.facingX,
      dy: prey.facingY,
      isStay: true,
      score: evaluateOption(prey.x, prey.y, 0, 0, true),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const chosen = candidates[0];

  if (chosen.isStay) {
    return {
      moved: false,
      nextX: prey.x,
      nextY: prey.y,
      facingX: Math.sign(prey.x - head.x) || prey.facingX,
      facingY: Math.sign(prey.y - head.y) || prey.facingY,
      alerted,
    };
  }

  return {
    moved: true,
    nextX: chosen.x,
    nextY: chosen.y,
    facingX: chosen.dx,
    facingY: chosen.dy,
    alerted,
  };
}
