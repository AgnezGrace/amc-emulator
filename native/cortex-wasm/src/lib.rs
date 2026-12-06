//! AMC CORTEX Apex — Zero-dependency Rust/WASM tactical forward-rollout kernel.
//! Uses flat static f32 buffers for zero-GC JS/WASM boundary crossings and f64
//! internal math for numerical parity with TypeScript fallback.

const STATE_LEN: usize = 32;
const PRIORS_LEN: usize = 16;
const WEIGHTS_LEN: usize = 12;
const SCORES_LEN: usize = 12;
const TACTIC_COUNT: usize = 9;

static mut STATE: [f32; STATE_LEN] = [0.0; STATE_LEN];
static mut PRIORS: [f32; PRIORS_LEN] = [0.0; PRIORS_LEN];
static mut WEIGHTS: [f32; WEIGHTS_LEN] = [0.0; WEIGHTS_LEN];
static mut SCORES: [f32; SCORES_LEN] = [0.0; SCORES_LEN];

#[no_mangle]
pub extern "C" fn abi_version() -> i32 {
    1
}

#[no_mangle]
pub extern "C" fn get_state_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(STATE) as *mut f32
}

#[no_mangle]
pub extern "C" fn get_priors_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(PRIORS) as *mut f32
}

#[no_mangle]
pub extern "C" fn get_weights_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(WEIGHTS) as *mut f32
}

#[no_mangle]
pub extern "C" fn get_scores_ptr() -> *const f32 {
    core::ptr::addr_of!(SCORES) as *const f32
}

#[inline]
fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    if !v.is_finite() {
        lo
    } else if v < lo {
        lo
    } else if v > hi {
        hi
    } else {
        v
    }
}

#[inline]
fn next_rng(state: &mut u32) -> f64 {
    let mut x = *state;
    if x == 0 {
        x = 0x6d2b79f5;
    }
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *state = x;
    (x as f64) / 4294967296.0
}

#[inline]
fn wall_clearance(x: f64, y: f64, arena_w: f64, arena_h: f64, margin: f64) -> f64 {
    let left = x - margin;
    let right = arena_w - margin - x;
    let top = y - margin;
    let bottom = arena_h - margin - y;
    let min_x = if left < right { left } else { right };
    let min_y = if top < bottom { top } else { bottom };
    let min_all = if min_x < min_y { min_x } else { min_y };
    if min_all > 0.0 {
        min_all
    } else {
        0.0
    }
}

#[inline]
fn clamp_arena(x: f64, y: f64, arena_w: f64, arena_h: f64, margin: f64) -> (f64, f64) {
    let inset = margin + 9.8;
    let max_x = if arena_w - inset > inset { arena_w - inset } else { inset };
    let max_y = if arena_h - inset > inset { arena_h - inset } else { inset };
    (clamp(x, inset, max_x), clamp(y, inset, max_y))
}

#[inline]
fn sample_player_mode(u: f64, p: &[f64; 6]) -> usize {
    let mut acc = 0.0;
    for i in 0..5 {
        acc += p[i];
        if u < acc {
            return i;
        }
    }
    5
}

#[inline]
fn len2(x: f64, y: f64) -> f64 {
    (x * x + y * y).sqrt()
}

#[inline]
fn sigmoid(x: f64) -> f64 {
    let c = clamp(x, -12.0, 12.0);
    1.0 / (1.0 + (-c).exp())
}

#[no_mangle]
pub extern "C" fn evaluate_neurophage_rollouts() -> i32 {
    let state = unsafe { &*core::ptr::addr_of!(STATE) };
    let priors = unsafe { &*core::ptr::addr_of!(PRIORS) };
    let weights = unsafe { &*core::ptr::addr_of!(WEIGHTS) };
    let scores = unsafe { &mut *core::ptr::addr_of_mut!(SCORES) };

    let bot_x0 = state[0] as f64;
    let bot_y0 = state[1] as f64;
    let bot_vx0 = state[2] as f64;
    let bot_vy0 = state[3] as f64;
    let bot_v0 = clamp(state[5] as f64, 0.0, 1.0);
    let bot_venom = state[6] as f64 > 0.5;
    let bot_poison = clamp(state[7] as f64, 0.0, 1.0);
    let bot_limb = clamp(state[8] as f64, 0.0, 1.0);
    let bot_phase = (state[10] as f64).round() as i32;

    let pl_x0 = state[12] as f64;
    let pl_y0 = state[13] as f64;
    let pl_vx0 = state[14] as f64;
    let pl_vy0 = state[15] as f64;
    let pl_v0 = clamp(state[17] as f64, 0.0, 1.0);
    let pl_venom = state[18] as f64 > 0.5;
    let pl_poison = clamp(state[19] as f64, 0.0, 1.0);
    let pl_limb = clamp(state[20] as f64, 0.0, 1.0);
    let pl_skew = clamp(state[21] as f64, -1.0, 1.0);
    let pl_phase = (state[22] as f64).round() as i32;

    let arena_w = clamp(state[24] as f64, 160.0, 2000.0);
    let arena_h = clamp(state[25] as f64, 160.0, 2000.0);
    let wall_margin = clamp(state[26] as f64, 4.0, 64.0);
    let threat = clamp(state[27] as f64, 0.0, 1.0);
    let raw_seed = state[28] as f64;
    let mut rng: u32 = if raw_seed.is_finite() && raw_seed >= 1.0 {
        (raw_seed as u64 & 0xFFFF_FFFF) as u32
    } else {
        0x51f29a3b
    };
    let rollouts = clamp((state[29] as f64).round(), 1.0, 48.0) as usize;
    let horizon = clamp((state[30] as f64).round(), 4.0, 24.0) as usize;
    let orbit_sign = if (state[31] as f64) < 0.0 { -1.0 } else { 1.0 };

    let mut p_dist = [0.0_f64; 6];
    let mut p_sum = 0.0_f64;
    for i in 0..6 {
        let v = clamp(priors[i] as f64, 0.001, 1.0);
        p_dist[i] = v;
        p_sum += v;
    }
    for i in 0..6 {
        p_dist[i] /= p_sum;
    }

    let mut w = [0.0_f64; WEIGHTS_LEN];
    for i in 0..WEIGHTS_LEN {
        w[i] = clamp(weights[i] as f64, 0.0, 4.0);
    }

    let shift_signal = clamp(priors[15] as f64, 0.0, 1.0);
    let dt = 0.065_f64;
    let drag = 2.02_f64;
    let bot_cap = 335.0 * (0.22 + 0.78 * bot_limb) * (1.0 - 0.38 * bot_poison);
    let pl_cap = 335.0 * (0.22 + 0.78 * pl_limb) * (1.0 - 0.38 * pl_poison);
    let bot_accel = 290.0 * (0.35 + 0.65 * bot_limb) * (1.0 - 0.35 * bot_poison);
    let pl_accel = 290.0 * (0.35 + 0.65 * pl_limb) * (1.0 - 0.35 * pl_poison);
    let center_x = arena_w * 0.5;
    let center_y = arena_h * 0.5;
    let flank_sign = if pl_skew >= 0.0 { -1.0 } else { 1.0 };

    let mut best_idx: usize = 0;
    let mut best_score = -1.0_f64;
    let mut best_angle = 0.0_f64;

    for tactic in 0..TACTIC_COUNT {
        let mut total_u = 0.0_f64;
        let mut angle_acc_x = 0.0_f64;
        let mut angle_acc_y = 0.0_f64;

        for _r in 0..rollouts {
            let p_mode = sample_player_mode(next_rng(&mut rng), &p_dist);
            let jitter_a = (next_rng(&mut rng) - 0.5) * 0.26;
            let jitter_b = (next_rng(&mut rng) - 0.5) * 0.22;

            let (cos_flank, sin_flank) = if tactic == 2 {
                let flank_delta = flank_sign * 0.42 + jitter_b * 0.3;
                (flank_delta.cos(), flank_delta.sin())
            } else {
                (1.0, 0.0)
            };

            let mut bx = bot_x0;
            let mut by = bot_y0;
            let mut bvx = bot_vx0;
            let mut bvy = bot_vy0;
            let mut bv = bot_v0;
            let mut b_cd = if bot_phase == 4 { 0.28 } else { 0.0 };

            let mut px = pl_x0;
            let mut py = pl_y0;
            let mut pvx = pl_vx0;
            let mut pvy = pl_vy0;
            let mut pv = pl_v0;
            let mut p_cd = if pl_phase == 4 { 0.30 } else if pl_phase == 2 || pl_phase == 3 { 0.0 } else { 0.14 };

            let mut bot_hits = 0.0_f64;
            let mut pl_hits = 0.0_f64;
            let mut flank_acc = 0.0_f64;
            let mut wall_acc = 0.0_f64;
            let mut spacing_acc = 0.0_f64;
            let mut rec_punish_acc = 0.0_f64;

            for step in 0..horizon {
                let dx = px - bx;
                let dy = py - by;
                let dist = len2(dx, dy);
                let inv_d = if dist > 1e-4 { 1.0 / dist } else { 0.0 };
                let dir_x = if dist > 1e-4 { dx * inv_d } else { 0.0 };
                let dir_y = if dist > 1e-4 { dy * inv_d } else { 1.0 };
                let perp_x = -dir_y;
                let perp_y = dir_x;

                let (b_des_x, b_des_y, b_drive) = match tactic {
                    // 0: counterattack
                    0 => {
                        let lead = clamp(dist / 520.0, 0.03, 0.14);
                        let tx = px + pvx * lead - bx;
                        let ty = py + pvy * lead - by;
                        let tl = len2(tx, ty);
                        if tl > 1e-4 {
                            (tx / tl, ty / tl, if dist > 72.0 { 1.0 } else { 0.72 })
                        } else {
                            (dir_x, dir_y, 0.75)
                        }
                    }
                    // 1: evade_lateral
                    1 => {
                        let c1x = bx + (perp_x + dir_x * 0.22) * 85.0;
                        let c1y = by + (perp_y + dir_y * 0.22) * 85.0;
                        let c2x = bx + (-perp_x + dir_x * 0.22) * 85.0;
                        let c2y = by + (-perp_y + dir_y * 0.22) * 85.0;
                        let w1 = wall_clearance(c1x, c1y, arena_w, arena_h, wall_margin);
                        let w2 = wall_clearance(c2x, c2y, arena_w, arena_h, wall_margin);
                        let side = if w1 >= w2 { 1.0 } else { -1.0 };
                        let vx = perp_x * side + dir_x * (0.18 + jitter_a * 0.25);
                        let vy = perp_y * side + dir_y * (0.18 + jitter_a * 0.25);
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.96)
                    }
                    // 2: close_in (flank weaker limb side)
                    2 => {
                        let rot_x = -dir_x * cos_flank + dir_y * sin_flank;
                        let rot_y = -dir_y * cos_flank - dir_x * sin_flank;
                        let tx = px + pvx * 0.16 + rot_x * 54.0 - bx;
                        let ty = py + pvy * 0.16 + rot_y * 54.0 - by;
                        let tl = len2(tx, ty);
                        if tl > 1e-4 {
                            (tx / tl, ty / tl, 1.0)
                        } else {
                            (dir_x, dir_y, 0.8)
                        }
                    }
                    // 3: retreat
                    3 => {
                        let cx = (center_x - bx) * 0.006;
                        let cy = (center_y - by) * 0.006;
                        let vx = -dir_x + cx;
                        let vy = -dir_y + cy;
                        let vl = len2(vx, vy);
                        if vl > 1e-4 {
                            (vx / vl, vy / vl, 0.92)
                        } else {
                            (-dir_x, -dir_y, 0.9)
                        }
                    }
                    // 4: circle
                    4 => {
                        let desired_r = if bot_venom { 86.0 } else { 116.0 };
                        let radial_err = clamp((dist - desired_r) / 60.0, -0.7, 0.7);
                        let vx = perp_x * orbit_sign + dir_x * radial_err;
                        let vy = perp_y * orbit_sign + dir_y * radial_err;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.85)
                    }
                    // 5: feint_shift
                    5 => {
                        let flip = if step < horizon / 2 { -orbit_sign } else { orbit_sign };
                        let vx = perp_x * flip + dir_x * 0.12;
                        let vy = perp_y * flip + dir_y * 0.12;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.92)
                    }
                    // 6: bait
                    6 => {
                        let radial_err = clamp((dist - 138.0) / 55.0, -0.75, 0.75);
                        let vx = dir_x * radial_err + perp_x * orbit_sign * 0.35;
                        let vy = dir_y * radial_err + perp_y * orbit_sign * 0.35;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.76)
                    }
                    // 7: trade_position (escape corner to center)
                    7 => {
                        let cx = center_x - bx;
                        let cy = center_y - by;
                        let cl = len2(cx, cy);
                        if cl > 1e-4 {
                            (cx / cl, cy / cl, 0.94)
                        } else {
                            (perp_x, perp_y, 0.5)
                        }
                    }
                    // 8: hold
                    _ => (0.0, 0.0, 0.0),
                };

                if step == 0 && b_drive > 0.1 {
                    angle_acc_x += b_des_x;
                    angle_acc_y += b_des_y;
                }

                let (p_des_x, p_des_y, p_drive) = match p_mode {
                    0 | 5 => (
                        -dir_x + perp_x * jitter_a * 0.25,
                        -dir_y + perp_y * jitter_a * 0.25,
                        if dist > 62.0 { 0.96 } else { 0.65 },
                    ),
                    1 => {
                        let vx = -perp_x - dir_x * 0.12;
                        let vy = -perp_y - dir_y * 0.12;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.92)
                    }
                    2 => {
                        let vx = perp_x - dir_x * 0.12;
                        let vy = perp_y - dir_y * 0.12;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.92)
                    }
                    3 => {
                        let vx = dir_x + (center_x - px) * 0.005;
                        let vy = dir_y + (center_y - py) * 0.005;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.90)
                    }
                    _ => {
                        let radial_err = clamp((dist - 138.0) / 60.0, -0.6, 0.6);
                        let vx = -dir_x * radial_err + perp_x * 0.3;
                        let vy = -dir_y * radial_err + perp_y * 0.3;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.72)
                    }
                };

                bvx += (b_des_x * bot_accel * b_drive - bvx * drag) * dt;
                bvy += (b_des_y * bot_accel * b_drive - bvy * drag) * dt;
                let b_spd = len2(bvx, bvy);
                if b_spd > bot_cap && b_spd > 1e-4 {
                    let s = bot_cap / b_spd;
                    bvx *= s;
                    bvy *= s;
                }
                bx += bvx * dt;
                by += bvy * dt;
                let (nbx, nby) = clamp_arena(bx, by, arena_w, arena_h, wall_margin);
                bx = nbx;
                by = nby;

                pvx += (p_des_x * pl_accel * p_drive - pvx * drag) * dt;
                pvy += (p_des_y * pl_accel * p_drive - pvy * drag) * dt;
                let p_spd = len2(pvx, pvy);
                if p_spd > pl_cap && p_spd > 1e-4 {
                    let s = pl_cap / p_spd;
                    pvx *= s;
                    pvy *= s;
                }
                px += pvx * dt;
                py += pvy * dt;
                let (npx, npy) = clamp_arena(px, py, arena_w, arena_h, wall_margin);
                px = npx;
                py = npy;

                b_cd = if b_cd > dt { b_cd - dt } else { 0.0 };
                p_cd = if p_cd > dt { p_cd - dt } else { 0.0 };

                let ndx = px - bx;
                let ndy = py - by;
                let ndist = len2(ndx, ndy);

                // Fair strike resolution checks
                if (tactic == 0 || tactic == 2) && b_cd <= 0.0 && ndist <= 132.0 {
                    let p_lat = (pvx * (-dy * inv_d) + pvy * (dx * inv_d)).abs();
                    let hit_prob = clamp(
                        0.82 - (ndist / 260.0) - (p_lat / 420.0) + (if pl_phase == 4 { 0.25 } else { 0.0 }),
                        0.15,
                        0.96,
                    );
                    let dmg = (0.14 + if bot_venom { 0.05 } else { 0.0 }) * hit_prob;
                    bot_hits += dmg;
                    pv = clamp(pv - dmg, 0.0, 1.0);
                    b_cd = 0.56;
                }

                if (p_mode == 0 || p_mode == 5 || pl_phase == 2 || pl_phase == 3)
                    && p_cd <= 0.0
                    && ndist <= 128.0
                {
                    let b_lat = (bvx * perp_x + bvy * perp_y).abs();
                    let p_hit_prob = clamp(0.76 - (ndist / 260.0) - (b_lat / 360.0), 0.12, 0.92);
                    let p_dmg = (0.13 + if pl_venom { 0.05 } else { 0.0 }) * p_hit_prob;
                    pl_hits += p_dmg;
                    bv = clamp(bv - p_dmg, 0.0, 1.0);
                    p_cd = 0.62;
                }

                let p_wall = wall_clearance(px, py, arena_w, arena_h, wall_margin);
                let b_wall = wall_clearance(bx, by, arena_w, arena_h, wall_margin);
                wall_acc += clamp(1.0 - p_wall / 66.0, 0.0, 1.0) - clamp(1.0 - b_wall / 58.0, 0.0, 1.0);

                // Attacking player's weaker limb side
                let sin_rel = if ndist > 1e-4 { -ndy / ndist } else { 0.0 };
                let flank_align = (sin_rel * flank_sign).max(0.0);
                flank_acc += flank_align * pl_skew.abs();

                let ideal_d = if bot_venom { 90.0 } else { 112.0 };
                spacing_acc += clamp(1.0 - (ndist - ideal_d).abs() / 130.0, 0.0, 1.0);

                if pl_phase == 4 && (tactic == 0 || tactic == 2) {
                    rec_punish_acc += 1.0;
                }
            }

            let inv_h = 1.0 / (horizon as f64);
            let strike_window = clamp(bot_hits * 2.4, 0.0, 1.5);
            let hit_avoid = clamp(1.0 - pl_hits * 2.6, -1.0, 1.0);
            let flank_weak = flank_acc * inv_h * 1.4;
            let wall_trap = wall_acc * inv_h;
            let venom_adv = if bot_venom && !pl_venom {
                if tactic == 0 || tactic == 2 { 0.75 } else { -0.25 }
            } else if pl_venom && !bot_venom {
                if tactic == 1 || tactic == 3 || tactic == 4 { 0.6 } else { -0.35 }
            } else {
                0.0
            };
            let spacing_ctrl = spacing_acc * inv_h;
            let finish_kill = if pl_v0 < 0.42 && (tactic == 0 || tactic == 2) {
                (0.45 - pl_v0) * 2.4
            } else {
                0.0
            };
            let rec_punish = rec_punish_acc * inv_h;
            let survival_margin = if bv < 0.36 || bot_limb < 0.45 {
                if tactic == 1 || tactic == 3 || tactic == 7 { 0.85 } else { -0.45 }
            } else {
                bv - bot_v0 * 0.4
            };
            let cortex_prior = clamp(priors[6 + tactic] as f64, 0.0, 1.0) - 0.5;
            let tempo_pressure = if tactic == 0 || tactic == 2 || tactic == 4 || tactic == 5 {
                0.42 + threat * 0.25
            } else if tactic == 8 {
                -0.38
            } else {
                0.08
            };
            let repeat_penalty = if tactic == 8 && bot_v0 > 0.5 && pl_v0 > 0.35 {
                0.75
            } else if shift_signal > 0.25 && (tactic == 5 || tactic == 1) {
                -0.45
            } else {
                0.0
            };

            let u = w[0] * strike_window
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
                - w[11] * repeat_penalty;

            total_u += u;
        }

        let avg_u = total_u / (rollouts as f64);
        let norm_score = sigmoid(avg_u * 0.55);
        scores[tactic] = norm_score as f32;
        if norm_score > best_score {
            best_score = norm_score;
            best_idx = tactic;
            best_angle = if len2(angle_acc_x, angle_acc_y) > 1e-4 {
                angle_acc_y.atan2(angle_acc_x)
            } else {
                (pl_y0 - bot_y0).atan2(pl_x0 - bot_x0)
            };
        }
    }

    let pos_adv = clamp((bot_v0 - pl_v0) + (bot_limb - pl_limb) * 0.65, -1.0, 1.0);
    scores[9] = best_idx as f32;
    scores[10] = best_angle as f32;
    scores[11] = pos_adv as f32;

    best_idx as i32
}
