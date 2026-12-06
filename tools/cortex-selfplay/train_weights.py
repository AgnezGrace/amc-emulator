#!/usr/bin/env python3
"""
AMC CORTEX Apex — Offline Evolutionary Self-Play Weight Optimizer.
Zero external dependencies (Python 3.12 stdlib only).
Trains the 12 tactical evaluation weights used identically by Rust/WASM and TS rollouts
against 5 distinct player archetypes, then writes src/core/cortexTrainedWeights.json.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import List, Sequence, Tuple

ARENA_W = 360.0
ARENA_H = 640.0
WALL_MARGIN = 12.0
BODY_INSET = WALL_MARGIN + 9.8
TACTIC_COUNT = 9
WEIGHT_COUNT = 12

BASELINE_WEIGHTS: List[float] = [
    1.00,  # wStrikeWindow
    1.00,  # wHitAvoid
    0.85,  # wFlankWeakSide
    0.75,  # wWallTrap
    0.90,  # wVenomAdvantage
    0.65,  # wSpacingControl
    0.95,  # wFinishKill
    0.90,  # wRecoveryPunish
    0.95,  # wSurvivalMargin
    0.75,  # wCortexFollow
    0.60,  # wTempoPressure
    0.55,  # wAntiRepeat
]


class Xorshift32:
    def __init__(self, seed: int) -> None:
        self.state = seed & 0xFFFFFFFF
        if self.state == 0:
            self.state = 0x6D2B79F5

    def next(self) -> float:
        x = self.state
        x ^= (x << 13) & 0xFFFFFFFF
        x ^= (x >> 17) & 0xFFFFFFFF
        x ^= (x << 5) & 0xFFFFFFFF
        self.state = x
        return x / 4294967296.0


def clamp(v: float, lo: float, hi: float) -> float:
    if not math.isfinite(v):
        return lo
    return lo if v < lo else (hi if v > hi else v)


def sigmoid(x: float) -> float:
    c = clamp(x, -12.0, 12.0)
    return 1.0 / (1.0 + math.exp(-c))


def wall_clearance(x: float, y: float) -> float:
    return max(0.0, min(x - WALL_MARGIN, ARENA_W - WALL_MARGIN - x, y - WALL_MARGIN, ARENA_H - WALL_MARGIN - y))


def clamp_arena(x: float, y: float) -> Tuple[float, float]:
    return clamp(x, BODY_INSET, ARENA_W - BODY_INSET), clamp(y, BODY_INSET, ARENA_H - BODY_INSET)


def sample_mode(u: float, probs: Sequence[float]) -> int:
    acc = 0.0
    for i in range(5):
        acc += probs[i]
        if u < acc:
            return i
    return 5


def evaluate_rollouts(
    state: Sequence[float],
    priors: Sequence[float],
    weights: Sequence[float],
    rng: Xorshift32,
) -> int:
    bot_x0, bot_y0, bot_vx0, bot_vy0 = state[0], state[1], state[2], state[3]
    bot_v0 = clamp(state[5], 0.0, 1.0)
    bot_venom = state[6] > 0.5
    bot_poison = clamp(state[7], 0.0, 1.0)
    bot_limb = clamp(state[8], 0.0, 1.0)
    bot_phase = round(state[10])

    pl_x0, pl_y0, pl_vx0, pl_vy0 = state[12], state[13], state[14], state[15]
    pl_v0 = clamp(state[17], 0.0, 1.0)
    pl_venom = state[18] > 0.5
    pl_poison = clamp(state[19], 0.0, 1.0)
    pl_limb = clamp(state[20], 0.0, 1.0)
    pl_skew = clamp(state[21], -1.0, 1.0)
    pl_phase = round(state[22])

    threat = clamp(state[27], 0.0, 1.0)
    rollouts = int(clamp(round(state[29]), 1.0, 24.0))
    horizon = int(clamp(round(state[30]), 4.0, 16.0))
    orbit_sign = -1.0 if state[31] < 0.0 else 1.0

    p_raw = [clamp(priors[i], 0.001, 1.0) for i in range(6)]
    p_sum = sum(p_raw)
    p_dist = [v / p_sum for v in p_raw]
    shift_signal = clamp(priors[15], 0.0, 1.0)

    dt = 0.065
    drag = 2.02
    bot_cap = 335.0 * (0.22 + 0.78 * bot_limb) * (1.0 - 0.38 * bot_poison)
    pl_cap = 335.0 * (0.22 + 0.78 * pl_limb) * (1.0 - 0.38 * pl_poison)
    bot_accel = 290.0 * (0.35 + 0.65 * bot_limb) * (1.0 - 0.35 * bot_poison)
    pl_accel = 290.0 * (0.35 + 0.65 * pl_limb) * (1.0 - 0.35 * pl_poison)
    center_x = ARENA_W * 0.5
    center_y = ARENA_H * 0.5
    flank_sign = -1.0 if pl_skew >= 0.0 else 1.0

    best_idx = 0
    best_score = -1.0

    for tactic in range(TACTIC_COUNT):
        total_u = 0.0
        for _ in range(rollouts):
            p_mode = sample_mode(rng.next(), p_dist)
            jitter_a = (rng.next() - 0.5) * 0.26
            jitter_b = (rng.next() - 0.5) * 0.22

            bx, by, bvx, bvy, bv = bot_x0, bot_y0, bot_vx0, bot_vy0, bot_v0
            b_cd = 0.28 if bot_phase == 4 else 0.0

            px, py, pvx, pvy, pv = pl_x0, pl_y0, pl_vx0, pl_vy0, pl_v0
            p_cd = 0.30 if pl_phase == 4 else (0.0 if pl_phase in (2, 3) else 0.14)

            bot_hits = 0.0
            pl_hits = 0.0
            flank_acc = 0.0
            wall_acc = 0.0
            spacing_acc = 0.0
            rec_punish_acc = 0.0

            for step in range(horizon):
                dx = px - bx
                dy = py - by
                dist = math.hypot(dx, dy)
                inv_d = 1.0 / dist if dist > 1e-4 else 0.0
                dir_x = dx * inv_d if dist > 1e-4 else 0.0
                dir_y = dy * inv_d if dist > 1e-4 else 1.0
                perp_x = -dir_y
                perp_y = dir_x

                if tactic == 0:
                    lead = clamp(dist / 520.0, 0.03, 0.14)
                    tx = px + pvx * lead - bx
                    ty = py + pvy * lead - by
                    tl = math.hypot(tx, ty)
                    if tl > 1e-4:
                        b_des_x, b_des_y, b_drive = tx / tl, ty / tl, (1.0 if dist > 72.0 else 0.72)
                    else:
                        b_des_x, b_des_y, b_drive = dir_x, dir_y, 0.75
                elif tactic == 1:
                    w1 = wall_clearance(bx + (perp_x + dir_x * 0.22) * 85.0, by + (perp_y + dir_y * 0.22) * 85.0)
                    w2 = wall_clearance(bx + (-perp_x + dir_x * 0.22) * 85.0, by + (-perp_y + dir_y * 0.22) * 85.0)
                    side = 1.0 if w1 >= w2 else -1.0
                    vx = perp_x * side + dir_x * (0.18 + jitter_a * 0.25)
                    vy = perp_y * side + dir_y * (0.18 + jitter_a * 0.25)
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.96
                elif tactic == 2:
                    ang = math.atan2(-dir_y, -dir_x) + flank_sign * 0.42 + jitter_b * 0.3
                    tx = px + pvx * 0.16 + math.cos(ang) * 54.0 - bx
                    ty = py + pvy * 0.16 + math.sin(ang) * 54.0 - by
                    tl = math.hypot(tx, ty)
                    b_des_x, b_des_y, b_drive = (tx / tl, ty / tl, 1.0) if tl > 1e-4 else (dir_x, dir_y, 0.8)
                elif tactic == 3:
                    vx = -dir_x + (center_x - bx) * 0.006
                    vy = -dir_y + (center_y - by) * 0.006
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = (vx / vl, vy / vl, 0.92) if vl > 1e-4 else (-dir_x, -dir_y, 0.9)
                elif tactic == 4:
                    desired_r = 86.0 if bot_venom else 116.0
                    radial_err = clamp((dist - desired_r) / 60.0, -0.7, 0.7)
                    vx = perp_x * orbit_sign + dir_x * radial_err
                    vy = perp_y * orbit_sign + dir_y * radial_err
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.85
                elif tactic == 5:
                    flip = -orbit_sign if step < horizon // 2 else orbit_sign
                    vx = perp_x * flip + dir_x * 0.12
                    vy = perp_y * flip + dir_y * 0.12
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.92
                elif tactic == 6:
                    radial_err = clamp((dist - 138.0) / 55.0, -0.75, 0.75)
                    vx = dir_x * radial_err + perp_x * orbit_sign * 0.35
                    vy = dir_y * radial_err + perp_y * orbit_sign * 0.35
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.76
                elif tactic == 7:
                    cx = center_x - bx
                    cy = center_y - by
                    cl = math.hypot(cx, cy)
                    b_des_x, b_des_y, b_drive = (cx / cl, cy / cl, 0.94) if cl > 1e-4 else (perp_x, perp_y, 0.5)
                else:
                    b_des_x, b_des_y, b_drive = 0.0, 0.0, 0.0

                if p_mode in (0, 5):
                    p_des_x = -dir_x + perp_x * jitter_a * 0.25
                    p_des_y = -dir_y + perp_y * jitter_a * 0.25
                    p_drive = 0.96 if dist > 62.0 else 0.65
                elif p_mode == 1:
                    vx, vy = -perp_x - dir_x * 0.12, -perp_y - dir_y * 0.12
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.92
                elif p_mode == 2:
                    vx, vy = perp_x - dir_x * 0.12, perp_y - dir_y * 0.12
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.92
                elif p_mode == 3:
                    vx, vy = dir_x + (center_x - px) * 0.005, dir_y + (center_y - py) * 0.005
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.90
                else:
                    radial_err = clamp((dist - 138.0) / 60.0, -0.6, 0.6)
                    vx, vy = -dir_x * radial_err + perp_x * 0.3, -dir_y * radial_err + perp_y * 0.3
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.72

                bvx += (b_des_x * bot_accel * b_drive - bvx * drag) * dt
                bvy += (b_des_y * bot_accel * b_drive - bvy * drag) * dt
                bspd = math.hypot(bvx, bvy)
                if bspd > bot_cap and bspd > 1e-4:
                    bvx *= bot_cap / bspd
                    bvy *= bot_cap / bspd
                bx, by = clamp_arena(bx + bvx * dt, by + bvy * dt)

                pvx += (p_des_x * pl_accel * p_drive - pvx * drag) * dt
                pvy += (p_des_y * pl_accel * p_drive - pvy * drag) * dt
                pspd = math.hypot(pvx, pvy)
                if pspd > pl_cap and pspd > 1e-4:
                    pvx *= pl_cap / pspd
                    pvy *= pl_cap / pspd
                px, py = clamp_arena(px + pvx * dt, py + pvy * dt)

                b_cd = max(0.0, b_cd - dt)
                p_cd = max(0.0, p_cd - dt)

                ndist = math.hypot(px - bx, py - by)
                if tactic in (0, 2) and b_cd <= 0.0 and ndist <= 132.0:
                    p_lat = abs(pvx * (-dy * inv_d) + pvy * (dx * inv_d))
                    hit_prob = clamp(0.82 - (ndist / 260.0) - (p_lat / 420.0) + (0.25 if pl_phase == 4 else 0.0), 0.15, 0.96)
                    dmg = (0.14 + (0.05 if bot_venom else 0.0)) * hit_prob
                    bot_hits += dmg
                    pv = clamp(pv - dmg, 0.0, 1.0)
                    b_cd = 0.56

                if (p_mode in (0, 5) or pl_phase in (2, 3)) and p_cd <= 0.0 and ndist <= 128.0:
                    b_lat = abs(bvx * perp_x + bvy * perp_y)
                    p_hit_prob = clamp(0.76 - (ndist / 260.0) - (b_lat / 360.0), 0.12, 0.92)
                    p_dmg = (0.13 + (0.05 if pl_venom else 0.0)) * p_hit_prob
                    pl_hits += p_dmg
                    bv = clamp(bv - p_dmg, 0.0, 1.0)
                    p_cd = 0.62

                p_wall = wall_clearance(px, py)
                b_wall = wall_clearance(bx, by)
                wall_acc += clamp(1.0 - p_wall / 66.0, 0.0, 1.0) - clamp(1.0 - b_wall / 58.0, 0.0, 1.0)
                rel_ang = math.atan2(by - py, bx - px)
                flank_acc += max(0.0, math.sin(rel_ang) * flank_sign) * abs(pl_skew)
                ideal_d = 90.0 if bot_venom else 112.0
                spacing_acc += clamp(1.0 - abs(ndist - ideal_d) / 130.0, 0.0, 1.0)
                if pl_phase == 4 and tactic in (0, 2):
                    rec_punish_acc += 1.0

            inv_h = 1.0 / horizon
            strike_window = clamp(bot_hits * 2.4, 0.0, 1.5)
            hit_avoid = clamp(1.0 - pl_hits * 2.6, -1.0, 1.0)
            flank_weak = flank_acc * inv_h * 1.4
            wall_trap = wall_acc * inv_h
            if bot_venom and not pl_venom:
                venom_adv = 0.75 if tactic in (0, 2) else -0.25
            elif pl_venom and not bot_venom:
                venom_adv = 0.60 if tactic in (1, 3, 4) else -0.35
            else:
                venom_adv = 0.0
            spacing_ctrl = spacing_acc * inv_h
            finish_kill = (0.45 - pl_v0) * 2.4 if (pl_v0 < 0.42 and tactic in (0, 2)) else 0.0
            rec_punish = rec_punish_acc * inv_h
            if bv < 0.36 or bot_limb < 0.45:
                survival_margin = 0.85 if tactic in (1, 3, 7) else -0.45
            else:
                survival_margin = bv - bot_v0 * 0.4
            cortex_prior = clamp(priors[6 + tactic], 0.0, 1.0) - 0.5
            tempo_pressure = (0.42 + threat * 0.25) if tactic in (0, 2, 4, 5) else (-0.38 if tactic == 8 else 0.08)
            if tactic == 8 and bot_v0 > 0.5 and pl_v0 > 0.35:
                repeat_penalty = 0.75
            elif shift_signal > 0.25 and tactic in (5, 1):
                repeat_penalty = -0.45
            else:
                repeat_penalty = 0.0

            u = (
                weights[0] * strike_window
                + weights[1] * hit_avoid
                + weights[2] * flank_weak
                + weights[3] * wall_trap
                + weights[4] * venom_adv
                + weights[5] * spacing_ctrl
                + weights[6] * finish_kill
                + weights[7] * rec_punish
                + weights[8] * survival_margin
                + weights[9] * cortex_prior * (1.0 + shift_signal)
                + weights[10] * tempo_pressure
                - weights[11] * repeat_penalty
            )
            total_u += u

        norm_score = sigmoid((total_u / rollouts) * 0.55)
        if norm_score > best_score:
            best_score = norm_score
            best_idx = tactic

    return best_idx


def choose_archetype_mode(archetype: int, step: int, dist: float, bot_venom: bool, pl_venom: bool, pl_phase: int, rng: Xorshift32) -> int:
    r = rng.next()
    if archetype == 0:
        # Aggressive rusher
        return 5 if (dist < 130.0 and r < 0.72) else 0
    if archetype == 1:
        # Kiter / sniper
        if pl_phase == 4 or dist < 85.0:
            return 3
        return 5 if (112.0 <= dist <= 160.0 and r < 0.6) else (1 if r < 0.5 else 2)
    if archetype == 2:
        # Habit-switching flanker (left first half, right second half)
        if step < 65:
            return 1 if r < 0.80 else 5
        return 2 if r < 0.80 else 5
    if archetype == 3:
        # Feint / mix-up master
        if bot_venom and dist < 135.0:
            return 4
        if dist < 110.0 and r < 0.45:
            return 5
        return (step // 10) % 4 + 1
    # Venom opportunist
    if pl_venom:
        return 5 if dist < 138.0 else 0
    return 4 if dist < 155.0 else 3


def simulate_bout(weights: Sequence[float], archetype: int, seed: int) -> float:
    rng = Xorshift32(seed)
    bx, by, bvx, bvy, bv = 180.0, 155.0, 0.0, 0.0, 1.0
    px, py, pvx, pvy, pv = 180.0, 485.0, 0.0, 0.0, 1.0
    b_limb, p_limb = 1.0, 1.0
    b_venom_cd, p_venom_cd = 0.0, 0.0
    b_poison, p_poison = 0.0, 0.0
    b_phase, p_phase = 0, 0
    b_phase_t, p_phase_t = 0.0, 0.0
    b_skew, p_skew = 0.0, (0.35 if archetype == 2 else -0.25)

    # Fast adaptive prior mimicking CORTEX v2 observation decay
    obs = [1.0 / 6.0] * 6
    prior_tactics = [0.5] * 9
    dt = 0.09
    drag = 2.02
    tactic = 2
    orbit_sign = 1.0
    bouts_steps = 84

    for step in range(bouts_steps):
        dx = px - bx
        dy = py - by
        dist = math.hypot(dx, dy)
        inv_d = 1.0 / dist if dist > 1e-4 else 0.0
        dir_x = dx * inv_d if dist > 1e-4 else 0.0
        dir_y = dy * inv_d if dist > 1e-4 else 1.0
        perp_x, perp_y = -dir_y, dir_x

        if step % 6 == 0:
            s_vec = [
                bx, by, bvx, bvy, math.atan2(dy, dx), bv, 1.0 if b_venom_cd <= 0.0 else 0.0, b_poison,
                b_limb, b_skew, float(b_phase), b_phase_t,
                px, py, pvx, pvy, math.atan2(-dy, -dx), pv, 1.0 if p_venom_cd <= 0.0 else 0.0, p_poison,
                p_limb, p_skew, float(p_phase), p_phase_t,
                ARENA_W, ARENA_H, WALL_MARGIN, 0.85, float((seed + step * 97) & 0x7FFFFFFF), 2.0, 5.0, orbit_sign,
            ]
            obs_sum = sum(obs)
            priors = [v / obs_sum for v in obs] + prior_tactics + [0.25]
            tactic = evaluate_rollouts(s_vec, priors, weights, rng)
            if tactic == 5:
                orbit_sign = -orbit_sign

        p_mode = choose_archetype_mode(archetype, step, dist, b_venom_cd <= 0.0, p_venom_cd <= 0.0, p_phase, rng)
        for i in range(6):
            obs[i] *= 0.90
        obs[p_mode] += 1.0

        b_cap = 335.0 * (0.22 + 0.78 * b_limb) * (1.0 - 0.38 * b_poison)
        p_cap = 335.0 * (0.22 + 0.78 * p_limb) * (1.0 - 0.38 * p_poison)
        b_acc = 290.0 * (0.35 + 0.65 * b_limb) * (1.0 - 0.35 * b_poison)
        p_acc = 290.0 * (0.35 + 0.65 * p_limb) * (1.0 - 0.35 * p_poison)
        cx, cy = ARENA_W * 0.5, ARENA_H * 0.5
        flank_sign = -1.0 if p_skew >= 0.0 else 1.0

        if tactic == 0:
            b_dx, b_dy, b_dr = dir_x, dir_y, 0.95
        elif tactic == 1:
            w1 = wall_clearance(bx + perp_x * 75.0, by + perp_y * 75.0)
            w2 = wall_clearance(bx - perp_x * 75.0, by - perp_y * 75.0)
            s = 1.0 if w1 >= w2 else -1.0
            vx, vy = perp_x * s + dir_x * 0.2, perp_y * s + dir_y * 0.2
            vl = math.hypot(vx, vy)
            b_dx, b_dy, b_dr = vx / vl, vy / vl, 0.95
        elif tactic == 2:
            ang = math.atan2(-dir_y, -dir_x) + flank_sign * 0.4
            tx, ty = px + math.cos(ang) * 52.0 - bx, py + math.sin(ang) * 52.0 - by
            tl = math.hypot(tx, ty)
            b_dx, b_dy, b_dr = (tx / tl, ty / tl, 1.0) if tl > 1e-4 else (dir_x, dir_y, 0.8)
        elif tactic == 3:
            vx, vy = -dir_x + (cx - bx) * 0.005, -dir_y + (cy - by) * 0.005
            vl = math.hypot(vx, vy)
            b_dx, b_dy, b_dr = (vx / vl, vy / vl, 0.9) if vl > 1e-4 else (-dir_x, -dir_y, 0.9)
        elif tactic == 4:
            r_err = clamp((dist - 104.0) / 60.0, -0.7, 0.7)
            vx, vy = perp_x * orbit_sign + dir_x * r_err, perp_y * orbit_sign + dir_y * r_err
            vl = math.hypot(vx, vy)
            b_dx, b_dy, b_dr = vx / vl, vy / vl, 0.85
        elif tactic == 5:
            vx, vy = perp_x * orbit_sign + dir_x * 0.15, perp_y * orbit_sign + dir_y * 0.15
            vl = math.hypot(vx, vy)
            b_dx, b_dy, b_dr = vx / vl, vy / vl, 0.9
        elif tactic == 6:
            r_err = clamp((dist - 138.0) / 55.0, -0.75, 0.75)
            vx, vy = dir_x * r_err + perp_x * 0.35, dir_y * r_err + perp_y * 0.35
            vl = math.hypot(vx, vy)
            b_dx, b_dy, b_dr = vx / vl, vy / vl, 0.76
        elif tactic == 7:
            vx, vy = cx - bx, cy - by
            vl = math.hypot(vx, vy)
            b_dx, b_dy, b_dr = (vx / vl, vy / vl, 0.92) if vl > 1e-4 else (perp_x, perp_y, 0.5)
        else:
            b_dx, b_dy, b_dr = 0.0, 0.0, 0.0

        if p_mode in (0, 5):
            p_dx, p_dy, p_dr = -dir_x, -dir_y, 0.94
        elif p_mode == 1:
            vx, vy = -perp_x - dir_x * 0.1, -perp_y - dir_y * 0.1
            vl = math.hypot(vx, vy)
            p_dx, p_dy, p_dr = vx / vl, vy / vl, 0.92
        elif p_mode == 2:
            vx, vy = perp_x - dir_x * 0.1, perp_y - dir_y * 0.1
            vl = math.hypot(vx, vy)
            p_dx, p_dy, p_dr = vx / vl, vy / vl, 0.92
        elif p_mode == 3:
            vx, vy = dir_x + (cx - px) * 0.005, dir_y + (cy - py) * 0.005
            vl = math.hypot(vx, vy)
            p_dx, p_dy, p_dr = vx / vl, vy / vl, 0.88
        else:
            r_err = clamp((dist - 138.0) / 55.0, -0.6, 0.6)
            vx, vy = -dir_x * r_err + perp_x * 0.25, -dir_y * r_err + perp_y * 0.25
            vl = math.hypot(vx, vy)
            p_dx, p_dy, p_dr = vx / vl, vy / vl, 0.74

        bvx += (b_dx * b_acc * b_dr - bvx * drag) * dt
        bvy += (b_dy * b_acc * b_dr - bvy * drag) * dt
        bspd = math.hypot(bvx, bvy)
        if bspd > b_cap and bspd > 1e-4:
            bvx *= b_cap / bspd
            bvy *= b_cap / bspd
        bx, by = clamp_arena(bx + bvx * dt, by + bvy * dt)

        pvx += (p_dx * p_acc * p_dr - pvx * drag) * dt
        pvy += (p_dy * p_acc * p_dr - pvy * drag) * dt
        pspd = math.hypot(pvx, pvy)
        if pspd > p_cap and pspd > 1e-4:
            pvx *= p_cap / pspd
            pvy *= p_cap / pspd
        px, py = clamp_arena(px + pvx * dt, py + pvy * dt)

        b_venom_cd = max(0.0, b_venom_cd - dt)
        p_venom_cd = max(0.0, p_venom_cd - dt)
        b_poison = max(0.0, b_poison - dt * 0.18)
        p_poison = max(0.0, p_poison - dt * 0.18)
        bv = max(0.0, bv - b_poison * 0.018 * dt)
        pv = max(0.0, pv - p_poison * 0.018 * dt)

        if b_phase == 4:
            b_phase_t -= dt
            if b_phase_t <= 0.0:
                b_phase = 0
        if p_phase == 4:
            p_phase_t -= dt
            if p_phase_t <= 0.0:
                p_phase = 0

        ndist = math.hypot(px - bx, py - by)
        if tactic in (0, 2) and b_phase == 0 and ndist <= 136.0:
            p_lat = abs(pvx * perp_x + pvy * perp_y)
            hit_p = clamp(0.84 - (ndist / 260.0) - (p_lat / 410.0) + (0.24 if p_phase == 4 else 0.0), 0.14, 0.96)
            if rng.next() < hit_p:
                dmg = 0.14 + (0.04 if b_venom_cd <= 0.0 else 0.0)
                pv = max(0.0, pv - dmg)
                p_limb = max(0.2, p_limb - 0.07)
                if b_venom_cd <= 0.0:
                    b_venom_cd = 6.8
                    p_poison = 0.85
                prior_tactics[tactic] = clamp(prior_tactics[tactic] * 0.92 + 0.08, 0.05, 0.95)
            else:
                prior_tactics[tactic] = clamp(prior_tactics[tactic] * 0.92, 0.05, 0.95)
            b_phase = 4
            b_phase_t = 0.42

        if p_mode in (0, 5) and p_phase == 0 and ndist <= 134.0:
            b_lat = abs(bvx * perp_x + bvy * perp_y)
            hit_p = clamp(0.80 - (ndist / 260.0) - (b_lat / 360.0) + (0.20 if b_phase == 4 else 0.0), 0.12, 0.94)
            if rng.next() < hit_p:
                dmg = 0.14 + (0.04 if p_venom_cd <= 0.0 else 0.0)
                bv = max(0.0, bv - dmg)
                b_limb = max(0.2, b_limb - 0.07)
                if p_venom_cd <= 0.0:
                    p_venom_cd = 6.8
                    b_poison = 0.85
            p_phase = 4
            p_phase_t = 0.44

        if bv <= 0.0 or pv <= 0.0:
            break

    win_bonus = 1.0 if pv <= 0.0 and bv > 0.0 else (-1.0 if bv <= 0.0 else 0.0)
    return win_bonus + (bv - pv) * 1.8 + (b_limb - p_limb) * 0.4


def evaluate_fitness(weights: Sequence[float], seed: int, reps: int = 1) -> Tuple[float, int]:
    total = 0.0
    bouts = 0
    for arch in range(5):
        for rep in range(reps):
            total += simulate_bout(weights, arch, seed + arch * 131 + rep * 37)
            bouts += 1
    return total / bouts, bouts


def train(generations: int, pop_size: int, seed: int, out_path: Path) -> None:
    rng = Xorshift32(seed)
    baseline_fit, bouts_per_eval = evaluate_fitness(BASELINE_WEIGHTS, seed ^ 0x41C64E6D, reps=1)
    best_weights = list(BASELINE_WEIGHTS)
    best_fit = baseline_fit
    total_bouts = bouts_per_eval

    population: List[List[float]] = [list(BASELINE_WEIGHTS)]
    for _ in range(pop_size - 1):
        cand = [clamp(w + (rng.next() - 0.5) * 0.5, 0.1, 2.8) for w in BASELINE_WEIGHTS]
        population.append(cand)

    for gen in range(generations):
        scale = max(0.12, 0.48 * (1.0 - gen / max(1, generations)))
        scored: List[Tuple[float, List[float]]] = []
        for idx, cand in enumerate(population):
            fit, b = evaluate_fitness(cand, seed + gen * 1009 + idx * 17, reps=1)
            total_bouts += b
            scored.append((fit, cand))
        scored.sort(key=lambda item: item[0], reverse=True)

        if scored[0][0] > best_fit:
            best_fit = scored[0][0]
            best_weights = list(scored[0][1])

        elites = [scored[0][1], scored[1][1], best_weights]
        next_pop: List[List[float]] = [list(best_weights), list(scored[0][1])]
        while len(next_pop) < pop_size:
            parent = elites[int(rng.next() * len(elites)) % len(elites)]
            child = [clamp(w + (rng.next() - 0.5) * 2.0 * scale, 0.05, 3.0) for w in parent]
            next_pop.append(child)
        population = next_pop

    final_best_fit, b1 = evaluate_fitness(best_weights, seed ^ 0x5A179B31, reps=4)
    final_base_fit, b2 = evaluate_fitness(BASELINE_WEIGHTS, seed ^ 0x5A179B31, reps=4)
    total_bouts += b1 + b2

    payload = {
        "version": 1,
        "seed": seed,
        "generations": generations,
        "boutsEvaluated": total_bouts,
        "baselineFitness": round(final_base_fit, 6),
        "trainedFitness": round(final_best_fit, 6),
        "weights": [round(w, 6) for w in best_weights],
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(
        f"[train_weights] Done: baseline={payload['baselineFitness']} "
        f"trained={payload['trainedFitness']} bouts={total_bouts} -> {out_path}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Train AMC CORTEX tactical weights via offline self-play.")
    parser.add_argument("--generations", type=int, default=16)
    parser.add_argument("--pop", type=int, default=14)
    parser.add_argument("--seed", type=int, default=2026)
    parser.add_argument("--out", type=Path, default=Path("src/core/cortexTrainedWeights.json"))
    args = parser.parse_args()
    train(args.generations, args.pop, args.seed, args.out)


if __name__ == "__main__":
    main()
