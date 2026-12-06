/**
 * Numerical TypeScript fallback for the Rust/WASM CORTEX tactical forward-rollout kernel.
 * Must stay mathematically synchronized with native/cortex-wasm/src/lib.rs (ABI v2).
 */

export const PLANNER_ABI_VERSION = 2;
export const PLANNER_STATE_LEN = 32;
export const PLANNER_PRIORS_LEN = 16;
export const PLANNER_WEIGHTS_LEN = 16;
export const PLANNER_SCORES_LEN = 12;
export const PLANNER_TACTIC_COUNT = 9;
export const PLANNER_MAX_WALLS = 32;
export const PLANNER_WALLS_LEN = 1 + PLANNER_MAX_WALLS * 4;

export const NEUROPHAGE_TACTICS = [
  'counterattack',
  'evade_lateral',
  'close_in',
  'retreat',
  'circle',
  'feint_shift',
  'bait',
  'trade_position',
  'hold',
] as const;

export const PLAYER_MODES = [
  'rush',
  'evade_left',
  'evade_right',
  'retreat',
  'bait',
  'strike',
] as const;

/**
 * Active production rollout weights (16 terms, ABI v2).
 * Synchronized with src/core/cortexTrainedWeights.json after validation.
 */
export const DEFAULT_TRAINED_WEIGHTS: readonly number[] = [
  1.732745,
  1.956769,
  0.05,
  0.05,
  0.139858,
  0.102943,
  0.427895,
  1.129501,
  0.899483,
  0.592483,
  1.087807,
  0.697842,
  0.0,
  0.0,
  0.0,
  0.0,
];

export function packWallsBuffer(
  walls: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number }[],
  out: Float32Array
): Float32Array {
  const count = Math.min(PLANNER_MAX_WALLS, walls.length);
  out[0] = count;
  for (let i = 0; i < count; i += 1) {
    const base = 1 + i * 4;
    out[base] = walls[i].x;
    out[base + 1] = walls[i].y;
    out[base + 2] = walls[i].w;
    out[base + 3] = walls[i].h;
  }
  return out;
}

const GRID_CELL = 16.0;
const MAX_GRID_COLS = 32;
const MAX_GRID_ROWS = 48;
const MAX_GRID_CELLS = MAX_GRID_COLS * MAX_GRID_ROWS;
const BODY_RADIUS = 6.8;

const wallRects = new Float64Array(PLANNER_MAX_WALLS * 4);
const gridBlocked = new Uint8Array(MAX_GRID_CELLS);
const gridClearance = new Float64Array(MAX_GRID_CELLS);
const gridOpenness = new Float64Array(MAX_GRID_CELLS);
const gridWallMaskNear = new Uint32Array(MAX_GRID_CELLS);
const gridWallMask54 = new Uint32Array(MAX_GRID_CELLS);
const plField = new Int16Array(MAX_GRID_CELLS);
const botField = new Int16Array(MAX_GRID_CELLS);
const bfsQueue = new Int16Array(MAX_GRID_CELLS);

let cachedWallSig = Number.NaN;
let cachedCols = 1;
let cachedRows = 1;
let cachedPlCell = -1;
let cachedBotCell = -1;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function len2(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}

function nextRng(rngState: { value: number }): number {
  let x = rngState.value >>> 0;
  if (x === 0) {
    x = 0x6d2b79f5;
  }
  x = (x ^ (x << 13)) >>> 0;
  x = (x ^ (x >>> 17)) >>> 0;
  x = (x ^ (x << 5)) >>> 0;
  rngState.value = x;
  return x / 4294967296.0;
}

function obstacleClearance(
  x: number,
  y: number,
  arenaW: number,
  arenaH: number,
  margin: number,
  wallCount: number
): number {
  const left = x - margin;
  const right = arenaW - margin - x;
  const top = y - margin;
  const bottom = arenaH - margin - y;
  const minX = left < right ? left : right;
  const minY = top < bottom ? top : bottom;
  const minEdge = minX < minY ? minX : minY;
  if (minEdge <= 0.0) return 0.0;
  let minSq = minEdge * minEdge;

  for (let i = 0; i < wallCount; i += 1) {
    const base = i * 4;
    const rx0 = wallRects[base];
    const rx1 = wallRects[base + 2];
    const dx = x < rx0 ? rx0 - x : x > rx1 ? x - rx1 : 0.0;
    const dxSq = dx * dx;
    if (dxSq >= minSq) continue;
    const ry0 = wallRects[base + 1];
    const ry1 = wallRects[base + 3];
    const dy = y < ry0 ? ry0 - y : y > ry1 ? y - ry1 : 0.0;
    const dSq = dxSq + dy * dy;
    if (dSq < minSq) {
      minSq = dSq;
      if (minSq === 0.0) return 0.0;
    }
  }
  return Math.sqrt(minSq);
}

function fullWallMask(wallCount: number): number {
  return wallCount >= 32 ? 0xffffffff : ((1 << wallCount) - 1) >>> 0;
}

function obstacleClearanceCapped(
  x: number,
  y: number,
  arenaW: number,
  arenaH: number,
  margin: number,
  wallCount: number,
  cap: number
): number {
  const left = x - margin;
  const right = arenaW - margin - x;
  const top = y - margin;
  const bottom = arenaH - margin - y;
  const minX = left < right ? left : right;
  const minY = top < bottom ? top : bottom;
  const minEdge = minX < minY ? minX : minY;
  if (minEdge <= 0.0) return 0.0;
  const init = minEdge < cap ? minEdge : cap;
  if (wallCount === 0) return init;

  let mask = fullWallMask(wallCount);
  if (cap <= 54.0 && x >= 0.0 && y >= 0.0) {
    const c = (x * (1.0 / GRID_CELL)) | 0;
    const r = (y * (1.0 / GRID_CELL)) | 0;
    if (c < cachedCols && r < cachedRows) {
      mask = gridWallMask54[r * cachedCols + c];
      if (mask === 0) return init;
    }
  }

  let minSq = init * init;
  while (mask !== 0) {
    const lowBit = mask & -mask;
    const i = 31 - Math.clz32(lowBit);
    mask = (mask ^ lowBit) >>> 0;
    const base = i * 4;
    const rx0 = wallRects[base];
    const rx1 = wallRects[base + 2];
    const dx = x < rx0 ? rx0 - x : x > rx1 ? x - rx1 : 0.0;
    const dxSq = dx * dx;
    if (dxSq >= minSq) continue;
    const ry0 = wallRects[base + 1];
    const ry1 = wallRects[base + 3];
    const dy = y < ry0 ? ry0 - y : y > ry1 ? y - ry1 : 0.0;
    const dSq = dxSq + dy * dy;
    if (dSq < minSq) {
      minSq = dSq;
      if (minSq === 0.0) return 0.0;
    }
  }
  return Math.sqrt(minSq);
}

function hasLosWalls(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  wallCount: number,
  pad: number
): boolean {
  if (wallCount === 0) return true;
  const dx = bx - ax;
  const dy = by - ay;
  const segMinX = ax < bx ? ax : bx;
  const segMaxX = ax > bx ? ax : bx;
  const segMinY = ay < by ? ay : by;
  const segMaxY = ay > by ? ay : by;
  const dxSmall = Math.abs(dx) < 1e-7;
  const dySmall = Math.abs(dy) < 1e-7;
  const invDx = dxSmall ? 0.0 : 1.0 / dx;
  const invDy = dySmall ? 0.0 : 1.0 / dy;

  for (let i = 0; i < wallCount; i += 1) {
    const base = i * 4;
    const minX = wallRects[base] - pad;
    const maxX = wallRects[base + 2] + pad;
    if (maxX < segMinX || minX > segMaxX) continue;
    const minY = wallRects[base + 1] - pad;
    const maxY = wallRects[base + 3] + pad;
    if (maxY < segMinY || minY > segMaxY) continue;

    let tMin = 0.0;
    let tMax = 1.0;

    if (dxSmall) {
      if (ax < minX || ax > maxX) continue;
    } else {
      let t1 = (minX - ax) * invDx;
      let t2 = (maxX - ax) * invDx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (dySmall) {
      if (ay < minY || ay > maxY) continue;
    } else {
      let t1 = (minY - ay) * invDy;
      let t2 = (maxY - ay) * invDy;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (tMin >= 0.0 && tMin <= 1.0) {
      return false;
    }
  }
  return true;
}

const resolveOut = new Float64Array(4);

function resolveMoveWithWalls(
  x: number,
  y: number,
  vx: number,
  vy: number,
  arenaW: number,
  arenaH: number,
  margin: number,
  wallCount: number
): void {
  let px = x;
  let py = y;
  let pvx = vx;
  let pvy = vy;

  if (wallCount > 0) {
    const r2 = BODY_RADIUS * BODY_RADIUS;
    const fMask = fullWallMask(wallCount);
    for (let pass = 0; pass < 2; pass += 1) {
      let mask = fMask;
      if (px >= 0.0 && py >= 0.0) {
        const c = (px * (1.0 / GRID_CELL)) | 0;
        const r = (py * (1.0 / GRID_CELL)) | 0;
        if (c < cachedCols && r < cachedRows) {
          mask = gridWallMaskNear[r * cachedCols + c];
        }
      }
      if (mask === 0) break;
      let hit = false;
      while (mask !== 0) {
        const lowBit = mask & -mask;
        const i = 31 - Math.clz32(lowBit);
        mask = (mask ^ lowBit) >>> 0;
        const base = i * 4;
        const rx0 = wallRects[base];
        const rx1 = wallRects[base + 2];
        if (px < rx0 - BODY_RADIUS || px > rx1 + BODY_RADIUS) continue;
        const ry0 = wallRects[base + 1];
        const ry1 = wallRects[base + 3];
        if (py < ry0 - BODY_RADIUS || py > ry1 + BODY_RADIUS) continue;

        const cx = px < rx0 ? rx0 : px > rx1 ? rx1 : px;
        const cy = py < ry0 ? ry0 : py > ry1 ? ry1 : py;
        const dx = px - cx;
        const dy = py - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq >= r2) continue;

        hit = true;
        let nx = 0.0;
        let ny = 0.0;
        let pen = 0.0;
        if (distSq > 1e-8) {
          const d = Math.sqrt(distSq);
          nx = dx / d;
          ny = dy / d;
          pen = BODY_RADIUS - d;
        } else {
          const dL = px - rx0;
          const dR = rx1 - px;
          const dT = py - ry0;
          const dB = ry1 - py;
          const m = Math.min(dL, dR, dT, dB);
          if (m === dL) {
            nx = -1.0;
            pen = dL + BODY_RADIUS;
          } else if (m === dR) {
            nx = 1.0;
            pen = dR + BODY_RADIUS;
          } else if (m === dT) {
            ny = -1.0;
            pen = dT + BODY_RADIUS;
          } else {
            ny = 1.0;
            pen = dB + BODY_RADIUS;
          }
        }
        px += nx * pen;
        py += ny * pen;
        const vn = pvx * nx + pvy * ny;
        if (vn < 0.0) {
          pvx -= nx * vn * 1.25;
          pvy -= ny * vn * 1.25;
        }
      }
      if (!hit) break;
    }
  }

  const inset = margin + BODY_RADIUS;
  const maxX = arenaW - inset > inset ? arenaW - inset : inset;
  const maxY = arenaH - inset > inset ? arenaH - inset : inset;
  if (px < inset) {
    px = inset;
    if (pvx < 0.0) pvx = -pvx * 0.25;
  } else if (px > maxX) {
    px = maxX;
    if (pvx > 0.0) pvx = -pvx * 0.25;
  }
  if (py < inset) {
    py = inset;
    if (pvy < 0.0) pvy = -pvy * 0.25;
  } else if (py > maxY) {
    py = maxY;
    if (pvy > 0.0) pvy = -pvy * 0.25;
  }

  resolveOut[0] = px;
  resolveOut[1] = py;
  resolveOut[2] = pvx;
  resolveOut[3] = pvy;
}

function ensureStaticGrid(
  arenaW: number,
  arenaH: number,
  margin: number,
  wallCount: number
): void {
  let sig = arenaW * 131.0 + arenaH * 17.0 + margin * 3.0 + wallCount * 1009.0;
  for (let i = 0; i < wallCount * 4; i += 1) {
    sig = sig * 1.00013 + wallRects[i] * ((i % 7) + 1.0);
  }
  if (sig === cachedWallSig) {
    return;
  }
  cachedWallSig = sig;
  cachedPlCell = -1;
  cachedBotCell = -1;
  cachedCols = Math.trunc(clamp(Math.floor(arenaW / GRID_CELL), 1, MAX_GRID_COLS));
  cachedRows = Math.trunc(clamp(Math.floor(arenaH / GRID_CELL), 1, MAX_GRID_ROWS));

  const cols = cachedCols;
  const rows = cachedRows;
  const nearR2 = 18.5 * 18.5;
  const cap54R2 = 66.0 * 66.0;
  for (let r = 0; r < rows; r += 1) {
    const cy = (r + 0.5) * GRID_CELL;
    for (let c = 0; c < cols; c += 1) {
      const cx = (c + 0.5) * GRID_CELL;
      const d = obstacleClearance(cx, cy, arenaW, arenaH, margin, wallCount);
      const idx = r * cols + c;
      gridClearance[idx] = d;
      gridBlocked[idx] = d < 6.2 ? 1 : 0;

      let nearMask = 0;
      let cap54Mask = 0;
      for (let i = 0; i < wallCount; i += 1) {
        const base = i * 4;
        const rx0 = wallRects[base];
        const ry0 = wallRects[base + 1];
        const rx1 = wallRects[base + 2];
        const ry1 = wallRects[base + 3];
        const dx = cx < rx0 ? rx0 - cx : cx > rx1 ? cx - rx1 : 0.0;
        const dy = cy < ry0 ? ry0 - cy : cy > ry1 ? cy - ry1 : 0.0;
        const dSq = dx * dx + dy * dy;
        if (dSq <= cap54R2) {
          const bit = (1 << i) >>> 0;
          cap54Mask = (cap54Mask | bit) >>> 0;
          if (dSq <= nearR2) {
            nearMask = (nearMask | bit) >>> 0;
          }
        }
      }
      gridWallMaskNear[idx] = nearMask;
      gridWallMask54[idx] = cap54Mask;
    }
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      if (gridBlocked[idx]) {
        gridOpenness[idx] = 0.0;
        continue;
      }
      let freeCount = 0;
      for (let dr = -2; dr <= 2; dr += 1) {
        const nr = r + dr;
        for (let dc = -2; dc <= 2; dc += 1) {
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !gridBlocked[nr * cols + nc]) {
            freeCount += 1;
          }
        }
      }
      gridOpenness[idx] = freeCount / 25.0;
    }
  }
}

function nearestFreeGridCell(x: number, y: number): number {
  const cols = cachedCols;
  const rows = cachedRows;
  const sc = Math.trunc(clamp(Math.floor(x / GRID_CELL), 0, cols - 1));
  const sr = Math.trunc(clamp(Math.floor(y / GRID_CELL), 0, rows - 1));
  const sIdx = sr * cols + sc;
  if (!gridBlocked[sIdx]) return sIdx;

  let bestIdx = sIdx;
  let bestDistSq = 1e18;
  for (let rad = 1; rad <= 4; rad += 1) {
    const r0 = sr - rad > 0 ? sr - rad : 0;
    const r1 = sr + rad < rows - 1 ? sr + rad : rows - 1;
    const c0 = sc - rad > 0 ? sc - rad : 0;
    const c1 = sc + rad < cols - 1 ? sc + rad : cols - 1;
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const idx = r * cols + c;
        if (gridBlocked[idx]) continue;
        const cx = (c + 0.5) * GRID_CELL;
        const cy = (r + 0.5) * GRID_CELL;
        const dSq = (cx - x) * (cx - x) + (cy - y) * (cy - y);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
    }
    if (bestDistSq < 1e17) return bestIdx;
  }
  return bestIdx;
}

function buildBfsField(startX: number, startY: number, outField: Int16Array, isPlayer: boolean): void {
  const cols = cachedCols;
  const rows = cachedRows;
  const startCell = nearestFreeGridCell(startX, startY);
  if (isPlayer) {
    if (startCell === cachedPlCell) return;
    cachedPlCell = startCell;
  } else {
    if (startCell === cachedBotCell) return;
    cachedBotCell = startCell;
  }
  const total = cols * rows;
  for (let i = 0; i < total; i += 1) {
    outField[i] = -1;
  }
  if (gridBlocked[startCell]) return;

  let head = 0;
  let tail = 0;
  outField[startCell] = 0;
  bfsQueue[tail++] = startCell;

  while (head < tail) {
    const cur = bfsQueue[head++];
    const nd = outField[cur] + 1;
    const c = cur % cols;
    const r = (cur - c) / cols;

    if (c > 0) {
      const n = cur - 1;
      if (!gridBlocked[n] && outField[n] === -1) {
        outField[n] = nd;
        bfsQueue[tail++] = n;
      }
    }
    if (c + 1 < cols) {
      const n = cur + 1;
      if (!gridBlocked[n] && outField[n] === -1) {
        outField[n] = nd;
        bfsQueue[tail++] = n;
      }
    }
    if (r > 0) {
      const n = cur - cols;
      if (!gridBlocked[n] && outField[n] === -1) {
        outField[n] = nd;
        bfsQueue[tail++] = n;
      }
    }
    if (r + 1 < rows) {
      const n = cur + cols;
      if (!gridBlocked[n] && outField[n] === -1) {
        outField[n] = nd;
        bfsQueue[tail++] = n;
      }
    }
  }
}

const gradOut = new Float64Array(2);

// Deterministic 8-neighbor field descent/ascent (mode: -1 descend dist, +1 ascend dist+openness, 0 climb openness)
function fieldDirection(
  x: number,
  y: number,
  field: Int16Array,
  mode: number
): boolean {
  const cols = cachedCols;
  const rows = cachedRows;
  const cur = nearestFreeGridCell(x, y);
  const c = cur % cols;
  const r = (cur - c) / cols;
  const curD = field[cur];
  const curOpen = gridOpenness[cur];

  let bestScore = mode === -1 ? (curD >= 0 ? curD * 1.0 : 9999.0) : mode === 1 ? (curD >= 0 ? curD + curOpen * 3.0 : -9999.0) : curOpen;
  let bestDx = 0.0;
  let bestDy = 0.0;

  for (let dr = -1; dr <= 1; dr += 1) {
    const nr = r + dr;
    if (nr < 0 || nr >= rows) continue;
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nc = c + dc;
      if (nc < 0 || nc >= cols) continue;
      const nIdx = nr * cols + nc;
      if (gridBlocked[nIdx]) continue;
      if (dr !== 0 && dc !== 0) {
        if (gridBlocked[r * cols + nc] || gridBlocked[nr * cols + c]) continue;
      }
      const nd = field[nIdx];
      if (mode === -1) {
        if (nd >= 0 && nd < bestScore) {
          bestScore = nd;
          bestDx = dc;
          bestDy = dr;
        }
      } else if (mode === 1) {
        const s = (nd >= 0 ? nd : 0) + gridOpenness[nIdx] * 3.0;
        if (s > bestScore) {
          bestScore = s;
          bestDx = dc;
          bestDy = dr;
        }
      } else {
        const s = gridOpenness[nIdx];
        if (s > bestScore) {
          bestScore = s;
          bestDx = dc;
          bestDy = dr;
        }
      }
    }
  }

  const l = len2(bestDx, bestDy);
  if (l > 1e-4) {
    gradOut[0] = bestDx / l;
    gradOut[1] = bestDy / l;
    return true;
  }
  return false;
}

function sampleGridOpenness(x: number, y: number, wallCount: number): number {
  if (wallCount === 0) return 1.0;
  return gridOpenness[nearestFreeGridCell(x, y)];
}

function sampleFieldSteps(x: number, y: number, field: Int16Array, wallCount: number): number {
  if (wallCount === 0) return 0;
  const d = field[nearestFreeGridCell(x, y)];
  return d >= 0 ? d : 32;
}

function samplePlayerMode(u: number, p: Float64Array): number {
  let acc = 0;
  for (let i = 0; i < 5; i += 1) {
    acc += p[i];
    if (u < acc) {
      return i;
    }
  }
  return 5;
}

function sigmoid(x: number): number {
  const c = clamp(x, -12.0, 12.0);
  return 1.0 / (1.0 + Math.exp(-c));
}

const pDistScratch = new Float64Array(6);
const weightsScratch = new Float64Array(PLANNER_WEIGHTS_LEN);

export function evaluateNeurophageRolloutsTs(
  state: ArrayLike<number>,
  priors: ArrayLike<number>,
  weights: ArrayLike<number>,
  outScores: Float32Array | number[],
  walls?: ArrayLike<number>
): number {
  const botX0 = Math.fround(state[0] ?? 0);
  const botY0 = Math.fround(state[1] ?? 0);
  const botVx0 = Math.fround(state[2] ?? 0);
  const botVy0 = Math.fround(state[3] ?? 0);
  const botV0 = clamp(Math.fround(state[5] ?? 0), 0.0, 1.0);
  const botVenom = Math.fround(state[6] ?? 0) > 0.5;
  const botPoison = clamp(Math.fround(state[7] ?? 0), 0.0, 1.0);
  const botLimb = clamp(Math.fround(state[8] ?? 0), 0.0, 1.0);
  const botPhase = Math.round(Math.fround(state[10] ?? 0));

  const plX0 = Math.fround(state[12] ?? 0);
  const plY0 = Math.fround(state[13] ?? 0);
  const plVx0 = Math.fround(state[14] ?? 0);
  const plVy0 = Math.fround(state[15] ?? 0);
  const plV0 = clamp(Math.fround(state[17] ?? 0), 0.0, 1.0);
  const plVenom = Math.fround(state[18] ?? 0) > 0.5;
  const plPoison = clamp(Math.fround(state[19] ?? 0), 0.0, 1.0);
  const plLimb = clamp(Math.fround(state[20] ?? 0), 0.0, 1.0);
  const plSkew = clamp(Math.fround(state[21] ?? 0), -1.0, 1.0);
  const plPhase = Math.round(Math.fround(state[22] ?? 0));

  const arenaW = clamp(Math.fround(state[24] ?? 0), 160.0, 2000.0);
  const arenaH = clamp(Math.fround(state[25] ?? 0), 160.0, 2000.0);
  const wallMargin = clamp(Math.fround(state[26] ?? 0), 4.0, 64.0);
  const threat = clamp(Math.fround(state[27] ?? 0), 0.0, 1.0);
  const rawSeed = Math.fround(state[28] ?? 0);
  const rng = {
    value: Number.isFinite(rawSeed) && rawSeed >= 1.0 ? Math.trunc(rawSeed) >>> 0 : 0x51f29a3b,
  };
  const rollouts = Math.trunc(clamp(Math.round(Math.fround(state[29] ?? 0)), 1.0, 48.0));
  const horizon = Math.trunc(clamp(Math.round(Math.fround(state[30] ?? 0)), 4.0, 24.0));
  const orbitSign = Math.fround(state[31] ?? 0) < 0.0 ? -1.0 : 1.0;

  let wallCount = 0;
  if (walls && walls.length > 0) {
    wallCount = Math.trunc(clamp(Math.round(Math.fround(walls[0] ?? 0)), 0, PLANNER_MAX_WALLS));
    for (let i = 0; i < wallCount; i += 1) {
      const src = 1 + i * 4;
      const dst = i * 4;
      const rx0 = Math.fround(walls[src] ?? 0);
      const ry0 = Math.fround(walls[src + 1] ?? 0);
      wallRects[dst] = rx0;
      wallRects[dst + 1] = ry0;
      wallRects[dst + 2] = rx0 + Math.fround(walls[src + 2] ?? 0);
      wallRects[dst + 3] = ry0 + Math.fround(walls[src + 3] ?? 0);
    }
  }

  if (wallCount > 0) {
    ensureStaticGrid(arenaW, arenaH, wallMargin, wallCount);
    buildBfsField(plX0, plY0, plField, true);
    buildBfsField(botX0, botY0, botField, false);
  }

  let pSum = 0.0;
  for (let i = 0; i < 6; i += 1) {
    const v = clamp(Math.fround(priors[i] ?? 0), 0.001, 1.0);
    pDistScratch[i] = v;
    pSum += v;
  }
  for (let i = 0; i < 6; i += 1) {
    pDistScratch[i] /= pSum;
  }

  for (let i = 0; i < PLANNER_WEIGHTS_LEN; i += 1) {
    weightsScratch[i] = clamp(Math.fround(weights[i] ?? 0), 0.0, 4.0);
  }

  const shiftSignal = clamp(Math.fround(priors[15] ?? 0), 0.0, 1.0);
  const dt = 0.065;
  const drag = 2.38;
  const botCap = 410.0 * (0.22 + 0.78 * botLimb) * (1.0 - 0.38 * botPoison);
  const plCap = 410.0 * (0.22 + 0.78 * plLimb) * (1.0 - 0.38 * plPoison);
  const botAccel = 430.0 * (0.35 + 0.65 * botLimb) * (1.0 - 0.35 * botPoison);
  const plAccel = 430.0 * (0.35 + 0.65 * plLimb) * (1.0 - 0.35 * plPoison);
  const centerX = arenaW * 0.5;
  const centerY = arenaH * 0.5;
  const flankSign = plSkew >= 0.0 ? -1.0 : 1.0;
  const startPathSteps = sampleFieldSteps(botX0, botY0, plField, wallCount);

  let bestIdx = 0;
  let bestScore = -1.0;
  let bestAngle = 0.0;

  for (let tactic = 0; tactic < PLANNER_TACTIC_COUNT; tactic += 1) {
    let totalU = 0.0;
    let angleAccX = 0.0;
    let angleAccY = 0.0;

    for (let r = 0; r < rollouts; r += 1) {
      const pMode = samplePlayerMode(nextRng(rng), pDistScratch);
      const jitterA = (nextRng(rng) - 0.5) * 0.26;
      const jitterB = (nextRng(rng) - 0.5) * 0.22;

      let cosFlank = 1.0;
      let sinFlank = 0.0;
      if (tactic === 2) {
        const flankDelta = flankSign * 0.42 + jitterB * 0.3;
        cosFlank = Math.cos(flankDelta);
        sinFlank = Math.sin(flankDelta);
      }

      let bx = botX0;
      let by = botY0;
      let bvx = botVx0;
      let bvy = botVy0;
      let bv = botV0;
      let bCd = botPhase === 4 ? 0.28 : 0.0;

      let px = plX0;
      let py = plY0;
      let pvx = plVx0;
      let pvy = plVy0;
      let pv = plV0;
      let pCd = plPhase === 4 ? 0.30 : plPhase === 2 || plPhase === 3 ? 0.0 : 0.14;

      let botHits = 0.0;
      let plHits = 0.0;
      let flankAcc = 0.0;
      let wallAcc = 0.0;
      let spacingAcc = 0.0;
      let recPunishAcc = 0.0;
      let losCtrlAcc = 0.0;
      let escapeRoutesAcc = 0.0;
      let routePressureAcc = 0.0;

      const halfHorizon = Math.trunc(horizon / 2);
      let stepLos = hasLosWalls(bx, by, px, py, wallCount, 2.0);

      for (let step = 0; step < horizon; step += 1) {
        const dx = px - bx;
        const dy = py - by;
        const dist = len2(dx, dy);
        const invD = dist > 1e-4 ? 1.0 / dist : 0.0;
        const dirX = dist > 1e-4 ? dx * invD : 0.0;
        const dirY = dist > 1e-4 ? dy * invD : 1.0;
        const perpX = -dirY;
        const perpY = dirX;

        let bDesX = 0.0;
        let bDesY = 0.0;
        let bDrive = 0.0;

        if (tactic === 0) {
          if (!stepLos && wallCount > 0 && fieldDirection(bx, by, plField, -1)) {
            bDesX = gradOut[0];
            bDesY = gradOut[1];
            bDrive = 1.0;
          } else {
            const lead = clamp(dist / 560.0, 0.03, 0.14);
            const tx = px + pvx * lead * 0.68 - bx;
            const ty = py + pvy * lead * 0.68 - by;
            const tl = len2(tx, ty);
            if (tl > 1e-4) {
              bDesX = tx / tl;
              bDesY = ty / tl;
              bDrive = dist > 62.0 ? 1.0 : 0.68;
            } else {
              bDesX = dirX;
              bDesY = dirY;
              bDrive = 0.72;
            }
          }
        } else if (tactic === 1) {
          const c1x = bx + (perpX + dirX * 0.2) * 64.0;
          const c1y = by + (perpY + dirY * 0.2) * 64.0;
          const c2x = bx + (-perpX + dirX * 0.2) * 64.0;
          const c2y = by + (-perpY + dirY * 0.2) * 64.0;
          const w1 =
            obstacleClearance(c1x, c1y, arenaW, arenaH, wallMargin, wallCount) +
            sampleGridOpenness(c1x, c1y, wallCount) * 32.0 +
            (!hasLosWalls(c1x, c1y, px, py, wallCount, 2.0) ? 16.0 : 0.0);
          const w2 =
            obstacleClearance(c2x, c2y, arenaW, arenaH, wallMargin, wallCount) +
            sampleGridOpenness(c2x, c2y, wallCount) * 32.0 +
            (!hasLosWalls(c2x, c2y, px, py, wallCount, 2.0) ? 16.0 : 0.0);
          const side = w1 >= w2 ? 1.0 : -1.0;
          const vx = perpX * side + dirX * (0.16 + jitterA * 0.25);
          const vy = perpY * side + dirY * (0.16 + jitterA * 0.25);
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.96;
        } else if (tactic === 2) {
          if (!stepLos && wallCount > 0 && fieldDirection(bx, by, plField, -1)) {
            bDesX = gradOut[0];
            bDesY = gradOut[1];
            bDrive = 1.0;
          } else {
            const rotX = -dirX * cosFlank + dirY * sinFlank;
            const rotY = -dirY * cosFlank - dirX * sinFlank;
            const tx = px + pvx * 0.16 + rotX * 56.0 - bx;
            const ty = py + pvy * 0.16 + rotY * 56.0 - by;
            const tl = len2(tx, ty);
            if (tl > 1e-4) {
              bDesX = tx / tl;
              bDesY = ty / tl;
              bDrive = 1.0;
            } else {
              bDesX = dirX;
              bDesY = dirY;
              bDrive = 0.8;
            }
          }
        } else if (tactic === 3) {
          if (wallCount > 0 && fieldDirection(bx, by, plField, 1)) {
            bDesX = gradOut[0];
            bDesY = gradOut[1];
            bDrive = 0.94;
          } else {
            const cx = (centerX - bx) * 0.006;
            const cy = (centerY - by) * 0.006;
            const vx = -dirX + cx;
            const vy = -dirY + cy;
            const vl = len2(vx, vy);
            if (vl > 1e-4) {
              bDesX = vx / vl;
              bDesY = vy / vl;
              bDrive = 0.92;
            } else {
              bDesX = -dirX;
              bDesY = -dirY;
              bDrive = 0.9;
            }
          }
        } else if (tactic === 4) {
          const desiredR = botVenom ? 78.0 : 96.0;
          const radialErr = clamp((dist - desiredR) / 60.0, -0.7, 0.7);
          const vx = perpX * orbitSign + dirX * radialErr;
          const vy = perpY * orbitSign + dirY * radialErr;
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.86;
        } else if (tactic === 5) {
          const flip = step < halfHorizon ? -orbitSign : orbitSign;
          const vx = perpX * flip + dirX * 0.12;
          const vy = perpY * flip + dirY * 0.12;
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.94;
        } else if (tactic === 6) {
          const radialErr = clamp((dist - 116.0) / 55.0, -0.75, 0.75);
          const vx = dirX * radialErr + perpX * orbitSign * 0.38;
          const vy = dirY * radialErr + perpY * orbitSign * 0.38;
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.78;
        } else if (tactic === 7) {
          if (wallCount > 0 && fieldDirection(bx, by, plField, 0)) {
            bDesX = gradOut[0];
            bDesY = gradOut[1];
            bDrive = 0.94;
          } else {
            const cx = centerX - bx;
            const cy = centerY - by;
            const cl = len2(cx, cy);
            if (cl > 1e-4) {
              bDesX = cx / cl;
              bDesY = cy / cl;
              bDrive = 0.94;
            } else {
              bDesX = perpX;
              bDesY = perpY;
              bDrive = 0.5;
            }
          }
        }

        if (step === 0 && bDrive > 0.1) {
          angleAccX += bDesX;
          angleAccY += bDesY;
        }

        let pDesX = 0.0;
        let pDesY = 0.0;
        let pDrive = 0.0;
        if (pMode === 0 || pMode === 5) {
          if (!stepLos && wallCount > 0 && fieldDirection(px, py, botField, -1)) {
            pDesX = gradOut[0];
            pDesY = gradOut[1];
            pDrive = 0.96;
          } else {
            pDesX = -dirX + perpX * jitterA * 0.25;
            pDesY = -dirY + perpY * jitterA * 0.25;
            pDrive = dist > 54.0 ? 0.96 : 0.65;
          }
        } else if (pMode === 1) {
          const vx = -perpX - dirX * 0.12;
          const vy = -perpY - dirY * 0.12;
          const vl = len2(vx, vy);
          pDesX = vx / vl;
          pDesY = vy / vl;
          pDrive = 0.92;
        } else if (pMode === 2) {
          const vx = perpX - dirX * 0.12;
          const vy = perpY - dirY * 0.12;
          const vl = len2(vx, vy);
          pDesX = vx / vl;
          pDesY = vy / vl;
          pDrive = 0.92;
        } else if (pMode === 3) {
          if (wallCount > 0 && fieldDirection(px, py, botField, 1)) {
            pDesX = gradOut[0];
            pDesY = gradOut[1];
            pDrive = 0.90;
          } else {
            const vx = dirX + (centerX - px) * 0.005;
            const vy = dirY + (centerY - py) * 0.005;
            const vl = len2(vx, vy);
            pDesX = vx / vl;
            pDesY = vy / vl;
            pDrive = 0.90;
          }
        } else {
          const radialErr = clamp((dist - 116.0) / 60.0, -0.6, 0.6);
          const vx = -dirX * radialErr + perpX * 0.3;
          const vy = -dirY * radialErr + perpY * 0.3;
          const vl = len2(vx, vy);
          pDesX = vx / vl;
          pDesY = vy / vl;
          pDrive = 0.72;
        }

        bvx += (bDesX * botAccel * bDrive - bvx * drag) * dt;
        bvy += (bDesY * botAccel * bDrive - bvy * drag) * dt;
        const bSpd = len2(bvx, bvy);
        if (bSpd > botCap && bSpd > 1e-4) {
          const s = botCap / bSpd;
          bvx *= s;
          bvy *= s;
        }
        bx += bvx * dt;
        by += bvy * dt;
        resolveMoveWithWalls(bx, by, bvx, bvy, arenaW, arenaH, wallMargin, wallCount);
        bx = resolveOut[0];
        by = resolveOut[1];
        bvx = resolveOut[2];
        bvy = resolveOut[3];

        pvx += (pDesX * plAccel * pDrive - pvx * drag) * dt;
        pvy += (pDesY * plAccel * pDrive - pvy * drag) * dt;
        const pSpd = len2(pvx, pvy);
        if (pSpd > plCap && pSpd > 1e-4) {
          const s = plCap / pSpd;
          pvx *= s;
          pvy *= s;
        }
        px += pvx * dt;
        py += pvy * dt;
        resolveMoveWithWalls(px, py, pvx, pvy, arenaW, arenaH, wallMargin, wallCount);
        px = resolveOut[0];
        py = resolveOut[1];
        pvx = resolveOut[2];
        pvy = resolveOut[3];

        // Anti-sticking body separation in rollout physics
        const sdx = px - bx;
        const sdy = py - by;
        const sdist = len2(sdx, sdy);
        if (sdist < 20.5 && sdist > 1e-4) {
          const snx = sdx / sdist;
          const sny = sdy / sdist;
          const push = (20.5 - sdist) * 0.5;
          bx -= snx * push;
          by -= sny * push;
          px += snx * push;
          py += sny * push;
        }

        bCd = bCd > dt ? bCd - dt : 0.0;
        pCd = pCd > dt ? pCd - dt : 0.0;

        const ndx = px - bx;
        const ndy = py - by;
        const ndist = len2(ndx, ndy);
        const postLos = hasLosWalls(bx, by, px, py, wallCount, 2.0);
        stepLos = postLos;

        if (postLos && (tactic === 0 || tactic === 2) && bCd <= 0.0 && ndist <= 110.0) {
          const pLat = Math.abs(pvx * (-dy * invD) + pvy * (dx * invD));
          const hitProb = clamp(
            0.82 - ndist / 240.0 - pLat / 460.0 + (plPhase === 4 ? 0.25 : 0.0),
            0.15,
            0.96
          );
          const dmg = (0.14 + (botVenom ? 0.05 : 0.0)) * hitProb;
          botHits += dmg;
          pv = clamp(pv - dmg, 0.0, 1.0);
          bCd = 0.54;
        }

        if (
          postLos &&
          (pMode === 0 || pMode === 5 || plPhase === 2 || plPhase === 3) &&
          pCd <= 0.0 &&
          ndist <= 106.0
        ) {
          const bLat = Math.abs(bvx * perpX + bvy * perpY);
          const pHitProb = clamp(0.76 - ndist / 240.0 - bLat / 400.0, 0.12, 0.92);
          const pDmg = (0.13 + (plVenom ? 0.05 : 0.0)) * pHitProb;
          plHits += pDmg;
          bv = clamp(bv - pDmg, 0.0, 1.0);
          pCd = 0.60;
        }

        const pWall = obstacleClearanceCapped(px, py, arenaW, arenaH, wallMargin, wallCount, 54.0);
        const bWall = obstacleClearanceCapped(bx, by, arenaW, arenaH, wallMargin, wallCount, 46.0);
        wallAcc += clamp(1.0 - pWall / 54.0, 0.0, 1.0) - clamp(1.0 - bWall / 46.0, 0.0, 1.0);

        const sinRel = ndist > 1e-4 ? -ndy / ndist : 0.0;
        const flankAlign = Math.max(0.0, sinRel * flankSign);
        flankAcc += flankAlign * Math.abs(plSkew);

        const idealD = botVenom ? 78.0 : 92.0;
        const stickyPen = ndist < 34.0 ? (34.0 - ndist) / 34.0 * 0.45 : 0.0;
        spacingAcc += clamp(1.0 - Math.abs(ndist - idealD) / 118.0 - stickyPen, -0.4, 1.0);

        if (postLos && plPhase === 4 && (tactic === 0 || tactic === 2)) {
          recPunishAcc += 1.0;
        }

        // White Labyrinth tactical terms (12..14)
        const wantCover =
          bCd > 0.15 || bv < 0.42 || botPoison > 0.1 || (plVenom && !botVenom);
        if (wallCount > 0) {
          losCtrlAcc += wantCover
            ? postLos
              ? -0.45
              : 0.75
            : postLos && ndist <= 160.0
              ? 0.55
              : 0.0;
        }

        const bOpen = sampleGridOpenness(bx, by, wallCount);
        const pOpen = sampleGridOpenness(px, py, wallCount);
        escapeRoutesAcc += bOpen - 0.52;
        if (wallCount > 0 && ndist < 195.0) {
          routePressureAcc += (1.0 - pOpen) * (1.0 - ndist / 210.0) - (1.0 - bOpen) * 0.35;
        }
      }

      const invH = 1.0 / horizon;
      const strikeWindow = clamp(botHits * 2.4, 0.0, 1.5);
      const hitAvoid = clamp(1.0 - plHits * 2.6, -1.0, 1.0);
      const flankWeak = flankAcc * invH * 1.4;
      const wallTrap = wallAcc * invH;
      const venomAdv =
        botVenom && !plVenom
          ? tactic === 0 || tactic === 2
            ? 0.75
            : -0.25
          : plVenom && !botVenom
            ? tactic === 1 || tactic === 3 || tactic === 4
              ? 0.6
              : -0.35
            : 0.0;
      const spacingCtrl = spacingAcc * invH;
      const finishKill =
        plV0 < 0.42 && (tactic === 0 || tactic === 2) ? (0.45 - plV0) * 2.4 : 0.0;
      const recPunish = recPunishAcc * invH;
      const survivalMargin =
        bv < 0.36 || botLimb < 0.45
          ? tactic === 1 || tactic === 3 || tactic === 7
            ? 0.85
            : -0.45
          : bv - botV0 * 0.4;
      const cortexPrior = clamp(Math.fround(priors[6 + tactic] ?? 0), 0.0, 1.0) - 0.5;
      const tempoPressure =
        tactic === 0 || tactic === 2 || tactic === 4 || tactic === 5
          ? 0.42 + threat * 0.25
          : tactic === 8
            ? -0.38
            : 0.08;
      const repeatPenalty =
        tactic === 8 && botV0 > 0.5 && plV0 > 0.35
          ? 0.75
          : shiftSignal > 0.25 && (tactic === 5 || tactic === 1)
            ? -0.45
            : 0.0;

      const losControl = losCtrlAcc * invH;
      const escapeRoutes = escapeRoutesAcc * invH;
      const routePressure = routePressureAcc * invH;
      const endPathSteps = sampleFieldSteps(bx, by, plField, wallCount);
      const corridorIntercept =
        wallCount > 0 && (tactic === 0 || tactic === 2 || tactic === 5)
          ? clamp((startPathSteps - endPathSteps) / 8.0, -0.5, 1.0)
          : 0.0;

      const u =
        weightsScratch[0] * strikeWindow +
        weightsScratch[1] * hitAvoid +
        weightsScratch[2] * flankWeak +
        weightsScratch[3] * wallTrap +
        weightsScratch[4] * venomAdv +
        weightsScratch[5] * spacingCtrl +
        weightsScratch[6] * finishKill +
        weightsScratch[7] * recPunish +
        weightsScratch[8] * survivalMargin +
        weightsScratch[9] * cortexPrior * (1.0 + shiftSignal) +
        weightsScratch[10] * tempoPressure -
        weightsScratch[11] * repeatPenalty +
        weightsScratch[12] * losControl +
        weightsScratch[13] * escapeRoutes +
        weightsScratch[14] * routePressure +
        weightsScratch[15] * corridorIntercept;

      totalU += u;
    }

    const avgU = totalU / rollouts;
    const normScore = sigmoid(avgU * 0.55);
    outScores[tactic] = Math.fround(normScore);
    if (normScore > bestScore) {
      bestScore = normScore;
      bestIdx = tactic;
      bestAngle =
        len2(angleAccX, angleAccY) > 1e-4
          ? Math.atan2(angleAccY, angleAccX)
          : Math.atan2(plY0 - botY0, plX0 - botX0);
    }
  }

  const posAdv = clamp(botV0 - plV0 + (botLimb - plLimb) * 0.65, -1.0, 1.0);
  outScores[9] = Math.fround(bestIdx);
  outScores[10] = Math.fround(bestAngle);
  outScores[11] = Math.fround(posAdv);

  return bestIdx;
}
