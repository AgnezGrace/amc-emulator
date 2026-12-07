#!/usr/bin/env python3
"""
AMC CORTEX Apex (ABI v2) — White Labyrinth Evolutionary Self-Play Trainer & Tournament Validator.
Zero external dependencies (Python 3.12 stdlib only).

Features:
- Loads canonical labyrinth wall geometry from src/games/10-neurophage/labyrinthLayout.json
- Precomputes exact all-pairs 4-neighbor BFS tables for O(1) maze navigation during rollouts & bouts
- Exact Python port of the ABI v2 rollout kernel (16 weights) + legacy ABI v1 comparator (12 weights)
- Trains against 7 training archetypes across randomized symmetric labyrinth spawns
- Validates candidates in a held-out tournament against:
    * All 7 training archetypes on unseen held-out seeds
    * 3 unfamiliar held-out archetypes (deceptive rhythm-shifter, maze marathon kiter, chokepoint guardian)
    * Direct head-to-head CORTEX vs CORTEX duels (with side swaps) against historical champions & baseline
- Writes candidates to tools/cortex-selfplay/candidates/ by default (never silently overwrites production).
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import os
import time
from collections import deque
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

ARENA_W = 360.0
ARENA_H = 640.0
WALL_MARGIN = 12.0
BODY_RADIUS = 6.8
BODY_INSET = WALL_MARGIN + BODY_RADIUS
GRID_CELL = 16.0
TACTIC_COUNT = 9
WEIGHT_COUNT = 16
LEGACY_WEIGHT_COUNT = 12

DEFAULT_LAYOUT_PATH = Path("src/games/10-neurophage/labyrinthLayout.json")

BASELINE_WEIGHTS_V2: List[float] = [
    1.00,  # 0: wStrikeWindow
    1.00,  # 1: wHitAvoid
    0.70,  # 2: wFlankWeakSide
    0.75,  # 3: wWallTrap
    0.90,  # 4: wVenomAdvantage
    0.75,  # 5: wSpacingControl
    0.95,  # 6: wFinishKill
    0.90,  # 7: wRecoveryPunish
    0.95,  # 8: wSurvivalMargin
    0.75,  # 9: wCortexFollow
    0.65,  # 10: wTempoPressure
    0.55,  # 11: wAntiRepeat
    0.75,  # 12: wLosControl
    0.70,  # 13: wEscapeRoutes
    0.75,  # 14: wRoutePressure
    0.75,  # 15: wCorridorIntercept
]

# Symmetric spawn pairs inside White Labyrinth v2 (180-deg rotational symmetry around (180, 320))
SPAWN_PAIRS: List[Tuple[Tuple[float, float], Tuple[float, float]]] = [
    ((180.0, 110.0), (180.0, 530.0)),  # Standard duel chambers
    ((36.0, 42.0), (324.0, 598.0)),    # Diagonal corner alcoves
    ((324.0, 110.0), (36.0, 530.0)),   # Opposite wing corridors
    ((96.0, 170.0), (264.0, 470.0)),   # Mid-labyrinth choke approaches
    ((36.0, 290.0), (324.0, 350.0)),   # Central monolith flanks
]

ARCHETYPE_NAMES: Dict[int, str] = {
    0: "corridor_rusher",
    1: "maze_kiter",
    2: "habit_switching_flanker",
    3: "feint_mixup_master",
    4: "venom_cover_opportunist",
    5: "corner_ambusher",
    6: "island_pressurer",
    # Held-out unfamiliar archetypes (never used during training)
    7: "unfamiliar_deceptive_rhythm_shifter",
    8: "unfamiliar_maze_marathon_kiter",
    9: "unfamiliar_chokepoint_guardian",
}

TRAINING_ARCHETYPES = [0, 1, 2, 3, 4, 5, 6]
UNFAMILIAR_ARCHETYPES = [7, 8, 9]


class Xorshift32:
    __slots__ = ("state",)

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


class MazeEnv:
    """Precomputed White Labyrinth geometry, collision, LOS, openness, and O(1) BFS tables."""

    def __init__(self, walls: Sequence[Tuple[float, float, float, float]]) -> None:
        self.walls = list(walls)
        self.wall_count = len(self.walls)
        self.cols = int(ARENA_W // GRID_CELL)
        self.rows = int(ARENA_H // GRID_CELL)
        self.total = self.cols * self.rows
        self.blocked = [0] * self.total
        self.openness = [1.0] * self.total
        self.nearest_free = [0] * self.total
        self.bfs_fields: Dict[int, List[int]] = {}

        if self.wall_count > 0:
            for r in range(self.rows):
                cy = (r + 0.5) * GRID_CELL
                for c in range(self.cols):
                    cx = (c + 0.5) * GRID_CELL
                    d = self.obstacle_clearance(cx, cy)
                    self.blocked[r * self.cols + c] = 1 if d < 6.2 else 0

            for r in range(self.rows):
                for c in range(self.cols):
                    idx = r * self.cols + c
                    if self.blocked[idx]:
                        self.openness[idx] = 0.0
                        continue
                    free_cnt = 0
                    for dr in range(-2, 3):
                        nr = r + dr
                        if nr < 0 or nr >= self.rows:
                            continue
                        for dc in range(-2, 3):
                            nc = c + dc
                            if nc < 0 or nc >= self.cols:
                                continue
                            if not self.blocked[nr * self.cols + nc]:
                                free_cnt += 1
                    self.openness[idx] = free_cnt / 25.0

            # Precompute nearest free cell for every grid index
            for r in range(self.rows):
                cy = (r + 0.5) * GRID_CELL
                for c in range(self.cols):
                    idx = r * self.cols + c
                    if not self.blocked[idx]:
                        self.nearest_free[idx] = idx
                        continue
                    best_idx = idx
                    best_d2 = 1e18
                    for rad in range(1, 5):
                        r0 = max(0, r - rad)
                        r1 = min(self.rows - 1, r + rad)
                        c0 = max(0, c - rad)
                        c1 = min(self.cols - 1, c + rad)
                        for nr in range(r0, r1 + 1):
                            for nc in range(c0, c1 + 1):
                                nidx = nr * self.cols + nc
                                if self.blocked[nidx]:
                                    continue
                                ncx = (nc + 0.5) * GRID_CELL
                                ncy = (nr + 0.5) * GRID_CELL
                                d2 = (ncx - (c + 0.5) * GRID_CELL) ** 2 + (ncy - cy) ** 2
                                if d2 < best_d2:
                                    best_d2 = d2
                                    best_idx = nidx
                        if best_d2 < 1e17:
                            break
                    self.nearest_free[idx] = best_idx

            # Precompute all-pairs BFS fields for every free cell (~360 cells -> ~40ms total)
            for start in range(self.total):
                if self.blocked[start]:
                    continue
                dist = [-1] * self.total
                dist[start] = 0
                q = deque([start])
                cols = self.cols
                rows = self.rows
                blocked = self.blocked
                while q:
                    cur = q.popleft()
                    nd = dist[cur] + 1
                    c = cur % cols
                    r = cur // cols
                    if c > 0:
                        n = cur - 1
                        if not blocked[n] and dist[n] == -1:
                            dist[n] = nd
                            q.append(n)
                    if c + 1 < cols:
                        n = cur + 1
                        if not blocked[n] and dist[n] == -1:
                            dist[n] = nd
                            q.append(n)
                    if r > 0:
                        n = cur - cols
                        if not blocked[n] and dist[n] == -1:
                            dist[n] = nd
                            q.append(n)
                    if r + 1 < rows:
                        n = cur + cols
                        if not blocked[n] and dist[n] == -1:
                            dist[n] = nd
                            q.append(n)
                self.bfs_fields[start] = dist

    def cell_of(self, x: float, y: float) -> int:
        c = int(x // GRID_CELL)
        r = int(y // GRID_CELL)
        if c < 0:
            c = 0
        elif c >= self.cols:
            c = self.cols - 1
        if r < 0:
            r = 0
        elif r >= self.rows:
            r = self.rows - 1
        idx = r * self.cols + c
        return self.nearest_free[idx] if self.wall_count > 0 else idx

    def obstacle_clearance(self, x: float, y: float) -> float:
        min_all = min(
            x - WALL_MARGIN,
            ARENA_W - WALL_MARGIN - x,
            y - WALL_MARGIN,
            ARENA_H - WALL_MARGIN - y,
        )
        for rx, ry, rw, rh in self.walls:
            rx1 = rx + rw
            ry1 = ry + rh
            cx = rx if x < rx else (rx1 if x > rx1 else x)
            cy = ry if y < ry else (ry1 if y > ry1 else y)
            d = math.hypot(x - cx, y - cy)
            if d < min_all:
                min_all = d
        return min_all if min_all > 0.0 else 0.0

    def has_los(self, ax: float, ay: float, bx: float, by: float, pad: float = 2.0) -> bool:
        if self.wall_count == 0:
            return True
        dx = bx - ax
        dy = by - ay
        for rx, ry, rw, rh in self.walls:
            min_x = rx - pad
            min_y = ry - pad
            max_x = rx + rw + pad
            max_y = ry + rh + pad

            t_min = 0.0
            t_max = 1.0

            if abs(dx) < 1e-7:
                if ax < min_x or ax > max_x:
                    continue
            else:
                inv_d = 1.0 / dx
                t1 = (min_x - ax) * inv_d
                t2 = (max_x - ax) * inv_d
                if t1 > t2:
                    t1, t2 = t2, t1
                if t1 > t_min:
                    t_min = t1
                if t2 < t_max:
                    t_max = t2
                if t_min > t_max:
                    continue

            if abs(dy) < 1e-7:
                if ay < min_y or ay > max_y:
                    continue
            else:
                inv_d = 1.0 / dy
                t1 = (min_y - ay) * inv_d
                t2 = (max_y - ay) * inv_d
                if t1 > t2:
                    t1, t2 = t2, t1
                if t1 > t_min:
                    t_min = t1
                if t2 < t_max:
                    t_max = t2
                if t_min > t_max:
                    continue

            if 0.0 <= t_min <= 1.0:
                return False
        return True

    def resolve_move(self, px: float, py: float, pvx: float, pvy: float) -> Tuple[float, float, float, float]:
        if self.wall_count > 0:
            r2 = BODY_RADIUS * BODY_RADIUS
            for _ in range(2):
                hit = False
                for rx, ry, rw, rh in self.walls:
                    rx1 = rx + rw
                    ry1 = ry + rh
                    cx = rx if px < rx else (rx1 if px > rx1 else px)
                    cy = ry if py < ry else (ry1 if py > ry1 else py)
                    dx = px - cx
                    dy = py - cy
                    dist_sq = dx * dx + dy * dy
                    if dist_sq >= r2:
                        continue
                    hit = True
                    if dist_sq > 1e-8:
                        d = math.sqrt(dist_sq)
                        nx = dx / d
                        ny = dy / d
                        pen = BODY_RADIUS - d
                    else:
                        d_l = px - rx
                        d_r = rx1 - px
                        d_t = py - ry
                        d_b = ry1 - py
                        m = min(d_l, d_r, d_t, d_b)
                        if m == d_l:
                            nx, ny, pen = -1.0, 0.0, d_l + BODY_RADIUS
                        elif m == d_r:
                            nx, ny, pen = 1.0, 0.0, d_r + BODY_RADIUS
                        elif m == d_t:
                            nx, ny, pen = 0.0, -1.0, d_t + BODY_RADIUS
                        else:
                            nx, ny, pen = 0.0, 1.0, d_b + BODY_RADIUS
                    px += nx * pen
                    py += ny * pen
                    vn = pvx * nx + pvy * ny
                    if vn < 0.0:
                        pvx -= nx * vn * 1.25
                        pvy -= ny * vn * 1.25
                if not hit:
                    break

        max_x = ARENA_W - BODY_INSET
        max_y = ARENA_H - BODY_INSET
        if px < BODY_INSET:
            px = BODY_INSET
            if pvx < 0.0:
                pvx = -pvx * 0.25
        elif px > max_x:
            px = max_x
            if pvx > 0.0:
                pvx = -pvx * 0.25
        if py < BODY_INSET:
            py = BODY_INSET
            if pvy < 0.0:
                pvy = -pvy * 0.25
        elif py > max_y:
            py = max_y
            if pvy > 0.0:
                pvy = -pvy * 0.25
        return px, py, pvx, pvy

    def field_for(self, x: float, y: float) -> Optional[List[int]]:
        if self.wall_count == 0:
            return None
        return self.bfs_fields.get(self.cell_of(x, y))

    def field_direction(self, x: float, y: float, field: Optional[List[int]], mode: int) -> Optional[Tuple[float, float]]:
        if field is None or self.wall_count == 0:
            return None
        cols = self.cols
        rows = self.rows
        cur = self.cell_of(x, y)
        c = cur % cols
        r = cur // cols
        cur_d = field[cur]
        cur_open = self.openness[cur]
        blocked = self.blocked
        openness = self.openness

        if mode == -1:
            best_score = float(cur_d) if cur_d >= 0 else 9999.0
        elif mode == 1:
            best_score = (float(cur_d) + cur_open * 3.0) if cur_d >= 0 else -9999.0
        else:
            best_score = cur_open

        best_dx = 0.0
        best_dy = 0.0
        for dr in (-1, 0, 1):
            nr = r + dr
            if nr < 0 or nr >= rows:
                continue
            for dc in (-1, 0, 1):
                if dr == 0 and dc == 0:
                    continue
                nc = c + dc
                if nc < 0 or nc >= cols:
                    continue
                n_idx = nr * cols + nc
                if blocked[n_idx]:
                    continue
                if dr != 0 and dc != 0:
                    if blocked[r * cols + nc] or blocked[nr * cols + c]:
                        continue
                nd = field[n_idx]
                if mode == -1:
                    if nd >= 0 and nd < best_score:
                        best_score = float(nd)
                        best_dx = float(dc)
                        best_dy = float(dr)
                elif mode == 1:
                    s = (float(nd) if nd >= 0 else 0.0) + openness[n_idx] * 3.0
                    if s > best_score:
                        best_score = s
                        best_dx = float(dc)
                        best_dy = float(dr)
                else:
                    s = openness[n_idx]
                    if s > best_score:
                        best_score = s
                        best_dx = float(dc)
                        best_dy = float(dr)

        l = math.hypot(best_dx, best_dy)
        if l > 1e-4:
            return best_dx / l, best_dy / l
        return None

    def sample_openness(self, x: float, y: float) -> float:
        if self.wall_count == 0:
            return 1.0
        return self.openness[self.cell_of(x, y)]

    def sample_steps(self, x: float, y: float, field: Optional[List[int]]) -> float:
        if field is None or self.wall_count == 0:
            return 0.0
        d = field[self.cell_of(x, y)]
        return float(d) if d >= 0 else 32.0


def load_labyrinth_env(layout_path: Path = DEFAULT_LAYOUT_PATH) -> MazeEnv:
    raw = json.loads(layout_path.read_text(encoding="utf-8"))
    walls = [(float(w["x"]), float(w["y"]), float(w["w"]), float(w["h"])) for w in raw["walls"]]
    return MazeEnv(walls)


def sample_mode(u: float, probs: Sequence[float]) -> int:
    acc = 0.0
    for i in range(5):
        acc += probs[i]
        if u < acc:
            return i
    return 5


def evaluate_rollouts_v2(
    state: Sequence[float],
    priors: Sequence[float],
    weights: Sequence[float],
    maze: MazeEnv,
    rng: Xorshift32,
) -> int:
    """Exact Python equivalent of the ABI v2 Rust/TS rollout kernel."""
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
    rollouts = int(clamp(round(state[29]), 1.0, 48.0))
    horizon = int(clamp(round(state[30]), 4.0, 24.0))
    orbit_sign = -1.0 if state[31] < 0.0 else 1.0

    p_raw = [clamp(priors[i], 0.001, 1.0) for i in range(6)]
    p_sum = sum(p_raw)
    p_dist = [v / p_sum for v in p_raw]
    shift_signal = clamp(priors[15], 0.0, 1.0)

    w = [clamp(weights[i] if i < len(weights) else 0.0, 0.0, 4.0) for i in range(WEIGHT_COUNT)]

    dt = 0.065
    drag = 2.35
    bot_cap = 420.0 * (0.22 + 0.78 * bot_limb) * (1.0 - 0.38 * bot_poison)
    pl_cap = 420.0 * (0.22 + 0.78 * pl_limb) * (1.0 - 0.38 * pl_poison)
    bot_accel = 430.0 * (0.35 + 0.65 * bot_limb) * (1.0 - 0.35 * bot_poison)
    pl_accel = 430.0 * (0.35 + 0.65 * pl_limb) * (1.0 - 0.35 * pl_poison)
    center_x = ARENA_W * 0.5
    center_y = ARENA_H * 0.5
    flank_sign = -1.0 if pl_skew >= 0.0 else 1.0

    pl_field = maze.field_for(pl_x0, pl_y0)
    bot_field = maze.field_for(bot_x0, bot_y0)
    start_path_steps = maze.sample_steps(bot_x0, bot_y0, pl_field)
    wall_count = maze.wall_count
    half_horizon = horizon // 2

    best_idx = 0
    best_score = -1.0

    for tactic in range(TACTIC_COUNT):
        total_u = 0.0
        for _ in range(rollouts):
            p_mode = sample_mode(rng.next(), p_dist)
            jitter_a = (rng.next() - 0.5) * 0.26
            jitter_b = (rng.next() - 0.5) * 0.22

            if tactic == 2:
                flank_delta = flank_sign * 0.42 + jitter_b * 0.3
                cos_flank = math.cos(flank_delta)
                sin_flank = math.sin(flank_delta)
            else:
                cos_flank, sin_flank = 1.0, 0.0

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
            los_ctrl_acc = 0.0
            escape_routes_acc = 0.0
            route_pressure_acc = 0.0

            for step in range(horizon):
                dx = px - bx
                dy = py - by
                dist = math.hypot(dx, dy)
                inv_d = 1.0 / dist if dist > 1e-4 else 0.0
                dir_x = dx * inv_d if dist > 1e-4 else 0.0
                dir_y = dy * inv_d if dist > 1e-4 else 1.0
                perp_x = -dir_y
                perp_y = dir_x
                step_los = maze.has_los(bx, by, px, py, 2.0)

                if tactic == 0:
                    nav_dir = maze.field_direction(bx, by, pl_field, -1) if (not step_los and wall_count > 0) else None
                    if nav_dir is not None:
                        b_des_x, b_des_y, b_drive = nav_dir[0], nav_dir[1], 1.0
                    else:
                        lead = clamp(dist / 560.0, 0.03, 0.14)
                        tx = px + pvx * lead * 0.68 - bx
                        ty = py + pvy * lead * 0.68 - by
                        tl = math.hypot(tx, ty)
                        if tl > 1e-4:
                            b_des_x, b_des_y, b_drive = tx / tl, ty / tl, (1.0 if dist > 62.0 else 0.68)
                        else:
                            b_des_x, b_des_y, b_drive = dir_x, dir_y, 0.72
                elif tactic == 1:
                    c1x = bx + (perp_x + dir_x * 0.2) * 68.0
                    c1y = by + (perp_y + dir_y * 0.2) * 68.0
                    c2x = bx + (-perp_x + dir_x * 0.2) * 68.0
                    c2y = by + (-perp_y + dir_y * 0.2) * 68.0
                    w1 = maze.obstacle_clearance(c1x, c1y) + maze.sample_openness(c1x, c1y) * 32.0 + (16.0 if not maze.has_los(c1x, c1y, px, py, 2.0) else 0.0)
                    w2 = maze.obstacle_clearance(c2x, c2y) + maze.sample_openness(c2x, c2y) * 32.0 + (16.0 if not maze.has_los(c2x, c2y, px, py, 2.0) else 0.0)
                    side = 1.0 if w1 >= w2 else -1.0
                    vx = perp_x * side + dir_x * (0.16 + jitter_a * 0.25)
                    vy = perp_y * side + dir_y * (0.16 + jitter_a * 0.25)
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.96
                elif tactic == 2:
                    nav_dir = maze.field_direction(bx, by, pl_field, -1) if (not step_los and wall_count > 0) else None
                    if nav_dir is not None:
                        b_des_x, b_des_y, b_drive = nav_dir[0], nav_dir[1], 1.0
                    else:
                        rot_x = -dir_x * cos_flank + dir_y * sin_flank
                        rot_y = -dir_y * cos_flank - dir_x * sin_flank
                        tx = px + pvx * 0.16 + rot_x * 58.0 - bx
                        ty = py + pvy * 0.16 + rot_y * 58.0 - by
                        tl = math.hypot(tx, ty)
                        b_des_x, b_des_y, b_drive = (tx / tl, ty / tl, 1.0) if tl > 1e-4 else (dir_x, dir_y, 0.8)
                elif tactic == 3:
                    nav_dir = maze.field_direction(bx, by, pl_field, 1) if wall_count > 0 else None
                    if nav_dir is not None:
                        b_des_x, b_des_y, b_drive = nav_dir[0], nav_dir[1], 0.94
                    else:
                        vx = -dir_x + (center_x - bx) * 0.006
                        vy = -dir_y + (center_y - by) * 0.006
                        vl = math.hypot(vx, vy)
                        b_des_x, b_des_y, b_drive = (vx / vl, vy / vl, 0.92) if vl > 1e-4 else (-dir_x, -dir_y, 0.9)
                elif tactic == 4:
                    desired_r = 78.0 if bot_venom else 96.0
                    radial_err = clamp((dist - desired_r) / 60.0, -0.7, 0.7)
                    vx = perp_x * orbit_sign + dir_x * radial_err
                    vy = perp_y * orbit_sign + dir_y * radial_err
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.86
                elif tactic == 5:
                    flip = -orbit_sign if step < half_horizon else orbit_sign
                    vx = perp_x * flip + dir_x * 0.12
                    vy = perp_y * flip + dir_y * 0.12
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.94
                elif tactic == 6:
                    radial_err = clamp((dist - 116.0) / 55.0, -0.75, 0.75)
                    vx = dir_x * radial_err + perp_x * orbit_sign * 0.38
                    vy = dir_y * radial_err + perp_y * orbit_sign * 0.38
                    vl = math.hypot(vx, vy)
                    b_des_x, b_des_y, b_drive = vx / vl, vy / vl, 0.78
                elif tactic == 7:
                    nav_dir = maze.field_direction(bx, by, pl_field, 0) if wall_count > 0 else None
                    if nav_dir is not None:
                        b_des_x, b_des_y, b_drive = nav_dir[0], nav_dir[1], 0.94
                    else:
                        cx = center_x - bx
                        cy = center_y - by
                        cl = math.hypot(cx, cy)
                        b_des_x, b_des_y, b_drive = (cx / cl, cy / cl, 0.94) if cl > 1e-4 else (perp_x, perp_y, 0.5)
                else:
                    b_des_x, b_des_y, b_drive = 0.0, 0.0, 0.0

                if p_mode in (0, 5):
                    nav_p = maze.field_direction(px, py, bot_field, -1) if (not step_los and wall_count > 0) else None
                    if nav_p is not None:
                        p_des_x, p_des_y, p_drive = nav_p[0], nav_p[1], 0.96
                    else:
                        p_des_x = -dir_x + perp_x * jitter_a * 0.25
                        p_des_y = -dir_y + perp_y * jitter_a * 0.25
                        p_drive = 0.96 if dist > 54.0 else 0.65
                elif p_mode == 1:
                    vx, vy = -perp_x - dir_x * 0.12, -perp_y - dir_y * 0.12
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.92
                elif p_mode == 2:
                    vx, vy = perp_x - dir_x * 0.12, perp_y - dir_y * 0.12
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.92
                elif p_mode == 3:
                    nav_p = maze.field_direction(px, py, bot_field, 1) if wall_count > 0 else None
                    if nav_p is not None:
                        p_des_x, p_des_y, p_drive = nav_p[0], nav_p[1], 0.90
                    else:
                        vx, vy = dir_x + (center_x - px) * 0.005, dir_y + (center_y - py) * 0.005
                        vl = math.hypot(vx, vy)
                        p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.90
                else:
                    radial_err = clamp((dist - 116.0) / 60.0, -0.6, 0.6)
                    vx, vy = -dir_x * radial_err + perp_x * 0.3, -dir_y * radial_err + perp_y * 0.3
                    vl = math.hypot(vx, vy)
                    p_des_x, p_des_y, p_drive = vx / vl, vy / vl, 0.72

                bvx += (b_des_x * bot_accel * b_drive - bvx * drag) * dt
                bvy += (b_des_y * bot_accel * b_drive - bvy * drag) * dt
                bspd = math.hypot(bvx, bvy)
                if bspd > bot_cap and bspd > 1e-4:
                    bvx *= bot_cap / bspd
                    bvy *= bot_cap / bspd
                bx, by, bvx, bvy = maze.resolve_move(bx + bvx * dt, by + bvy * dt, bvx, bvy)

                pvx += (p_des_x * pl_accel * p_drive - pvx * drag) * dt
                pvy += (p_des_y * pl_accel * p_drive - pvy * drag) * dt
                pspd = math.hypot(pvx, pvy)
                if pspd > pl_cap and pspd > 1e-4:
                    pvx *= pl_cap / pspd
                    pvy *= pl_cap / pspd
                px, py, pvx, pvy = maze.resolve_move(px + pvx * dt, py + pvy * dt, pvx, pvy)

                sdx = px - bx
                sdy = py - by
                sdist = math.hypot(sdx, sdy)
                if sdist < 20.5 and sdist > 1e-4:
                    snx, sny = sdx / sdist, sdy / sdist
                    push = (20.5 - sdist) * 0.5
                    bx -= snx * push
                    by -= sny * push
                    px += snx * push
                    py += sny * push

                b_cd = max(0.0, b_cd - dt)
                p_cd = max(0.0, p_cd - dt)

                ndx = px - bx
                ndy = py - by
                ndist = math.hypot(ndx, ndy)
                post_los = maze.has_los(bx, by, px, py, 2.0)

                if post_los and tactic in (0, 2) and b_cd <= 0.0 and ndist <= 110.0:
                    p_lat = abs(pvx * (-dy * inv_d) + pvy * (dx * inv_d))
                    hit_prob = clamp(0.82 - (ndist / 240.0) - (p_lat / 460.0) + (0.25 if pl_phase == 4 else 0.0), 0.15, 0.96)
                    dmg = (0.14 + (0.05 if bot_venom else 0.0)) * hit_prob
                    bot_hits += dmg
                    pv = clamp(pv - dmg, 0.0, 1.0)
                    b_cd = 0.54

                if post_los and (p_mode in (0, 5) or pl_phase in (2, 3)) and p_cd <= 0.0 and ndist <= 106.0:
                    b_lat = abs(bvx * perp_x + bvy * perp_y)
                    p_hit_prob = clamp(0.76 - (ndist / 240.0) - (b_lat / 400.0), 0.12, 0.92)
                    p_dmg = (0.13 + (0.05 if pl_venom else 0.0)) * p_hit_prob
                    pl_hits += p_dmg
                    bv = clamp(bv - p_dmg, 0.0, 1.0)
                    p_cd = 0.60

                p_wall = maze.obstacle_clearance(px, py)
                b_wall = maze.obstacle_clearance(bx, by)
                wall_acc += clamp(1.0 - p_wall / 54.0, 0.0, 1.0) - clamp(1.0 - b_wall / 46.0, 0.0, 1.0)
                sin_rel = -ndy / ndist if ndist > 1e-4 else 0.0
                flank_acc += max(0.0, sin_rel * flank_sign) * abs(pl_skew)
                ideal_d = 78.0 if bot_venom else 92.0
                sticky_pen = ((34.0 - ndist) / 34.0 * 0.45) if ndist < 34.0 else 0.0
                spacing_acc += clamp(1.0 - abs(ndist - ideal_d) / 110.0 - sticky_pen, -0.4, 1.0)
                if post_los and pl_phase == 4 and tactic in (0, 2):
                    rec_punish_acc += 1.0

                want_cover = b_cd > 0.15 or bv < 0.42 or bot_poison > 0.1 or (pl_venom and not bot_venom)
                if wall_count > 0:
                    if want_cover:
                        los_ctrl_acc += -0.45 if post_los else 0.75
                    elif post_los and ndist <= 135.0:
                        los_ctrl_acc += 0.55

                b_open = maze.sample_openness(bx, by)
                p_open = maze.sample_openness(px, py)
                escape_routes_acc += b_open - 0.52
                if wall_count > 0 and ndist < 195.0:
                    route_pressure_acc += (1.0 - p_open) * (1.0 - ndist / 210.0) - (1.0 - b_open) * 0.35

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

            los_control = los_ctrl_acc * inv_h
            escape_routes = escape_routes_acc * inv_h
            route_pressure = route_pressure_acc * inv_h
            end_path_steps = maze.sample_steps(bx, by, pl_field)
            corridor_intercept = clamp((start_path_steps - end_path_steps) / 8.0, -0.5, 1.0) if (wall_count > 0 and tactic in (0, 2, 5)) else 0.0

            u = (
                w[0] * strike_window
                + w[1] * hit_avoid
                + w[2] * flank_weak
                + w[3] * wall_trap
                + w[4] * venom_adv
                + w[5] * spacing_ctrl
                + w[6] * finish_kill
                + w[7] * rec_punish
                + w[8] * survival_margin
                + w[9] * cortex_prior * (1.0 + shift_signal)
                + w[10] * tempo_pressure
                - w[11] * repeat_penalty
                + w[12] * los_control
                + w[13] * escape_routes
                + w[14] * route_pressure
                + w[15] * corridor_intercept
            )
            total_u += u

        norm_score = sigmoid((total_u / rollouts) * 0.55)
        if norm_score > best_score:
            best_score = norm_score
            best_idx = tactic

    return best_idx


def evaluate_rollouts_v1_legacy(
    state: Sequence[float],
    priors: Sequence[float],
    weights: Sequence[float],
    rng: Xorshift32,
) -> int:
    """Historical ABI v1 open-field maze-blind rollout kernel (for honest tournament comparison)."""
    open_env = _OPEN_ENV
    w12 = [clamp(weights[i] if i < 12 else 0.0, 0.0, 4.0) for i in range(12)] + [0.0, 0.0, 0.0, 0.0]
    return evaluate_rollouts_v2(state, priors, w12, open_env, rng)


_OPEN_ENV = MazeEnv([])


def choose_archetype_mode(
    archetype: int,
    step: int,
    dist: float,
    los: bool,
    bot_venom: bool,
    pl_venom: bool,
    pl_phase: int,
    pl_openness: float,
    rng: Xorshift32,
) -> int:
    r = rng.next()
    if archetype == 0:
        # Corridor rusher
        if not los:
            return 0
        return 5 if (dist < 136.0 and r < 0.74) else 0
    if archetype == 1:
        # Maze kiter / sniper
        if pl_phase == 4 or (los and dist < 90.0):
            return 3
        if not los and dist > 180.0:
            return 0
        return 5 if (los and 112.0 <= dist <= 165.0 and r < 0.62) else (1 if r < 0.5 else 2)
    if archetype == 2:
        # Habit-switching flanker
        if not los and dist > 165.0:
            return 0
        if step < 58:
            return 1 if r < 0.78 else 5
        return 2 if r < 0.78 else 5
    if archetype == 3:
        # Feint / mix-up master
        if bot_venom and los and dist < 142.0:
            return 4
        if los and dist < 118.0 and r < 0.48:
            return 5
        return (step // 9) % 4 + 1
    if archetype == 4:
        # Venom cover opportunist
        if pl_venom:
            return 5 if (los and dist < 142.0) else 0
        return 3 if los else 4
    if archetype == 5:
        # Corner ambusher (holds cover, peeks to strike, ducks back)
        if pl_phase == 4:
            return 3
        if not los:
            return 0 if dist > 150.0 else 4
        return 5 if (dist < 148.0 and r < 0.72) else 3
    if archetype == 6:
        # Central island pressurer
        if pl_openness < 0.45:
            return 3
        if not los:
            return 0
        return 5 if (dist < 128.0 and r < 0.65) else (1 if (step // 12) % 2 == 0 else 2)
    if archetype == 7:
        # UNFAMILIAR: Deceptive rhythm-shifter (passive cover-bait then sudden hyper-aggression)
        cycle = (step // 24) % 2
        if cycle == 0:
            if los and dist < 115.0:
                return 3
            return 4 if r < 0.6 else (1 if r < 0.8 else 2)
        return 5 if (los and dist < 146.0 and r < 0.82) else 0
    if archetype == 8:
        # UNFAMILIAR: Maze marathon kiter (attrition loops + tendril punish)
        if pl_phase == 4 or (los and dist < 102.0):
            return 3
        if pl_venom and los and dist < 160.0:
            return 5
        if not los and dist > 220.0:
            return 0
        return 3 if (los and r < 0.55) else (1 if (step // 15) % 2 == 0 else 2)
    # archetype == 9: UNFAMILIAR: Counter-punching chokepoint guardian
    if pl_openness < 0.42:
        return 3
    if not los:
        return 0 if dist > 170.0 else 4
    if bot_venom and dist < 130.0:
        return 1 if r < 0.5 else 2
    return 5 if (dist < 136.0 and r < 0.70) else 4


def steer_for_tactic(
    tactic: int,
    bx: float,
    by: float,
    px: float,
    py: float,
    dist: float,
    dir_x: float,
    dir_y: float,
    perp_x: float,
    perp_y: float,
    los: bool,
    flank_sign: float,
    orbit_sign: float,
    maze: MazeEnv,
    pl_field: Optional[List[int]],
) -> Tuple[float, float, float]:
    cx, cy = ARENA_W * 0.5, ARENA_H * 0.5
    if tactic == 0:
        if not los and maze.wall_count > 0:
            nav = maze.field_direction(bx, by, pl_field, -1)
            if nav is not None:
                return nav[0], nav[1], 1.0
        return dir_x, dir_y, 0.96
    if tactic == 1:
        c1x, c1y = bx + perp_x * 80.0, by + perp_y * 80.0
        c2x, c2y = bx - perp_x * 80.0, by - perp_y * 80.0
        w1 = maze.obstacle_clearance(c1x, c1y) + maze.sample_openness(c1x, c1y) * 32.0 + (16.0 if not maze.has_los(c1x, c1y, px, py, 2.0) else 0.0)
        w2 = maze.obstacle_clearance(c2x, c2y) + maze.sample_openness(c2x, c2y) * 32.0 + (16.0 if not maze.has_los(c2x, c2y, px, py, 2.0) else 0.0)
        s = 1.0 if w1 >= w2 else -1.0
        vx, vy = perp_x * s + dir_x * 0.16, perp_y * s + dir_y * 0.16
        vl = math.hypot(vx, vy)
        return vx / vl, vy / vl, 0.96
    if tactic == 2:
        if not los and maze.wall_count > 0:
            nav = maze.field_direction(bx, by, pl_field, -1)
            if nav is not None:
                return nav[0], nav[1], 1.0
        ang = math.atan2(-dir_y, -dir_x) + flank_sign * 0.4
        tx, ty = px + math.cos(ang) * 72.0 - bx, py + math.sin(ang) * 72.0 - by
        tl = math.hypot(tx, ty)
        return (tx / tl, ty / tl, 1.0) if tl > 1e-4 else (dir_x, dir_y, 0.85)
    if tactic == 3:
        nav = maze.field_direction(bx, by, pl_field, 1) if maze.wall_count > 0 else None
        if nav is not None:
            return nav[0], nav[1], 0.94
        vx, vy = -dir_x + (cx - bx) * 0.005, -dir_y + (cy - by) * 0.005
        vl = math.hypot(vx, vy)
        return (vx / vl, vy / vl, 0.92) if vl > 1e-4 else (-dir_x, -dir_y, 0.9)
    if tactic == 4:
        r_err = clamp((dist - 114.0) / 60.0, -0.7, 0.7)
        vx, vy = perp_x * orbit_sign + dir_x * r_err, perp_y * orbit_sign + dir_y * r_err
        vl = math.hypot(vx, vy)
        return vx / vl, vy / vl, 0.86
    if tactic == 5:
        vx, vy = perp_x * orbit_sign + dir_x * 0.14, perp_y * orbit_sign + dir_y * 0.14
        vl = math.hypot(vx, vy)
        return vx / vl, vy / vl, 0.94
    if tactic == 6:
        r_err = clamp((dist - 146.0) / 55.0, -0.75, 0.75)
        vx, vy = dir_x * r_err + perp_x * 0.36, dir_y * r_err + perp_y * 0.36
        vl = math.hypot(vx, vy)
        return vx / vl, vy / vl, 0.78
    if tactic == 7:
        nav = maze.field_direction(bx, by, pl_field, 0) if maze.wall_count > 0 else None
        if nav is not None:
            return nav[0], nav[1], 0.94
        vx, vy = cx - bx, cy - by
        vl = math.hypot(vx, vy)
        return (vx / vl, vy / vl, 0.92) if vl > 1e-4 else (perp_x, perp_y, 0.5)
    return 0.0, 0.0, 0.0


def simulate_bout(
    weights: Sequence[float],
    archetype: int,
    seed: int,
    maze: MazeEnv,
    planner_kind: str = "v2",
    rollouts_per_decision: int = 3,
    horizon_steps: int = 7,
) -> Tuple[float, int]:
    """Simulate a White Labyrinth duel bout. Returns (fitness_score, outcome: +1 win / 0 draw / -1 loss)."""
    rng = Xorshift32(seed)
    spawn_idx = (seed // 7 + archetype) % len(SPAWN_PAIRS)
    (bx, by), (px, py) = SPAWN_PAIRS[spawn_idx]
    bvx, bvy, bv = 0.0, 0.0, 1.0
    pvx, pvy, pv = 0.0, 0.0, 1.0
    b_limb, p_limb = 1.0, 1.0
    b_venom_cd, p_venom_cd = 0.0, 0.0
    b_poison, p_poison = 0.0, 0.0
    b_phase, p_phase = 0, 0
    b_phase_t, p_phase_t = 0.0, 0.0
    b_skew, p_skew = 0.0, (0.35 if archetype == 2 else -0.25)

    obs = [1.0 / 6.0] * 6
    prior_tactics = [0.5] * 9
    dt = 0.08
    drag = 2.35
    tactic = 2
    orbit_sign = 1.0
    bout_steps = 115

    for step in range(bout_steps):
        dx = px - bx
        dy = py - by
        dist = math.hypot(dx, dy)
        inv_d = 1.0 / dist if dist > 1e-4 else 0.0
        dir_x = dx * inv_d if dist > 1e-4 else 0.0
        dir_y = dy * inv_d if dist > 1e-4 else 1.0
        perp_x, perp_y = -dir_y, dir_x
        los = maze.has_los(bx, by, px, py, 2.0)

        if step % 5 == 0:
            s_vec = [
                bx, by, bvx, bvy, math.atan2(dy, dx), bv, 1.0 if b_venom_cd <= 0.0 else 0.0, b_poison,
                b_limb, b_skew, float(b_phase), b_phase_t,
                px, py, pvx, pvy, math.atan2(-dy, -dx), pv, 1.0 if p_venom_cd <= 0.0 else 0.0, p_poison,
                p_limb, p_skew, float(p_phase), p_phase_t,
                ARENA_W, ARENA_H, WALL_MARGIN, 0.85,
                float((seed + step * 97) & 0x7FFFFFFF),
                float(rollouts_per_decision),
                float(horizon_steps),
                orbit_sign,
            ]
            obs_sum = sum(obs)
            priors = [v / obs_sum for v in obs] + prior_tactics + [0.25]
            if planner_kind == "v1_legacy":
                tactic = evaluate_rollouts_v1_legacy(s_vec, priors, weights, rng)
            else:
                tactic = evaluate_rollouts_v2(s_vec, priors, weights, maze, rng)
            if tactic == 5:
                orbit_sign = -orbit_sign

        p_open = maze.sample_openness(px, py)
        p_mode = choose_archetype_mode(
            archetype, step, dist, los, b_venom_cd <= 0.0, p_venom_cd <= 0.0, p_phase, p_open, rng
        )
        for i in range(6):
            obs[i] *= 0.90
        obs[p_mode] += 1.0

        b_cap = 420.0 * (0.22 + 0.78 * b_limb) * (1.0 - 0.38 * b_poison)
        p_cap = 420.0 * (0.22 + 0.78 * p_limb) * (1.0 - 0.38 * p_poison)
        b_acc = 430.0 * (0.35 + 0.65 * b_limb) * (1.0 - 0.35 * b_poison)
        p_acc = 430.0 * (0.35 + 0.65 * p_limb) * (1.0 - 0.35 * p_poison)
        cx, cy = ARENA_W * 0.5, ARENA_H * 0.5
        flank_sign = -1.0 if p_skew >= 0.0 else 1.0

        pl_field = maze.field_for(px, py)
        bot_field = maze.field_for(bx, by)

        b_dx, b_dy, b_dr = steer_for_tactic(
            tactic, bx, by, px, py, dist, dir_x, dir_y, perp_x, perp_y, los, flank_sign, orbit_sign, maze, pl_field
        )

        if p_mode in (0, 5):
            nav_p = maze.field_direction(px, py, bot_field, -1) if (not los and maze.wall_count > 0) else None
            if nav_p is not None:
                p_dx, p_dy, p_dr = nav_p[0], nav_p[1], 0.96
            else:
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
            nav_p = maze.field_direction(px, py, bot_field, 1) if maze.wall_count > 0 else None
            if nav_p is not None:
                p_dx, p_dy, p_dr = nav_p[0], nav_p[1], 0.92
            else:
                vx, vy = dir_x + (cx - px) * 0.005, dir_y + (cy - py) * 0.005
                vl = math.hypot(vx, vy)
                p_dx, p_dy, p_dr = vx / vl, vy / vl, 0.88
        else:
            r_err = clamp((dist - 146.0) / 55.0, -0.6, 0.6)
            vx, vy = -dir_x * r_err + perp_x * 0.28, -dir_y * r_err + perp_y * 0.28
            vl = math.hypot(vx, vy)
            p_dx, p_dy, p_dr = vx / vl, vy / vl, 0.76

        bvx += (b_dx * b_acc * b_dr - bvx * drag) * dt
        bvy += (b_dy * b_acc * b_dr - bvy * drag) * dt
        bspd = math.hypot(bvx, bvy)
        if bspd > b_cap and bspd > 1e-4:
            bvx *= b_cap / bspd
            bvy *= b_cap / bspd
        bx, by, bvx, bvy = maze.resolve_move(bx + bvx * dt, by + bvy * dt, bvx, bvy)

        pvx += (p_dx * p_acc * p_dr - pvx * drag) * dt
        pvy += (p_dy * p_acc * p_dr - pvy * drag) * dt
        pspd = math.hypot(pvx, pvy)
        if pspd > p_cap and pspd > 1e-4:
            pvx *= p_cap / pspd
            pvy *= p_cap / pspd
        px, py, pvx, pvy = maze.resolve_move(px + pvx * dt, py + pvy * dt, pvx, pvy)

        # Anti-sticking elastic body separation
        sdx = px - bx
        sdy = py - by
        sdist = math.hypot(sdx, sdy)
        if sdist < 27.5 and sdist > 1e-4:
            snx, sny = sdx / sdist, sdy / sdist
            push = (27.5 - sdist) * 0.54
            bx -= snx * push
            by -= sny * push
            px += snx * push
            py += sny * push
            closing = (pvx - bvx) * snx + (pvy - bvy) * sny
            if closing < 0.0:
                imp = -closing * 1.1 + 26.0
                bvx -= snx * imp
                bvy -= sny * imp
                pvx += snx * imp
                pvy += sny * imp
            bx, by, bvx, bvy = maze.resolve_move(bx, by, bvx, bvy)
            px, py, pvx, pvy = maze.resolve_move(px, py, pvx, pvy)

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

        ndx = px - bx
        ndy = py - by
        ndist = math.hypot(ndx, ndy)
        post_los = maze.has_los(bx, by, px, py, 2.0)

        if post_los and tactic in (0, 2) and b_phase == 0 and ndist <= 140.0:
            p_lat = abs(pvx * perp_x + pvy * perp_y)
            hit_p = clamp(0.84 - (ndist / 270.0) - (p_lat / 450.0) + (0.24 if p_phase == 4 else 0.0), 0.14, 0.96)
            if rng.next() < hit_p:
                dmg = 0.14 + (0.04 if b_venom_cd <= 0.0 else 0.0)
                pv = max(0.0, pv - dmg)
                p_limb = max(0.2, p_limb - 0.07)
                # Post-hit spacing recoil + knockback
                ux, uy = ndx / max(1e-4, ndist), ndy / max(1e-4, ndist)
                pvx += ux * 135.0
                pvy += uy * 135.0
                bvx -= ux * 55.0
                bvy -= uy * 55.0
                if b_venom_cd <= 0.0:
                    b_venom_cd = 6.8
                    p_poison = 0.85
                prior_tactics[tactic] = clamp(prior_tactics[tactic] * 0.92 + 0.08, 0.05, 0.95)
            else:
                prior_tactics[tactic] = clamp(prior_tactics[tactic] * 0.92, 0.05, 0.95)
            b_phase = 4
            b_phase_t = 0.39

        if post_los and p_mode in (0, 5) and p_phase == 0 and ndist <= 138.0:
            b_lat = abs(bvx * perp_x + bvy * perp_y)
            hit_p = clamp(0.80 - (ndist / 270.0) - (b_lat / 400.0) + (0.20 if b_phase == 4 else 0.0), 0.12, 0.94)
            if rng.next() < hit_p:
                dmg = 0.14 + (0.04 if p_venom_cd <= 0.0 else 0.0)
                bv = max(0.0, bv - dmg)
                b_limb = max(0.2, b_limb - 0.07)
                ux, uy = -ndx / max(1e-4, ndist), -ndy / max(1e-4, ndist)
                bvx += ux * 135.0
                bvy += uy * 135.0
                pvx -= ux * 55.0
                pvy -= uy * 55.0
                if p_venom_cd <= 0.0:
                    p_venom_cd = 6.8
                    b_poison = 0.85
            p_phase = 4
            p_phase_t = 0.41

        if bv <= 0.0 or pv <= 0.0:
            break

    outcome = 1 if (pv <= 0.0 and bv > 0.0) else (-1 if bv <= 0.0 else (1 if bv > pv + 0.05 else (-1 if pv > bv + 0.05 else 0)))
    win_bonus = 1.0 if (pv <= 0.0 and bv > 0.0) else (-1.0 if bv <= 0.0 else 0.0)
    fitness = win_bonus + (bv - pv) * 1.8 + (b_limb - p_limb) * 0.4
    return fitness, outcome


def simulate_head_to_head(
    weights_a: Sequence[float],
    kind_a: str,
    weights_b: Sequence[float],
    kind_b: str,
    seed: int,
    maze: MazeEnv,
    swap_sides: bool = False,
    rollouts: int = 4,
    horizon: int = 8,
) -> Tuple[float, int]:
    """Direct CORTEX vs CORTEX duel inside the White Labyrinth. Returns (score_for_A, outcome_for_A)."""
    rng = Xorshift32(seed)
    spawn_idx = (seed // 5) % len(SPAWN_PAIRS)
    s0, s1 = SPAWN_PAIRS[spawn_idx]
    (ax, ay), (bx, by) = (s1, s0) if swap_sides else (s0, s1)
    avx, avy, av = 0.0, 0.0, 1.0
    bvx, bvy, bv = 0.0, 0.0, 1.0
    a_limb, b_limb = 1.0, 1.0
    a_vcd, b_vcd = 0.0, 0.0
    a_pois, b_pois = 0.0, 0.0
    a_ph, b_ph = 0, 0
    a_pt, b_pt = 0.0, 0.0
    a_obs, b_obs = [1.0 / 6.0] * 6, [1.0 / 6.0] * 6
    a_pri, b_pri = [0.5] * 9, [0.5] * 9
    a_tac, b_tac = 2, 2
    a_orb, b_orb = 1.0, -1.0
    dt = 0.08
    drag = 2.35

    def tactic_to_obs_mode(t: int) -> int:
        if t == 0:
            return 5
        if t == 2:
            return 0
        if t == 3:
            return 3
        if t in (1, 5):
            return 1
        if t == 4:
            return 2
        return 4

    for step in range(135):
        dx = bx - ax
        dy = by - ay
        dist = math.hypot(dx, dy)
        inv_d = 1.0 / dist if dist > 1e-4 else 0.0
        dir_x = dx * inv_d if dist > 1e-4 else 0.0
        dir_y = dy * inv_d if dist > 1e-4 else 1.0
        perp_x, perp_y = -dir_y, dir_x
        los = maze.has_los(ax, ay, bx, by, 2.0)

        if step % 5 == 0:
            s_a = [
                ax, ay, avx, avy, math.atan2(dy, dx), av, 1.0 if a_vcd <= 0.0 else 0.0, a_pois, a_limb, 0.0, float(a_ph), a_pt,
                bx, by, bvx, bvy, math.atan2(-dy, -dx), bv, 1.0 if b_vcd <= 0.0 else 0.0, b_pois, b_limb, 0.0, float(b_ph), b_pt,
                ARENA_W, ARENA_H, WALL_MARGIN, 0.9, float((seed + step * 73) & 0x7FFFFFFF), float(rollouts), float(horizon), a_orb,
            ]
            sa_sum = sum(a_obs)
            pa = [v / sa_sum for v in a_obs] + a_pri + [0.2]
            a_tac = evaluate_rollouts_v1_legacy(s_a, pa, weights_a, rng) if kind_a == "v1_legacy" else evaluate_rollouts_v2(s_a, pa, weights_a, maze, rng)
            if a_tac == 5:
                a_orb = -a_orb

            s_b = [
                bx, by, bvx, bvy, math.atan2(-dy, -dx), bv, 1.0 if b_vcd <= 0.0 else 0.0, b_pois, b_limb, 0.0, float(b_ph), b_pt,
                ax, ay, avx, avy, math.atan2(dy, dx), av, 1.0 if a_vcd <= 0.0 else 0.0, a_pois, a_limb, 0.0, float(a_ph), a_pt,
                ARENA_W, ARENA_H, WALL_MARGIN, 0.9, float((seed + step * 101 + 19) & 0x7FFFFFFF), float(rollouts), float(horizon), b_orb,
            ]
            sb_sum = sum(b_obs)
            pb = [v / sb_sum for v in b_obs] + b_pri + [0.2]
            b_tac = evaluate_rollouts_v1_legacy(s_b, pb, weights_b, rng) if kind_b == "v1_legacy" else evaluate_rollouts_v2(s_b, pb, weights_b, maze, rng)
            if b_tac == 5:
                b_orb = -b_orb

        for i in range(6):
            a_obs[i] *= 0.90
            b_obs[i] *= 0.90
        a_obs[tactic_to_obs_mode(b_tac)] += 1.0
        b_obs[tactic_to_obs_mode(a_tac)] += 1.0

        a_cap = 420.0 * (0.22 + 0.78 * a_limb) * (1.0 - 0.38 * a_pois)
        b_cap = 420.0 * (0.22 + 0.78 * b_limb) * (1.0 - 0.38 * b_pois)
        a_acc = 430.0 * (0.35 + 0.65 * a_limb) * (1.0 - 0.35 * a_pois)
        b_acc = 430.0 * (0.35 + 0.65 * b_limb) * (1.0 - 0.35 * b_pois)

        f_b = maze.field_for(bx, by)
        f_a = maze.field_for(ax, ay)
        a_dx, a_dy, a_dr = steer_for_tactic(a_tac, ax, ay, bx, by, dist, dir_x, dir_y, perp_x, perp_y, los, 1.0, a_orb, maze, f_b)
        b_dx, b_dy, b_dr = steer_for_tactic(b_tac, bx, by, ax, ay, dist, -dir_x, -dir_y, -perp_x, -perp_y, los, -1.0, b_orb, maze, f_a)

        avx += (a_dx * a_acc * a_dr - avx * drag) * dt
        avy += (a_dy * a_acc * a_dr - avy * drag) * dt
        aspd = math.hypot(avx, avy)
        if aspd > a_cap and aspd > 1e-4:
            avx *= a_cap / aspd
            avy *= a_cap / aspd
        ax, ay, avx, avy = maze.resolve_move(ax + avx * dt, ay + avy * dt, avx, avy)

        bvx += (b_dx * b_acc * b_dr - bvx * drag) * dt
        bvy += (b_dy * b_acc * b_dr - bvy * drag) * dt
        bspd = math.hypot(bvx, bvy)
        if bspd > b_cap and bspd > 1e-4:
            bvx *= b_cap / bspd
            bvy *= b_cap / bspd
        bx, by, bvx, bvy = maze.resolve_move(bx + bvx * dt, by + bvy * dt, bvx, bvy)

        sdx, sdy = bx - ax, by - ay
        sdist = math.hypot(sdx, sdy)
        if sdist < 27.5 and sdist > 1e-4:
            snx, sny = sdx / sdist, sdy / sdist
            push = (27.5 - sdist) * 0.54
            ax -= snx * push
            ay -= sny * push
            bx += snx * push
            by += sny * push
            closing = (bvx - avx) * snx + (bvy - avy) * sny
            if closing < 0.0:
                imp = -closing * 1.1 + 26.0
                avx -= snx * imp
                avy -= sny * imp
                bvx += snx * imp
                bvy += sny * imp
            ax, ay, avx, avy = maze.resolve_move(ax, ay, avx, avy)
            bx, by, bvx, bvy = maze.resolve_move(bx, by, bvx, bvy)

        a_vcd = max(0.0, a_vcd - dt)
        b_vcd = max(0.0, b_vcd - dt)
        a_pois = max(0.0, a_pois - dt * 0.18)
        b_pois = max(0.0, b_pois - dt * 0.18)
        av = max(0.0, av - a_pois * 0.018 * dt)
        bv = max(0.0, bv - b_pois * 0.018 * dt)

        if a_ph == 4:
            a_pt -= dt
            if a_pt <= 0.0:
                a_ph = 0
        if b_ph == 4:
            b_pt -= dt
            if b_pt <= 0.0:
                b_ph = 0

        ndx, ndy = bx - ax, by - ay
        ndist = math.hypot(ndx, ndy)
        post_los = maze.has_los(ax, ay, bx, by, 2.0)

        # Snapshot pre-exchange state so simultaneous strikes are 100% symmetric
        a_ph_pre, b_ph_pre = a_ph, b_ph
        avx_pre, avy_pre = avx, avy
        bvx_pre, bvy_pre = bvx, bvy
        a_hit = False
        b_hit = False
        a_v_used = False
        b_v_used = False

        if post_los and a_tac in (0, 2) and a_ph_pre == 0 and ndist <= 140.0:
            b_lat = abs(bvx_pre * perp_x + bvy_pre * perp_y)
            hp = clamp(0.84 - (ndist / 270.0) - (b_lat / 450.0) + (0.24 if b_ph_pre == 4 else 0.0), 0.14, 0.96)
            if rng.next() < hp:
                a_hit = True
                a_v_used = a_vcd <= 0.0
                a_pri[a_tac] = clamp(a_pri[a_tac] * 0.92 + 0.08, 0.05, 0.95)
            else:
                a_pri[a_tac] = clamp(a_pri[a_tac] * 0.92, 0.05, 0.95)
            a_ph = 4
            a_pt = 0.39

        if post_los and b_tac in (0, 2) and b_ph_pre == 0 and ndist <= 140.0:
            a_lat = abs(avx_pre * perp_x + avy_pre * perp_y)
            hp = clamp(0.84 - (ndist / 270.0) - (a_lat / 450.0) + (0.24 if a_ph_pre == 4 else 0.0), 0.14, 0.96)
            if rng.next() < hp:
                b_hit = True
                b_v_used = b_vcd <= 0.0
                b_pri[b_tac] = clamp(b_pri[b_tac] * 0.92 + 0.08, 0.05, 0.95)
            else:
                b_pri[b_tac] = clamp(b_pri[b_tac] * 0.92, 0.05, 0.95)
            b_ph = 4
            b_pt = 0.39

        if a_hit:
            dmg = 0.14 + (0.04 if a_v_used else 0.0)
            bv = max(0.0, bv - dmg)
            b_limb = max(0.2, b_limb - 0.07)
            ux, uy = ndx / max(1e-4, ndist), ndy / max(1e-4, ndist)
            bvx += ux * 135.0
            bvy += uy * 135.0
            avx -= ux * 55.0
            avy -= uy * 55.0
            if a_v_used:
                a_vcd = 6.8
                b_pois = 0.85

        if b_hit:
            dmg = 0.14 + (0.04 if b_v_used else 0.0)
            av = max(0.0, av - dmg)
            a_limb = max(0.2, a_limb - 0.07)
            ux, uy = -ndx / max(1e-4, ndist), -ndy / max(1e-4, ndist)
            avx += ux * 135.0
            avy += uy * 135.0
            bvx -= ux * 55.0
            bvy -= uy * 55.0
            if b_v_used:
                b_vcd = 6.8
                a_pois = 0.85

        if av <= 0.0 or bv <= 0.0:
            break

    outcome = 1 if (bv <= 0.0 and av > 0.0) else (-1 if av <= 0.0 else (1 if av > bv + 0.05 else (-1 if bv > av + 0.05 else 0)))
    win_bonus = 1.0 if (bv <= 0.0 and av > 0.0) else (-1.0 if av <= 0.0 else 0.0)
    return win_bonus + (av - bv) * 1.8 + (a_limb - b_limb) * 0.4, outcome


# Worker global cache for multiprocessing
_WORKER_MAZE: Optional[MazeEnv] = None


def _init_worker(layout_path_str: str) -> None:
    global _WORKER_MAZE
    _WORKER_MAZE = load_labyrinth_env(Path(layout_path_str))


def _eval_candidate_worker(
    args: Tuple[List[float], int, List[int], int, int, int, List[List[float]]]
) -> Tuple[float, int]:
    weights, seed, archetypes, reps, rollouts, horizon, spar_pool = args
    assert _WORKER_MAZE is not None
    arch_total = 0.0
    arch_bouts = 0
    for arch in archetypes:
        for rep in range(reps):
            fit, _ = simulate_bout(
                weights,
                arch,
                seed + arch * 131 + rep * 37,
                _WORKER_MAZE,
                "v2",
                rollouts,
                horizon,
            )
            arch_total += fit
            arch_bouts += 1
    arch_mean = arch_total / max(1, arch_bouts)

    h2h_total = 0.0
    h2h_bouts = 0
    for opp_idx, opp_w in enumerate(spar_pool):
        s = seed + 4099 + opp_idx * 257
        for swap in (False, True):
            sc, _ = simulate_head_to_head(
                weights, "v2", opp_w, "v2", s, _WORKER_MAZE, swap_sides=swap, rollouts=rollouts, horizon=horizon
            )
            h2h_total += sc
            h2h_bouts += 1

    if h2h_bouts > 0:
        composite = arch_mean * 0.60 + (h2h_total / h2h_bouts) * 0.40
    else:
        composite = arch_mean
    return composite, arch_bouts + h2h_bouts


def evaluate_suite(
    weights: Sequence[float],
    maze: MazeEnv,
    seeds: Sequence[int],
    archetypes: Sequence[int],
    planner_kind: str = "v2",
    rollouts: int = 3,
    horizon: int = 8,
) -> Dict[str, object]:
    per_arch: Dict[str, Dict[str, float]] = {}
    all_fit = 0.0
    all_wins = 0
    all_losses = 0
    all_bouts = 0

    for arch in archetypes:
        arch_fit = 0.0
        wins = 0
        losses = 0
        for s in seeds:
            fit, outcome = simulate_bout(
                weights, arch, s + arch * 193, maze, planner_kind, rollouts, horizon
            )
            arch_fit += fit
            if outcome > 0:
                wins += 1
            elif outcome < 0:
                losses += 1
        n = len(seeds)
        per_arch[ARCHETYPE_NAMES[arch]] = {
            "fitness": round(arch_fit / n, 4),
            "winRate": round(wins / n, 4),
            "lossRate": round(losses / n, 4),
        }
        all_fit += arch_fit
        all_wins += wins
        all_losses += losses
        all_bouts += n

    return {
        "meanFitness": round(all_fit / max(1, all_bouts), 6),
        "winRate": round(all_wins / max(1, all_bouts), 4),
        "lossRate": round(all_losses / max(1, all_bouts), 4),
        "bouts": all_bouts,
        "perArchetype": per_arch,
    }


def evaluate_hybrid_val(
    weights: Sequence[float],
    maze: MazeEnv,
    val_seeds: Sequence[int],
    spar_opp: Sequence[float],
    rollouts: int = 3,
    horizon: int = 7,
) -> Tuple[float, float, float, int]:
    arch_res = evaluate_suite(weights, maze, val_seeds, TRAINING_ARCHETYPES, "v2", rollouts, horizon)
    arch_fit = float(arch_res["meanFitness"])
    bouts = int(arch_res["bouts"])
    h2h_sum = 0.0
    h2h_cnt = 0
    for idx, s in enumerate(val_seeds[:3]):
        for swap in (False, True):
            sc, _ = simulate_head_to_head(
                weights, "v2", spar_opp, "v2", s + 8111 + idx * 43, maze, swap_sides=swap, rollouts=rollouts, horizon=horizon
            )
            h2h_sum += sc
            h2h_cnt += 1
    h2h_mean = h2h_sum / max(1, h2h_cnt)
    return arch_fit * 0.60 + h2h_mean * 0.40, arch_fit, h2h_mean, bouts + h2h_cnt


def train(
    generations: int,
    pop_size: int,
    seed: int,
    out_path: Path,
    layout_path: Path,
    warm_start_path: Optional[Path] = None,
    champion_path: Optional[Path] = None,
) -> None:
    t0 = time.monotonic()
    maze = load_labyrinth_env(layout_path)
    rng = Xorshift32(seed)

    champ_padded = list(BASELINE_WEIGHTS_V2)
    if champion_path is not None and champion_path.exists():
        raw_c = json.loads(champion_path.read_text(encoding="utf-8"))
        cw = raw_c.get("weights", [])
        champ_padded = [float(cw[i]) if i < len(cw) else 0.0 for i in range(WEIGHT_COUNT)]

    init_weights = list(champ_padded)
    if warm_start_path is not None and warm_start_path.exists():
        raw = json.loads(warm_start_path.read_text(encoding="utf-8"))
        w_in = raw.get("weights", [])
        init_weights = [float(w_in[i]) if i < len(w_in) else 0.0 for i in range(WEIGHT_COUNT)]

    # Seed with champion + modest maze priors so evolution explores active maze weights right away
    champ_maze_seed = list(champ_padded)
    champ_maze_seed[12] = max(champ_maze_seed[12], 0.35)
    champ_maze_seed[13] = max(champ_maze_seed[13], 0.30)
    champ_maze_seed[14] = max(champ_maze_seed[14], 0.45)
    champ_maze_seed[15] = max(champ_maze_seed[15], 0.45)

    # Fixed validation seeds (disjoint from held-out tournament seeds 9001..9043)
    val_seeds = [(seed ^ 0x5A179B31) + k * 7919 for k in range(4)]
    base_comp, base_arch, base_h2h, b0 = evaluate_hybrid_val(BASELINE_WEIGHTS_V2, maze, val_seeds, champ_padded, 3, 7)
    best_weights = list(init_weights)
    best_fit, best_arch, best_h2h, b1 = evaluate_hybrid_val(best_weights, maze, val_seeds, champ_padded, 3, 7)
    maze_fit, maze_arch, maze_h2h, b2 = evaluate_hybrid_val(champ_maze_seed, maze, val_seeds, champ_padded, 3, 7)
    total_bouts = b0 + b1 + b2
    if maze_fit > best_fit:
        best_fit, best_arch, best_h2h = maze_fit, maze_arch, maze_h2h
        best_weights = list(champ_maze_seed)

    print(
        f"  [init] baseline(comp={base_comp:.4f}, arch={base_arch:.4f}, h2h={base_h2h:+.4f}) "
        f"| best(comp={best_fit:.4f}, arch={best_arch:.4f}, h2h={best_h2h:+.4f})",
        flush=True,
    )

    population: List[List[float]] = [list(best_weights), list(champ_padded), list(champ_maze_seed), list(BASELINE_WEIGHTS_V2)]
    while len(population) < pop_size:
        r_pick = rng.next()
        parent = champ_maze_seed if r_pick < 0.50 else (champ_padded if r_pick < 0.80 else BASELINE_WEIGHTS_V2)
        cand = [clamp(w + (rng.next() - 0.5) * 0.55, 0.02, 2.8) for w in parent]
        population.append(cand)

    workers = max(1, min(os.cpu_count() or 1, 4))
    with concurrent.futures.ProcessPoolExecutor(
        max_workers=workers, initializer=_init_worker, initargs=(str(layout_path),)
    ) as pool:
        for gen in range(generations):
            scale = max(0.08, 0.40 * (1.0 - gen / max(1, generations)))
            gen_seed = seed + gen * 1009
            spar_pool = [champ_padded, list(best_weights)]
            # Common random numbers across all candidates in a generation dramatically reduces variance
            tasks = [(cand, gen_seed, TRAINING_ARCHETYPES, 2, 2, 6, spar_pool) for cand in population]
            results = list(pool.map(_eval_candidate_worker, tasks))

            scored: List[Tuple[float, List[float]]] = []
            for (fit, b), cand in zip(results, population):
                total_bouts += b
                scored.append((fit, cand))
            scored.sort(key=lambda item: item[0], reverse=True)

            # Re-verify generation champion on wider multi-seed hybrid check
            cand_top = scored[0][1]
            c_comp, c_arch, c_h2h, cb = evaluate_hybrid_val(cand_top, maze, val_seeds, champ_padded, 3, 7)
            total_bouts += cb
            if c_comp > best_fit:
                best_fit, best_arch, best_h2h = c_comp, c_arch, c_h2h
                best_weights = list(cand_top)

            elites = [best_weights, scored[0][1], scored[1][1], scored[2][1]]
            next_pop: List[List[float]] = [list(best_weights), list(scored[0][1])]
            while len(next_pop) < pop_size:
                if rng.next() < 0.35:
                    p1 = elites[int(rng.next() * len(elites)) % len(elites)]
                    p2 = elites[int(rng.next() * len(elites)) % len(elites)]
                    child = [
                        clamp((p1[i] if rng.next() < 0.5 else p2[i]) + (rng.next() - 0.5) * 1.6 * scale, 0.02, 3.0)
                        for i in range(WEIGHT_COUNT)
                    ]
                else:
                    parent = elites[int(rng.next() * len(elites)) % len(elites)]
                    child = [clamp(w + (rng.next() - 0.5) * 1.8 * scale, 0.02, 3.0) for w in parent]
                next_pop.append(child)
            population = next_pop

            if (gen + 1) % 4 == 0 or gen == generations - 1:
                elapsed = time.monotonic() - t0
                print(
                    f"  [gen {gen + 1:2d}/{generations}] genTop={scored[0][0]:.4f} "
                    f"bestVal={best_fit:.4f} (arch={best_arch:.4f}, h2h={best_h2h:+.4f}) "
                    f"bouts={total_bouts} ({elapsed:.1f}s)",
                    flush=True,
                )

    final_seeds = [9101 + k * 997 for k in range(6)]
    final_best = evaluate_suite(best_weights, maze, final_seeds, TRAINING_ARCHETYPES, "v2", 3, 8)
    final_base = evaluate_suite(BASELINE_WEIGHTS_V2, maze, final_seeds, TRAINING_ARCHETYPES, "v2", 3, 8)
    total_bouts += int(final_best["bouts"]) + int(final_base["bouts"])

    payload = {
        "version": 2,
        "abiVersion": 2,
        "arenaLayout": "white-labyrinth-v1",
        "seed": seed,
        "generations": generations,
        "boutsEvaluated": total_bouts,
        "baselineFitness": final_base["meanFitness"],
        "trainedFitness": final_best["meanFitness"],
        "weights": [round(w, 6) for w in best_weights],
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(
        f"[train_weights] Candidate saved: baseline={payload['baselineFitness']} "
        f"trained={payload['trainedFitness']} bouts={total_bouts} -> {out_path}"
    )


def run_tournament(
    candidate_path: Path,
    champion_path: Path,
    layout_path: Path,
    report_out: Optional[Path] = None,
) -> None:
    maze = load_labyrinth_env(layout_path)
    cand_raw = json.loads(candidate_path.read_text(encoding="utf-8"))
    champ_raw = json.loads(champion_path.read_text(encoding="utf-8"))

    cand_w = [float(x) for x in cand_raw["weights"]]
    champ_w12 = [float(x) for x in champ_raw["weights"][:12]]
    champ_padded = champ_w12 + [0.0, 0.0, 0.0, 0.0]

    # Completely held-out evaluation seeds (disjoint from training seeds)
    heldout_seeds = [9001, 9002, 9003, 9007, 9011, 9013, 9017, 9029, 9041, 9043]

    models = [
        ("candidate_v2", cand_w, "v2"),
        ("champion_v1_padded", champ_padded, "v2"),
        ("champion_v1_legacy", champ_w12, "v1_legacy"),
        ("baseline_v2", BASELINE_WEIGHTS_V2, "v2"),
    ]

    report: Dict[str, object] = {
        "arenaLayout": "white-labyrinth-v1",
        "heldoutSeeds": heldout_seeds,
        "candidatePath": str(candidate_path),
        "championPath": str(champion_path),
        "suites": {},
        "headToHead": {},
    }

    print("\n=== WHITE LABYRINTH HELD-OUT TOURNAMENT (10 unseen seeds) ===")
    suites_out: Dict[str, object] = {}
    for name, w, kind in models:
        known = evaluate_suite(w, maze, heldout_seeds, TRAINING_ARCHETYPES, kind, rollouts=4, horizon=9)
        unfam = evaluate_suite(w, maze, heldout_seeds, UNFAMILIAR_ARCHETYPES, kind, rollouts=4, horizon=9)
        all_arch = evaluate_suite(w, maze, heldout_seeds, TRAINING_ARCHETYPES + UNFAMILIAR_ARCHETYPES, kind, rollouts=4, horizon=9)
        suites_out[name] = {
            "knownArchetypes": known,
            "unfamiliarArchetypes": unfam,
            "combined": all_arch,
        }
        print(
            f"  {name:20s} | known: fit={known['meanFitness']:+.4f} win={known['winRate']*100:5.1f}% "
            f"| unfamiliar: fit={unfam['meanFitness']:+.4f} win={unfam['winRate']*100:5.1f}% "
            f"| combined: fit={all_arch['meanFitness']:+.4f} win={all_arch['winRate']*100:5.1f}%"
        )
    report["suites"] = suites_out

    print("\n=== DIRECT HEAD-TO-HEAD DUELS (candidate_v2 vs opponents, 20 matches w/ side swaps) ===")
    h2h_out: Dict[str, object] = {}
    h2h_seeds = [9501 + k * 31 for k in range(10)]
    for opp_name, opp_w, opp_kind in models[1:]:
        wins = 0
        draws = 0
        losses = 0
        score_sum = 0.0
        for s in h2h_seeds:
            for swap in (False, True):
                sc, out = simulate_head_to_head(cand_w, "v2", opp_w, opp_kind, s, maze, swap_sides=swap)
                score_sum += sc
                if out > 0:
                    wins += 1
                elif out < 0:
                    losses += 1
                else:
                    draws += 1
        n = len(h2h_seeds) * 2
        h2h_out[opp_name] = {
            "wins": wins,
            "draws": draws,
            "losses": losses,
            "winRate": round(wins / n, 4),
            "meanScore": round(score_sum / n, 4),
        }
        print(
            f"  candidate_v2 vs {opp_name:20s}: W={wins:2d} D={draws:2d} L={losses:2d} "
            f"(winRate={100*wins/n:5.1f}%, meanScore={score_sum/n:+.4f})"
        )
    report["headToHead"] = h2h_out

    if report_out is not None:
        report_out.parent.mkdir(parents=True, exist_ok=True)
        report_out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"\n[tournament] Report written -> {report_out}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train & validate AMC CORTEX v2 White Labyrinth weights.")
    parser.add_argument("--mode", choices=("train", "tournament"), default="train")
    parser.add_argument("--generations", type=int, default=30)
    parser.add_argument("--pop", type=int, default=16)
    parser.add_argument("--seed", type=int, default=20261206)
    parser.add_argument("--layout", type=Path, default=DEFAULT_LAYOUT_PATH)
    parser.add_argument("--warm-start", type=Path, default=None)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("tools/cortex-selfplay/candidates/candidate-v2-white-labyrinth.json"),
    )
    parser.add_argument(
        "--champion",
        type=Path,
        default=Path("tools/cortex-selfplay/champions/champion-v1-20261206-open-arena.json"),
    )
    parser.add_argument("--report-out", type=Path, default=None)
    args = parser.parse_args()

    if args.mode == "tournament":
        run_tournament(args.out, args.champion, args.layout, args.report_out)
    else:
        train(args.generations, args.pop, args.seed, args.out, args.layout, args.warm_start, args.champion)


if __name__ == "__main__":
    main()
