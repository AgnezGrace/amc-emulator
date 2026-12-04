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
  doubleStep?: boolean;
  secondX?: number;
  secondY?: number;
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
  maxDepth: number,
  cadenceRatio: number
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
    const preyArrival = d * cadenceRatio + 1;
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

function evaluateTwoPlyWorstCase(
  tx: number,
  ty: number,
  head: GridPoint,
  serpentDir: GridPoint,
  blocked: Uint8Array,
  gridCols: number,
  gridRows: number,
  canLunge: boolean
): number {
  let worstScore = 9999;
  let evaluatedAny = false;

  for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
    const d = CARDINAL_DIRS[i];
    if (d.x === -serpentDir.x && d.y === -serpentDir.y) continue;
    const sx = head.x + d.x;
    const sy = head.y + d.y;
    if (sx < 0 || sx >= gridCols || sy < 0 || sy >= gridRows) continue;
    if (blocked[sy * gridCols + sx] === 1) continue;

    evaluatedAny = true;
    const distAfterStep = manhattan(tx, ty, sx, sy);
    let branchScore = distAfterStep * 3.1;

    if (distAfterStep === 0) {
      branchScore = -45;
    } else if (distAfterStep === 1) {
      branchScore -= 14;
    }

    let safeFollowups = 0;
    for (let j = 0; j < CARDINAL_DIRS.length; j += 1) {
      const pd = CARDINAL_DIRS[j];
      const px = tx + pd.x;
      const py = ty + pd.y;
      if (px < 0 || px >= gridCols || py < 0 || py >= gridRows) continue;
      if (blocked[py * gridCols + px] === 1) continue;
      if (px === sx && py === sy) continue;
      const nextDist = manhattan(px, py, sx, sy);
      if (nextDist >= distAfterStep) {
        safeFollowups += 1;
      }
    }
    branchScore += safeFollowups * 2.4;

    if (canLunge) {
      const alignedAfterTurn =
        (d.x !== 0 && ty === sy && Math.sign(tx - sx) === d.x && Math.abs(tx - sx) <= 3) ||
        (d.y !== 0 && tx === sx && Math.sign(ty - sy) === d.y && Math.abs(ty - sy) <= 3);
      if (alignedAfterTurn) {
        branchScore -= 10.5;
      }
    }

    if (branchScore < worstScore) {
      worstScore = branchScore;
    }
  }

  return evaluatedAny ? worstScore : 12;
}

function isInLungeCorridor(
  tx: number,
  ty: number,
  head: GridPoint,
  serpentDir: GridPoint,
  blocked: Uint8Array,
  gridCols: number,
  gridRows: number
): number {
  for (let step = 1; step <= 3; step += 1) {
    const cx = head.x + serpentDir.x * step;
    const cy = head.y + serpentDir.y * step;
    if (cx < 0 || cx >= gridCols || cy < 0 || cy >= gridRows) break;
    if (blocked[cy * gridCols + cx] === 1) break;
    if (cx === tx && cy === ty) {
      return step;
    }
  }
  return 0;
}

export function decidePreyMove(
  prey: PreyEntity,
  segments: readonly GridPoint[],
  serpentDir: GridPoint,
  rocks: readonly ArenaRock[],
  gridCols: number,
  profile: DifficultyProfile,
  rng: () => number,
  gridRows: number = gridCols,
  canLunge: boolean = false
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
  const lungeAlertBonus = canLunge && profile.aiTier >= 3 ? 0.9 : 0;
  const effectiveRadius = profile.senseRadius + speciesRadiusBonus + lungeAlertBonus;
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

  const urgentBypass = profile.aiTier >= 4 && pathDistToPrey <= 2 && prey.fleeCooldown <= 1;
  if (prey.fleeCooldown > 0 && !urgentBypass) {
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
  const tier = profile.aiTier;
  const bfsDepth =
    tier <= 0
      ? 4
      : tier === 1
        ? 6
        : prey.species === 'firefly'
          ? 13
          : prey.species === 'frog'
            ? 11
            : 9;
  const cadenceRatio = tier >= 4 ? 1.5 : tier >= 3 ? 1.8 : 2.2;
  const centerX = (gridCols - 1) * 0.5;
  const centerY = (gridRows - 1) * 0.5;

  const evaluateOption = (
    tx: number,
    ty: number,
    dx: number,
    dy: number,
    isStay: boolean
  ): number => {
    const idx = ty * gridCols + tx;
    const pathEscape = Math.min(20, threatDistMap[idx] >= UNREACHABLE ? 20 : threatDistMap[idx]);
    const rawDist = manhattan(tx, ty, head.x, head.y);
    const exits = countOpenNeighbors(tx, ty, blocked, gridCols, gridRows);
    const wallMargin = Math.min(tx, gridCols - 1 - tx, ty, gridRows - 1 - ty);

    let score =
      tier === 0
        ? rawDist * 2.2 + pathEscape * 0.8
        : pathEscape * (2.5 + smart * 1.65) + rawDist * 0.85;

    if (tx === predicted1.x && ty === predicted1.y) {
      score -= tier === 0 ? 12 : 26;
    } else if (tier >= 1 && tx === predicted2.x && ty === predicted2.y) {
      score -= 8.5 + tier * 1.4;
    } else if (tier >= 2 && tx === predicted3.x && ty === predicted3.y) {
      score -= 3.4 + tier * 0.9;
    }

    if (tier >= 1) {
      for (let i = 0; i < futureThreats.length; i += 1) {
        if (futureThreats[i].x === tx && futureThreats[i].y === ty) {
          score -= 15 + tier * 2;
        }
      }
    }

    if (tier >= 1) {
      const territory = evaluateCandidateTerritory(
        tx,
        ty,
        threatDistMap,
        blocked,
        gridCols,
        gridRows,
        bfsDepth,
        cadenceRatio
      );
      const spaceWeight = tier >= 2 ? 0.28 : 0.14;
      const voronoiWeight = tier >= 3 ? 0.54 : tier === 2 ? 0.36 : 0.12;
      const spaceScore = Math.min(territory.reachableTiles, 68) * spaceWeight;
      const voronoiScore = Math.min(territory.voronoiTiles, 54) * voronoiWeight;
      const depthScore = territory.maxSafeDepth * (tier >= 2 ? 0.95 : 0.45);
      score += (spaceScore + voronoiScore + depthScore) * (0.45 + smart * 0.9);

      if (territory.reachableTiles <= 4) {
        score -= (14 + tier * 3) * smart;
      } else if (territory.reachableTiles <= 10) {
        score -= (6.5 + tier * 1.5) * smart;
      }

      if (prey.species === 'firefly') {
        score += voronoiScore * 0.4 + (wallMargin >= 2 ? 2.1 : -1.5) * smart;
      } else if (prey.species === 'mouse') {
        score += spaceScore * 0.25 + (pathEscape >= pathDistToPrey ? 1.4 : 0);
      }
    }

    if (exits === 0) {
      score -= (16 + tier * 3) * smart;
    } else if (exits === 1) {
      score -= (4.5 + tier * 1.6) * smart;
    } else {
      score += Math.min(exits, 4) * (1.2 + tier * 0.35) * smart;
    }

    if (tier >= 1) {
      score += Math.min(wallMargin, 3) * (0.75 + tier * 0.22) * smart;
    }

    const lungeStep = isInLungeCorridor(tx, ty, head, serpentDir, blocked, gridCols, gridRows);
    if (lungeStep > 0) {
      if (canLunge && tier >= 3) {
        score -= (4 - lungeStep) * (6.8 + (tier - 3) * 2.5);
      } else if (tier >= 2) {
        score -= (4 - lungeStep) * 2.6 * smart;
      }
    }

    if (tier >= 3 && pathDistToPrey <= 6) {
      const minimaxVal = evaluateTwoPlyWorstCase(
        tx,
        ty,
        head,
        serpentDir,
        blocked,
        gridCols,
        gridRows,
        canLunge
      );
      score += minimaxVal * (tier >= 4 ? 0.95 : 0.65);
    }

    if (!isStay) {
      const perpendicularDodge =
        (serpentDir.x !== 0 && dy !== 0 && Math.abs(prey.y - head.y) <= 1) ||
        (serpentDir.y !== 0 && dx !== 0 && Math.abs(prey.x - head.x) <= 1);
      if (perpendicularDodge && pathDistToPrey <= 5 && tier >= 2) {
        score += (3.2 + (canLunge && tier >= 3 ? 4.2 : 0)) * smart;
      }
      if (tx === prey.prevX && ty === prey.prevY && pathEscape >= 2 && tier >= 2) {
        score -= 1.8 * smart;
      }
    } else {
      score -= alerted ? (tier >= 3 ? 4.2 : 2.4) : 0.4;
    }

    if (prey.species === 'frog') {
      const distFromCenter = Math.abs(tx - centerX) + Math.abs(ty - centerY);
      score += (exits >= 3 ? 2.4 : 0) - distFromCenter * 0.16 * smart;
    }

    const noiseAmp = tier === 0 ? 3.8 : tier === 1 ? 2.0 : tier === 2 ? 0.9 : tier === 3 ? 0.35 : 0.12;
    const noise = noiseAmp * (rng() - 0.5);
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

  let doubleStep = false;
  let secondX: number | undefined;
  let secondY: number | undefined;
  let finalFacingX = chosen.dx;
  let finalFacingY = chosen.dy;

  if (tier >= 4 && alerted && pathDistToPrey <= 2) {
    let bestSecondScore = chosen.score + 2.5;
    for (let i = 0; i < CARDINAL_DIRS.length; i += 1) {
      const d = CARDINAL_DIRS[i];
      const sx = chosen.x + d.x;
      const sy = chosen.y + d.y;
      if (sx === prey.x && sy === prey.y) continue;
      if (sx < 0 || sx >= gridCols || sy < 0 || sy >= gridRows) continue;
      if (blocked[sy * gridCols + sx] === 1) continue;
      const sScore = evaluateOption(sx, sy, d.x, d.y, false);
      if (sScore > bestSecondScore) {
        bestSecondScore = sScore;
        doubleStep = true;
        secondX = sx;
        secondY = sy;
        finalFacingX = d.x;
        finalFacingY = d.y;
      }
    }
  }

  return {
    moved: true,
    nextX: chosen.x,
    nextY: chosen.y,
    facingX: finalFacingX,
    facingY: finalFacingY,
    alerted,
    doubleStep,
    secondX,
    secondY,
  };
}
