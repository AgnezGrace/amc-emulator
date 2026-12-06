/**
 * Numerical TypeScript fallback for the Rust/WASM CORTEX tactical forward-rollout kernel.
 * Must stay mathematically synchronized with native/cortex-wasm/src/lib.rs (ABI v1).
 */

export const PLANNER_ABI_VERSION = 1;
export const PLANNER_STATE_LEN = 32;
export const PLANNER_PRIORS_LEN = 16;
export const PLANNER_WEIGHTS_LEN = 12;
export const PLANNER_SCORES_LEN = 12;
export const PLANNER_TACTIC_COUNT = 9;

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

/** Self-play evolutionary weights trained via tools/cortex-selfplay/train_weights.py. */
export const DEFAULT_TRAINED_WEIGHTS: readonly number[] = [
  0.580279,
  1.067108,
  0.314448,
  0.942314,
  0.699489,
  0.913049,
  1.786303,
  1.317077,
  0.774859,
  1.111616,
  0.05,
  0.05,
];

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

function wallClearance(
  x: number,
  y: number,
  arenaW: number,
  arenaH: number,
  margin: number
): number {
  const left = x - margin;
  const right = arenaW - margin - x;
  const top = y - margin;
  const bottom = arenaH - margin - y;
  const minX = left < right ? left : right;
  const minY = top < bottom ? top : bottom;
  const minAll = minX < minY ? minX : minY;
  return minAll > 0 ? minAll : 0;
}

function clampArena(
  x: number,
  y: number,
  arenaW: number,
  arenaH: number,
  margin: number
): [number, number] {
  const inset = margin + 9.8;
  const maxX = arenaW - inset > inset ? arenaW - inset : inset;
  const maxY = arenaH - inset > inset ? arenaH - inset : inset;
  return [clamp(x, inset, maxX), clamp(y, inset, maxY)];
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
  outScores: Float32Array | number[]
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
  const drag = 2.02;
  const botCap = 335.0 * (0.22 + 0.78 * botLimb) * (1.0 - 0.38 * botPoison);
  const plCap = 335.0 * (0.22 + 0.78 * plLimb) * (1.0 - 0.38 * plPoison);
  const botAccel = 290.0 * (0.35 + 0.65 * botLimb) * (1.0 - 0.35 * botPoison);
  const plAccel = 290.0 * (0.35 + 0.65 * plLimb) * (1.0 - 0.35 * plPoison);
  const centerX = arenaW * 0.5;
  const centerY = arenaH * 0.5;
  const flankSign = plSkew >= 0.0 ? -1.0 : 1.0;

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

      const halfHorizon = Math.trunc(horizon / 2);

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
          const lead = clamp(dist / 520.0, 0.03, 0.14);
          const tx = px + pvx * lead - bx;
          const ty = py + pvy * lead - by;
          const tl = len2(tx, ty);
          if (tl > 1e-4) {
            bDesX = tx / tl;
            bDesY = ty / tl;
            bDrive = dist > 72.0 ? 1.0 : 0.72;
          } else {
            bDesX = dirX;
            bDesY = dirY;
            bDrive = 0.75;
          }
        } else if (tactic === 1) {
          const c1x = bx + (perpX + dirX * 0.22) * 85.0;
          const c1y = by + (perpY + dirY * 0.22) * 85.0;
          const c2x = bx + (-perpX + dirX * 0.22) * 85.0;
          const c2y = by + (-perpY + dirY * 0.22) * 85.0;
          const w1 = wallClearance(c1x, c1y, arenaW, arenaH, wallMargin);
          const w2 = wallClearance(c2x, c2y, arenaW, arenaH, wallMargin);
          const side = w1 >= w2 ? 1.0 : -1.0;
          const vx = perpX * side + dirX * (0.18 + jitterA * 0.25);
          const vy = perpY * side + dirY * (0.18 + jitterA * 0.25);
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.96;
        } else if (tactic === 2) {
          const rotX = -dirX * cosFlank + dirY * sinFlank;
          const rotY = -dirY * cosFlank - dirX * sinFlank;
          const tx = px + pvx * 0.16 + rotX * 54.0 - bx;
          const ty = py + pvy * 0.16 + rotY * 54.0 - by;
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
        } else if (tactic === 3) {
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
        } else if (tactic === 4) {
          const desiredR = botVenom ? 86.0 : 116.0;
          const radialErr = clamp((dist - desiredR) / 60.0, -0.7, 0.7);
          const vx = perpX * orbitSign + dirX * radialErr;
          const vy = perpY * orbitSign + dirY * radialErr;
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.85;
        } else if (tactic === 5) {
          const flip = step < halfHorizon ? -orbitSign : orbitSign;
          const vx = perpX * flip + dirX * 0.12;
          const vy = perpY * flip + dirY * 0.12;
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.92;
        } else if (tactic === 6) {
          const radialErr = clamp((dist - 138.0) / 55.0, -0.75, 0.75);
          const vx = dirX * radialErr + perpX * orbitSign * 0.35;
          const vy = dirY * radialErr + perpY * orbitSign * 0.35;
          const vl = len2(vx, vy);
          bDesX = vx / vl;
          bDesY = vy / vl;
          bDrive = 0.76;
        } else if (tactic === 7) {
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

        if (step === 0 && bDrive > 0.1) {
          angleAccX += bDesX;
          angleAccY += bDesY;
        }

        let pDesX = 0.0;
        let pDesY = 0.0;
        let pDrive = 0.0;
        if (pMode === 0 || pMode === 5) {
          pDesX = -dirX + perpX * jitterA * 0.25;
          pDesY = -dirY + perpY * jitterA * 0.25;
          pDrive = dist > 62.0 ? 0.96 : 0.65;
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
          const vx = dirX + (centerX - px) * 0.005;
          const vy = dirY + (centerY - py) * 0.005;
          const vl = len2(vx, vy);
          pDesX = vx / vl;
          pDesY = vy / vl;
          pDrive = 0.90;
        } else {
          const radialErr = clamp((dist - 138.0) / 60.0, -0.6, 0.6);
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
        const [nbx, nby] = clampArena(bx, by, arenaW, arenaH, wallMargin);
        bx = nbx;
        by = nby;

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
        const [npx, npy] = clampArena(px, py, arenaW, arenaH, wallMargin);
        px = npx;
        py = npy;

        bCd = bCd > dt ? bCd - dt : 0.0;
        pCd = pCd > dt ? pCd - dt : 0.0;

        const ndx = px - bx;
        const ndy = py - by;
        const ndist = len2(ndx, ndy);

        if ((tactic === 0 || tactic === 2) && bCd <= 0.0 && ndist <= 132.0) {
          const pLat = Math.abs(pvx * (-dy * invD) + pvy * (dx * invD));
          const hitProb = clamp(
            0.82 - ndist / 260.0 - pLat / 420.0 + (plPhase === 4 ? 0.25 : 0.0),
            0.15,
            0.96
          );
          const dmg = (0.14 + (botVenom ? 0.05 : 0.0)) * hitProb;
          botHits += dmg;
          pv = clamp(pv - dmg, 0.0, 1.0);
          bCd = 0.56;
        }

        if ((pMode === 0 || pMode === 5 || plPhase === 2 || plPhase === 3) && pCd <= 0.0 && ndist <= 128.0) {
          const bLat = Math.abs(bvx * perpX + bvy * perpY);
          const pHitProb = clamp(0.76 - ndist / 260.0 - bLat / 360.0, 0.12, 0.92);
          const pDmg = (0.13 + (plVenom ? 0.05 : 0.0)) * pHitProb;
          plHits += pDmg;
          bv = clamp(bv - pDmg, 0.0, 1.0);
          pCd = 0.62;
        }

        const pWall = wallClearance(px, py, arenaW, arenaH, wallMargin);
        const bWall = wallClearance(bx, by, arenaW, arenaH, wallMargin);
        wallAcc += clamp(1.0 - pWall / 66.0, 0.0, 1.0) - clamp(1.0 - bWall / 58.0, 0.0, 1.0);

        const sinRel = ndist > 1e-4 ? -ndy / ndist : 0.0;
        const flankAlign = Math.max(0.0, sinRel * flankSign);
        flankAcc += flankAlign * Math.abs(plSkew);

        const idealD = botVenom ? 90.0 : 112.0;
        spacingAcc += clamp(1.0 - Math.abs(ndist - idealD) / 130.0, 0.0, 1.0);

        if (plPhase === 4 && (tactic === 0 || tactic === 2)) {
          recPunishAcc += 1.0;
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
        weightsScratch[11] * repeatPenalty;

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
