//! AMC CORTEX Apex — Zero-dependency Rust/WASM tactical forward-rollout kernel (ABI v2).
//! Uses flat static f32 buffers for zero-GC JS/WASM boundary crossings and f64
//! internal math for numerical parity with TypeScript fallback.

const STATE_LEN: usize = 32;
const PRIORS_LEN: usize = 16;
const WEIGHTS_LEN: usize = 16;
const SCORES_LEN: usize = 12;
const TACTIC_COUNT: usize = 9;
const MAX_WALLS: usize = 32;
const WALLS_LEN: usize = 1 + MAX_WALLS * 4;

const GRID_CELL: f64 = 20.0;
const MAX_GRID_COLS: usize = 32;
const MAX_GRID_ROWS: usize = 48;
const MAX_GRID_CELLS: usize = MAX_GRID_COLS * MAX_GRID_ROWS;
const BODY_RADIUS: f64 = 9.8;

static mut STATE: [f32; STATE_LEN] = [0.0; STATE_LEN];
static mut PRIORS: [f32; PRIORS_LEN] = [0.0; PRIORS_LEN];
static mut WEIGHTS: [f32; WEIGHTS_LEN] = [0.0; WEIGHTS_LEN];
static mut WALLS: [f32; WALLS_LEN] = [0.0; WALLS_LEN];
static mut SCORES: [f32; SCORES_LEN] = [0.0; SCORES_LEN];

static mut WALL_RECTS: [f64; MAX_WALLS * 4] = [0.0; MAX_WALLS * 4];
static mut GRID_BLOCKED: [u8; MAX_GRID_CELLS] = [0; MAX_GRID_CELLS];
static mut GRID_CLEARANCE: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut GRID_OPENNESS: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut GRID_WALL_MASK_NEAR: [u32; MAX_GRID_CELLS] = [0; MAX_GRID_CELLS];
static mut GRID_WALL_MASK_54: [u32; MAX_GRID_CELLS] = [0; MAX_GRID_CELLS];
static mut GRID_OPEN_DIR_X: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut GRID_OPEN_DIR_Y: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut PL_FIELD: [i16; MAX_GRID_CELLS] = [-1; MAX_GRID_CELLS];
static mut BOT_FIELD: [i16; MAX_GRID_CELLS] = [-1; MAX_GRID_CELLS];
static mut PL_DESC_X: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut PL_DESC_Y: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut PL_ASC_X: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut PL_ASC_Y: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut BOT_DESC_X: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut BOT_DESC_Y: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut BOT_ASC_X: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut BOT_ASC_Y: [f64; MAX_GRID_CELLS] = [0.0; MAX_GRID_CELLS];
static mut BFS_QUEUE: [i16; MAX_GRID_CELLS] = [0; MAX_GRID_CELLS];
static mut CACHED_WALL_SIG: f64 = f64::NAN;
static mut CACHED_COLS: usize = 1;
static mut CACHED_ROWS: usize = 1;
static mut CACHED_PL_CELL: usize = usize::MAX;
static mut CACHED_BOT_CELL: usize = usize::MAX;

#[no_mangle]
pub extern "C" fn abi_version() -> i32 {
    2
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
pub extern "C" fn get_walls_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(WALLS) as *mut f32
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
fn len2(x: f64, y: f64) -> f64 {
    (x * x + y * y).sqrt()
}

#[inline]
fn sigmoid(x: f64) -> f64 {
    let c = clamp(x, -12.0, 12.0);
    1.0 / (1.0 + (-c).exp())
}

#[inline]
fn obstacle_clearance(
    x: f64,
    y: f64,
    arena_w: f64,
    arena_h: f64,
    margin: f64,
    wall_rects: &[f64; MAX_WALLS * 4],
    wall_count: usize,
) -> f64 {
    let left = x - margin;
    let right = arena_w - margin - x;
    let top = y - margin;
    let bottom = arena_h - margin - y;
    let min_x = if left < right { left } else { right };
    let min_y = if top < bottom { top } else { bottom };
    let min_edge = if min_x < min_y { min_x } else { min_y };
    if min_edge <= 0.0 {
        return 0.0;
    }
    let mut min_sq = min_edge * min_edge;

    for i in 0..wall_count {
        let base = i * 4;
        let rx0 = wall_rects[base];
        let rx1 = wall_rects[base + 2];
        let dx = if x < rx0 { rx0 - x } else if x > rx1 { x - rx1 } else { 0.0 };
        let dx_sq = dx * dx;
        if dx_sq >= min_sq {
            continue;
        }
        let ry0 = wall_rects[base + 1];
        let ry1 = wall_rects[base + 3];
        let dy = if y < ry0 { ry0 - y } else if y > ry1 { y - ry1 } else { 0.0 };
        let d_sq = dx_sq + dy * dy;
        if d_sq < min_sq {
            min_sq = d_sq;
            if min_sq == 0.0 {
                return 0.0;
            }
        }
    }
    min_sq.sqrt()
}

#[inline]
fn full_wall_mask(wall_count: usize) -> u32 {
    if wall_count >= 32 {
        u32::MAX
    } else {
        (1u32 << wall_count) - 1
    }
}

#[inline]
fn obstacle_clearance_capped(
    x: f64,
    y: f64,
    arena_w: f64,
    arena_h: f64,
    margin: f64,
    wall_rects: &[f64; MAX_WALLS * 4],
    wall_count: usize,
    cols: usize,
    rows: usize,
    grid_wall_mask_54: &[u32; MAX_GRID_CELLS],
    cap: f64,
) -> f64 {
    let left = x - margin;
    let right = arena_w - margin - x;
    let top = y - margin;
    let bottom = arena_h - margin - y;
    let min_x = if left < right { left } else { right };
    let min_y = if top < bottom { top } else { bottom };
    let min_edge = if min_x < min_y { min_x } else { min_y };
    if min_edge <= 0.0 {
        return 0.0;
    }
    let init = if min_edge < cap { min_edge } else { cap };
    if wall_count == 0 {
        return init;
    }

    let mut mask = full_wall_mask(wall_count);
    if cap <= 54.0 && x >= 0.0 && y >= 0.0 {
        let c = (x * (1.0 / GRID_CELL)) as usize;
        let r = (y * (1.0 / GRID_CELL)) as usize;
        if c < cols && r < rows {
            mask = grid_wall_mask_54[r * cols + c];
            if mask == 0 {
                return init;
            }
        }
    }

    let mut min_sq = init * init;
    while mask != 0 {
        let i = mask.trailing_zeros() as usize;
        mask &= mask - 1;
        let base = i * 4;
        let rx0 = wall_rects[base];
        let rx1 = wall_rects[base + 2];
        let dx = if x < rx0 { rx0 - x } else if x > rx1 { x - rx1 } else { 0.0 };
        let dx_sq = dx * dx;
        if dx_sq >= min_sq {
            continue;
        }
        let ry0 = wall_rects[base + 1];
        let ry1 = wall_rects[base + 3];
        let dy = if y < ry0 { ry0 - y } else if y > ry1 { y - ry1 } else { 0.0 };
        let d_sq = dx_sq + dy * dy;
        if d_sq < min_sq {
            min_sq = d_sq;
            if min_sq == 0.0 {
                return 0.0;
            }
        }
    }
    min_sq.sqrt()
}

#[inline]
fn has_los_walls(
    ax: f64,
    ay: f64,
    bx: f64,
    by: f64,
    wall_rects: &[f64; MAX_WALLS * 4],
    wall_count: usize,
    pad: f64,
) -> bool {
    if wall_count == 0 {
        return true;
    }
    let dx = bx - ax;
    let dy = by - ay;
    let seg_min_x = if ax < bx { ax } else { bx };
    let seg_max_x = if ax > bx { ax } else { bx };
    let seg_min_y = if ay < by { ay } else { by };
    let seg_max_y = if ay > by { ay } else { by };
    let dx_small = dx.abs() < 1e-7;
    let dy_small = dy.abs() < 1e-7;
    let inv_dx = if dx_small { 0.0 } else { 1.0 / dx };
    let inv_dy = if dy_small { 0.0 } else { 1.0 / dy };

    for i in 0..wall_count {
        let base = i * 4;
        let min_x = wall_rects[base] - pad;
        let max_x = wall_rects[base + 2] + pad;
        if max_x < seg_min_x || min_x > seg_max_x {
            continue;
        }
        let min_y = wall_rects[base + 1] - pad;
        let max_y = wall_rects[base + 3] + pad;
        if max_y < seg_min_y || min_y > seg_max_y {
            continue;
        }

        let mut t_min = 0.0_f64;
        let mut t_max = 1.0_f64;

        if dx_small {
            if ax < min_x || ax > max_x {
                continue;
            }
        } else {
            let mut t1 = (min_x - ax) * inv_dx;
            let mut t2 = (max_x - ax) * inv_dx;
            if t1 > t2 {
                core::mem::swap(&mut t1, &mut t2);
            }
            if t1 > t_min {
                t_min = t1;
            }
            if t2 < t_max {
                t_max = t2;
            }
            if t_min > t_max {
                continue;
            }
        }

        if dy_small {
            if ay < min_y || ay > max_y {
                continue;
            }
        } else {
            let mut t1 = (min_y - ay) * inv_dy;
            let mut t2 = (max_y - ay) * inv_dy;
            if t1 > t2 {
                core::mem::swap(&mut t1, &mut t2);
            }
            if t1 > t_min {
                t_min = t1;
            }
            if t2 < t_max {
                t_max = t2;
            }
            if t_min > t_max {
                continue;
            }
        }

        if t_min >= 0.0 && t_min <= 1.0 {
            return false;
        }
    }
    true
}

#[inline]
fn resolve_move_with_walls(
    mut px: f64,
    mut py: f64,
    mut pvx: f64,
    mut pvy: f64,
    arena_w: f64,
    arena_h: f64,
    margin: f64,
    wall_rects: &[f64; MAX_WALLS * 4],
    wall_count: usize,
    cols: usize,
    rows: usize,
    grid_wall_mask_near: &[u32; MAX_GRID_CELLS],
) -> (f64, f64, f64, f64) {
    if wall_count > 0 {
        let r2 = BODY_RADIUS * BODY_RADIUS;
        let full_mask = full_wall_mask(wall_count);
        for _pass in 0..2 {
            let mut mask = full_mask;
            if px >= 0.0 && py >= 0.0 {
                let c = (px * (1.0 / GRID_CELL)) as usize;
                let r = (py * (1.0 / GRID_CELL)) as usize;
                if c < cols && r < rows {
                    mask = grid_wall_mask_near[r * cols + c];
                }
            }
            if mask == 0 {
                break;
            }
            let mut hit = false;
            while mask != 0 {
                let i = mask.trailing_zeros() as usize;
                mask &= mask - 1;
                let base = i * 4;
                let rx0 = wall_rects[base];
                let rx1 = wall_rects[base + 2];
                if px < rx0 - BODY_RADIUS || px > rx1 + BODY_RADIUS {
                    continue;
                }
                let ry0 = wall_rects[base + 1];
                let ry1 = wall_rects[base + 3];
                if py < ry0 - BODY_RADIUS || py > ry1 + BODY_RADIUS {
                    continue;
                }

                let cx = if px < rx0 { rx0 } else if px > rx1 { rx1 } else { px };
                let cy = if py < ry0 { ry0 } else if py > ry1 { ry1 } else { py };
                let dx = px - cx;
                let dy = py - cy;
                let dist_sq = dx * dx + dy * dy;
                if dist_sq >= r2 {
                    continue;
                }

                hit = true;
                let (nx, ny, pen) = if dist_sq > 1e-8 {
                    let d = dist_sq.sqrt();
                    (dx / d, dy / d, BODY_RADIUS - d)
                } else {
                    let d_l = px - rx0;
                    let d_r = rx1 - px;
                    let d_t = py - ry0;
                    let d_b = ry1 - py;
                    let mut m = d_l;
                    if d_r < m { m = d_r; }
                    if d_t < m { m = d_t; }
                    if d_b < m { m = d_b; }
                    if m == d_l {
                        (-1.0, 0.0, d_l + BODY_RADIUS)
                    } else if m == d_r {
                        (1.0, 0.0, d_r + BODY_RADIUS)
                    } else if m == d_t {
                        (0.0, -1.0, d_t + BODY_RADIUS)
                    } else {
                        (0.0, 1.0, d_b + BODY_RADIUS)
                    }
                };
                px += nx * pen;
                py += ny * pen;
                let vn = pvx * nx + pvy * ny;
                if vn < 0.0 {
                    pvx -= nx * vn * 1.25;
                    pvy -= ny * vn * 1.25;
                }
            }
            if !hit {
                break;
            }
        }
    }

    let inset = margin + BODY_RADIUS;
    let max_x = if arena_w - inset > inset { arena_w - inset } else { inset };
    let max_y = if arena_h - inset > inset { arena_h - inset } else { inset };
    if px < inset {
        px = inset;
        if pvx < 0.0 { pvx = -pvx * 0.25; }
    } else if px > max_x {
        px = max_x;
        if pvx > 0.0 { pvx = -pvx * 0.25; }
    }
    if py < inset {
        py = inset;
        if pvy < 0.0 { pvy = -pvy * 0.25; }
    } else if py > max_y {
        py = max_y;
        if pvy > 0.0 { pvy = -pvy * 0.25; }
    }
    (px, py, pvx, pvy)
}

fn ensure_static_grid(
    arena_w: f64,
    arena_h: f64,
    margin: f64,
    wall_rects: &[f64; MAX_WALLS * 4],
    wall_count: usize,
    grid_blocked: &mut [u8; MAX_GRID_CELLS],
    grid_clearance: &mut [f64; MAX_GRID_CELLS],
    grid_openness: &mut [f64; MAX_GRID_CELLS],
    grid_wall_mask_near: &mut [u32; MAX_GRID_CELLS],
    grid_wall_mask_54: &mut [u32; MAX_GRID_CELLS],
    grid_open_dir_x: &mut [f64; MAX_GRID_CELLS],
    grid_open_dir_y: &mut [f64; MAX_GRID_CELLS],
    cached_sig: &mut f64,
    cached_cols: &mut usize,
    cached_rows: &mut usize,
    cached_pl_cell: &mut usize,
    cached_bot_cell: &mut usize,
) {
    let mut sig = arena_w * 131.0 + arena_h * 17.0 + margin * 3.0 + (wall_count as f64) * 1009.0;
    for i in 0..(wall_count * 4) {
        sig = sig * 1.00013 + wall_rects[i] * (((i % 7) + 1) as f64);
    }
    if sig == *cached_sig {
        return;
    }
    *cached_sig = sig;
    *cached_pl_cell = usize::MAX;
    *cached_bot_cell = usize::MAX;
    let cols = clamp((arena_w / GRID_CELL).floor(), 1.0, MAX_GRID_COLS as f64) as usize;
    let rows = clamp((arena_h / GRID_CELL).floor(), 1.0, MAX_GRID_ROWS as f64) as usize;
    *cached_cols = cols;
    *cached_rows = rows;

    const NEAR_R2: f64 = 24.5 * 24.5;
    const CAP54_R2: f64 = 68.5 * 68.5;

    for r in 0..rows {
        let cy = (r as f64 + 0.5) * GRID_CELL;
        for c in 0..cols {
            let cx = (c as f64 + 0.5) * GRID_CELL;
            let d = obstacle_clearance(cx, cy, arena_w, arena_h, margin, wall_rects, wall_count);
            let idx = r * cols + c;
            grid_clearance[idx] = d;
            grid_blocked[idx] = if d < 9.0 { 1 } else { 0 };

            let mut near_mask = 0u32;
            let mut cap54_mask = 0u32;
            for i in 0..wall_count {
                let base = i * 4;
                let rx0 = wall_rects[base];
                let ry0 = wall_rects[base + 1];
                let rx1 = wall_rects[base + 2];
                let ry1 = wall_rects[base + 3];
                let dx = if cx < rx0 { rx0 - cx } else if cx > rx1 { cx - rx1 } else { 0.0 };
                let dy = if cy < ry0 { ry0 - cy } else if cy > ry1 { cy - ry1 } else { 0.0 };
                let d_sq = dx * dx + dy * dy;
                if d_sq <= CAP54_R2 {
                    let bit = 1u32 << i;
                    cap54_mask |= bit;
                    if d_sq <= NEAR_R2 {
                        near_mask |= bit;
                    }
                }
            }
            grid_wall_mask_near[idx] = near_mask;
            grid_wall_mask_54[idx] = cap54_mask;
        }
    }

    for r in 0..rows {
        for c in 0..cols {
            let idx = r * cols + c;
            if grid_blocked[idx] != 0 {
                grid_openness[idx] = 0.0;
                continue;
            }
            let mut free_count = 0usize;
            for dr in -2_isize..=2 {
                let nr = r as isize + dr;
                if nr < 0 || nr >= rows as isize {
                    continue;
                }
                for dc in -2_isize..=2 {
                    let nc = c as isize + dc;
                    if nc < 0 || nc >= cols as isize {
                        continue;
                    }
                    if grid_blocked[(nr as usize) * cols + (nc as usize)] == 0 {
                        free_count += 1;
                    }
                }
            }
            grid_openness[idx] = (free_count as f64) / 25.0;
        }
    }

    for idx in 0..(cols * rows) {
        grid_open_dir_x[idx] = f64::NAN;
        grid_open_dir_y[idx] = 0.0;
    }
}

#[inline]
fn nearest_free_grid_cell(
    x: f64,
    y: f64,
    cols: usize,
    rows: usize,
    grid_blocked: &[u8; MAX_GRID_CELLS],
) -> usize {
    let sc = clamp((x / GRID_CELL).floor(), 0.0, (cols - 1) as f64) as usize;
    let sr = clamp((y / GRID_CELL).floor(), 0.0, (rows - 1) as f64) as usize;
    let s_idx = sr * cols + sc;
    if grid_blocked[s_idx] == 0 {
        return s_idx;
    }

    let mut best_idx = s_idx;
    let mut best_dist_sq = 1e18_f64;
    for rad in 1..=4_usize {
        let r0 = sr.saturating_sub(rad);
        let r1 = if sr + rad < rows - 1 { sr + rad } else { rows - 1 };
        let c0 = sc.saturating_sub(rad);
        let c1 = if sc + rad < cols - 1 { sc + rad } else { cols - 1 };
        for r in r0..=r1 {
            for c in c0..=c1 {
                let idx = r * cols + c;
                if grid_blocked[idx] != 0 {
                    continue;
                }
                let cx = (c as f64 + 0.5) * GRID_CELL;
                let cy = (r as f64 + 0.5) * GRID_CELL;
                let d_sq = (cx - x) * (cx - x) + (cy - y) * (cy - y);
                if d_sq < best_dist_sq {
                    best_dist_sq = d_sq;
                    best_idx = idx;
                }
            }
        }
        if best_dist_sq < 1e17 {
            return best_idx;
        }
    }
    best_idx
}

fn build_bfs_field(
    start_x: f64,
    start_y: f64,
    cols: usize,
    rows: usize,
    grid_blocked: &[u8; MAX_GRID_CELLS],
    out_field: &mut [i16; MAX_GRID_CELLS],
    desc_x: &mut [f64; MAX_GRID_CELLS],
    asc_x: &mut [f64; MAX_GRID_CELLS],
    queue: &mut [i16; MAX_GRID_CELLS],
    cached_cell: &mut usize,
) {
    let start_cell = nearest_free_grid_cell(start_x, start_y, cols, rows, grid_blocked);
    if start_cell == *cached_cell {
        return;
    }
    *cached_cell = start_cell;
    let total = cols * rows;
    for i in 0..total {
        out_field[i] = -1;
        desc_x[i] = f64::NAN;
        asc_x[i] = f64::NAN;
    }
    if grid_blocked[start_cell] != 0 {
        return;
    }

    let mut head = 0usize;
    let mut tail = 0usize;
    out_field[start_cell] = 0;
    queue[tail] = start_cell as i16;
    tail += 1;

    while head < tail {
        let cur = queue[head] as usize;
        head += 1;
        let nd = out_field[cur] + 1;
        let c = cur % cols;
        let r = (cur - c) / cols;

        if c > 0 {
            let n = cur - 1;
            if grid_blocked[n] == 0 && out_field[n] == -1 {
                out_field[n] = nd;
                queue[tail] = n as i16;
                tail += 1;
            }
        }
        if c + 1 < cols {
            let n = cur + 1;
            if grid_blocked[n] == 0 && out_field[n] == -1 {
                out_field[n] = nd;
                queue[tail] = n as i16;
                tail += 1;
            }
        }
        if r > 0 {
            let n = cur - cols;
            if grid_blocked[n] == 0 && out_field[n] == -1 {
                out_field[n] = nd;
                queue[tail] = n as i16;
                tail += 1;
            }
        }
        if r + 1 < rows {
            let n = cur + cols;
            if grid_blocked[n] == 0 && out_field[n] == -1 {
                out_field[n] = nd;
                queue[tail] = n as i16;
                tail += 1;
            }
        }
    }
}

#[inline]
fn field_direction_cached(
    x: f64,
    y: f64,
    cols: usize,
    rows: usize,
    grid_blocked: &[u8; MAX_GRID_CELLS],
    grid_openness: &[f64; MAX_GRID_CELLS],
    field: &[i16; MAX_GRID_CELLS],
    cache_x: &mut [f64; MAX_GRID_CELLS],
    cache_y: &mut [f64; MAX_GRID_CELLS],
    mode: i32,
) -> Option<(f64, f64)> {
    let cur = nearest_free_grid_cell(x, y, cols, rows, grid_blocked);
    let cx_val = cache_x[cur];
    if !cx_val.is_nan() {
        if cx_val > 2.0 {
            return None;
        }
        return Some((cx_val, cache_y[cur]));
    }

    let c = cur % cols;
    let r = (cur - c) / cols;
    let cur_d = field[cur];
    let cur_open = grid_openness[cur];

    let mut best_score = if mode == -1 {
        if cur_d >= 0 { cur_d as f64 } else { 9999.0 }
    } else if mode == 1 {
        if cur_d >= 0 { (cur_d as f64) + cur_open * 3.0 } else { -9999.0 }
    } else {
        cur_open
    };
    let mut best_dx = 0.0_f64;
    let mut best_dy = 0.0_f64;

    for dr in -1_isize..=1 {
        let nr = r as isize + dr;
        if nr < 0 || nr >= rows as isize {
            continue;
        }
        for dc in -1_isize..=1 {
            if dr == 0 && dc == 0 {
                continue;
            }
            let nc = c as isize + dc;
            if nc < 0 || nc >= cols as isize {
                continue;
            }
            let n_idx = (nr as usize) * cols + (nc as usize);
            if grid_blocked[n_idx] != 0 {
                continue;
            }
            if dr != 0 && dc != 0 {
                if grid_blocked[r * cols + (nc as usize)] != 0
                    || grid_blocked[(nr as usize) * cols + c] != 0
                {
                    continue;
                }
            }
            let nd = field[n_idx];
            if mode == -1 {
                if nd >= 0 && (nd as f64) < best_score {
                    best_score = nd as f64;
                    best_dx = dc as f64;
                    best_dy = dr as f64;
                }
            } else if mode == 1 {
                let s = (if nd >= 0 { nd as f64 } else { 0.0 }) + grid_openness[n_idx] * 3.0;
                if s > best_score {
                    best_score = s;
                    best_dx = dc as f64;
                    best_dy = dr as f64;
                }
            } else {
                let s = grid_openness[n_idx];
                if s > best_score {
                    best_score = s;
                    best_dx = dc as f64;
                    best_dy = dr as f64;
                }
            }
        }
    }

    let l = len2(best_dx, best_dy);
    if l > 1e-4 {
        let ux = best_dx / l;
        let uy = best_dy / l;
        cache_x[cur] = ux;
        cache_y[cur] = uy;
        Some((ux, uy))
    } else {
        cache_x[cur] = 3.0;
        cache_y[cur] = 0.0;
        None
    }
}

#[inline]
fn sample_grid_openness(
    x: f64,
    y: f64,
    wall_count: usize,
    cols: usize,
    rows: usize,
    grid_blocked: &[u8; MAX_GRID_CELLS],
    grid_openness: &[f64; MAX_GRID_CELLS],
) -> f64 {
    if wall_count == 0 {
        return 1.0;
    }
    grid_openness[nearest_free_grid_cell(x, y, cols, rows, grid_blocked)]
}

#[inline]
fn sample_field_steps(
    x: f64,
    y: f64,
    field: &[i16; MAX_GRID_CELLS],
    wall_count: usize,
    cols: usize,
    rows: usize,
    grid_blocked: &[u8; MAX_GRID_CELLS],
) -> f64 {
    if wall_count == 0 {
        return 0.0;
    }
    let d = field[nearest_free_grid_cell(x, y, cols, rows, grid_blocked)];
    if d >= 0 { d as f64 } else { 32.0 }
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

#[no_mangle]
pub extern "C" fn evaluate_neurophage_rollouts() -> i32 {
    let state = unsafe { &*core::ptr::addr_of!(STATE) };
    let priors = unsafe { &*core::ptr::addr_of!(PRIORS) };
    let weights = unsafe { &*core::ptr::addr_of!(WEIGHTS) };
    let walls = unsafe { &*core::ptr::addr_of!(WALLS) };
    let scores = unsafe { &mut *core::ptr::addr_of_mut!(SCORES) };

    let wall_rects = unsafe { &mut *core::ptr::addr_of_mut!(WALL_RECTS) };
    let grid_blocked = unsafe { &mut *core::ptr::addr_of_mut!(GRID_BLOCKED) };
    let grid_clearance = unsafe { &mut *core::ptr::addr_of_mut!(GRID_CLEARANCE) };
    let grid_openness = unsafe { &mut *core::ptr::addr_of_mut!(GRID_OPENNESS) };
    let grid_wall_mask_near = unsafe { &mut *core::ptr::addr_of_mut!(GRID_WALL_MASK_NEAR) };
    let grid_wall_mask_54 = unsafe { &mut *core::ptr::addr_of_mut!(GRID_WALL_MASK_54) };
    let grid_open_dir_x = unsafe { &mut *core::ptr::addr_of_mut!(GRID_OPEN_DIR_X) };
    let grid_open_dir_y = unsafe { &mut *core::ptr::addr_of_mut!(GRID_OPEN_DIR_Y) };
    let pl_field = unsafe { &mut *core::ptr::addr_of_mut!(PL_FIELD) };
    let bot_field = unsafe { &mut *core::ptr::addr_of_mut!(BOT_FIELD) };
    let pl_desc_x = unsafe { &mut *core::ptr::addr_of_mut!(PL_DESC_X) };
    let pl_desc_y = unsafe { &mut *core::ptr::addr_of_mut!(PL_DESC_Y) };
    let pl_asc_x = unsafe { &mut *core::ptr::addr_of_mut!(PL_ASC_X) };
    let pl_asc_y = unsafe { &mut *core::ptr::addr_of_mut!(PL_ASC_Y) };
    let bot_desc_x = unsafe { &mut *core::ptr::addr_of_mut!(BOT_DESC_X) };
    let bot_desc_y = unsafe { &mut *core::ptr::addr_of_mut!(BOT_DESC_Y) };
    let bot_asc_x = unsafe { &mut *core::ptr::addr_of_mut!(BOT_ASC_X) };
    let bot_asc_y = unsafe { &mut *core::ptr::addr_of_mut!(BOT_ASC_Y) };
    let bfs_queue = unsafe { &mut *core::ptr::addr_of_mut!(BFS_QUEUE) };
    let cached_sig = unsafe { &mut *core::ptr::addr_of_mut!(CACHED_WALL_SIG) };
    let cached_cols = unsafe { &mut *core::ptr::addr_of_mut!(CACHED_COLS) };
    let cached_rows = unsafe { &mut *core::ptr::addr_of_mut!(CACHED_ROWS) };
    let cached_pl_cell = unsafe { &mut *core::ptr::addr_of_mut!(CACHED_PL_CELL) };
    let cached_bot_cell = unsafe { &mut *core::ptr::addr_of_mut!(CACHED_BOT_CELL) };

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

    let wall_count = clamp((walls[0] as f64).round(), 0.0, MAX_WALLS as f64) as usize;
    for i in 0..wall_count {
        let src = 1 + i * 4;
        let dst = i * 4;
        let rx0 = walls[src] as f64;
        let ry0 = walls[src + 1] as f64;
        wall_rects[dst] = rx0;
        wall_rects[dst + 1] = ry0;
        wall_rects[dst + 2] = rx0 + (walls[src + 2] as f64);
        wall_rects[dst + 3] = ry0 + (walls[src + 3] as f64);
    }

    if wall_count > 0 {
        ensure_static_grid(
            arena_w,
            arena_h,
            wall_margin,
            wall_rects,
            wall_count,
            grid_blocked,
            grid_clearance,
            grid_openness,
            grid_wall_mask_near,
            grid_wall_mask_54,
            grid_open_dir_x,
            grid_open_dir_y,
            cached_sig,
            cached_cols,
            cached_rows,
            cached_pl_cell,
            cached_bot_cell,
        );
        build_bfs_field(
            pl_x0,
            pl_y0,
            *cached_cols,
            *cached_rows,
            grid_blocked,
            pl_field,
            pl_desc_x,
            pl_asc_x,
            bfs_queue,
            cached_pl_cell,
        );
        build_bfs_field(
            bot_x0,
            bot_y0,
            *cached_cols,
            *cached_rows,
            grid_blocked,
            bot_field,
            bot_desc_x,
            bot_asc_x,
            bfs_queue,
            cached_bot_cell,
        );
    }

    let cols = *cached_cols;
    let rows = *cached_rows;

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
    let drag = 2.35_f64;
    let bot_cap = 420.0 * (0.22 + 0.78 * bot_limb) * (1.0 - 0.38 * bot_poison);
    let pl_cap = 420.0 * (0.22 + 0.78 * pl_limb) * (1.0 - 0.38 * pl_poison);
    let bot_accel = 430.0 * (0.35 + 0.65 * bot_limb) * (1.0 - 0.35 * bot_poison);
    let pl_accel = 430.0 * (0.35 + 0.65 * pl_limb) * (1.0 - 0.35 * pl_poison);
    let center_x = arena_w * 0.5;
    let center_y = arena_h * 0.5;
    let flank_sign = if pl_skew >= 0.0 { -1.0 } else { 1.0 };
    let start_path_steps = sample_field_steps(bot_x0, bot_y0, pl_field, wall_count, cols, rows, grid_blocked);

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
            let mut los_ctrl_acc = 0.0_f64;
            let mut escape_routes_acc = 0.0_f64;
            let mut route_pressure_acc = 0.0_f64;

            let mut step_los = has_los_walls(bx, by, px, py, wall_rects, wall_count, 2.0);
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
                    0 => {
                        let nav_dir = if !step_los && wall_count > 0 {
                            field_direction_cached(
                                bx, by, cols, rows, grid_blocked, grid_openness, pl_field, pl_desc_x, pl_desc_y, -1,
                            )
                        } else {
                            None
                        };
                        if let Some((gx, gy)) = nav_dir {
                            (gx, gy, 1.0)
                        } else {
                            let lead = clamp(dist / 560.0, 0.03, 0.14);
                            let tx = px + pvx * lead * 0.68 - bx;
                            let ty = py + pvy * lead * 0.68 - by;
                            let tl = len2(tx, ty);
                            if tl > 1e-4 {
                                (tx / tl, ty / tl, if dist > 78.0 { 1.0 } else { 0.68 })
                            } else {
                                (dir_x, dir_y, 0.72)
                            }
                        }
                    }
                    1 => {
                        let c1x = bx + (perp_x + dir_x * 0.2) * 84.0;
                        let c1y = by + (perp_y + dir_y * 0.2) * 84.0;
                        let c2x = bx + (-perp_x + dir_x * 0.2) * 84.0;
                        let c2y = by + (-perp_y + dir_y * 0.2) * 84.0;
                        let w1 = obstacle_clearance(c1x, c1y, arena_w, arena_h, wall_margin, wall_rects, wall_count)
                            + sample_grid_openness(c1x, c1y, wall_count, cols, rows, grid_blocked, grid_openness) * 32.0
                            + if !has_los_walls(c1x, c1y, px, py, wall_rects, wall_count, 2.0) { 16.0 } else { 0.0 };
                        let w2 = obstacle_clearance(c2x, c2y, arena_w, arena_h, wall_margin, wall_rects, wall_count)
                            + sample_grid_openness(c2x, c2y, wall_count, cols, rows, grid_blocked, grid_openness) * 32.0
                            + if !has_los_walls(c2x, c2y, px, py, wall_rects, wall_count, 2.0) { 16.0 } else { 0.0 };
                        let side = if w1 >= w2 { 1.0 } else { -1.0 };
                        let vx = perp_x * side + dir_x * (0.16 + jitter_a * 0.25);
                        let vy = perp_y * side + dir_y * (0.16 + jitter_a * 0.25);
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.96)
                    }
                    2 => {
                        let nav_dir = if !step_los && wall_count > 0 {
                            field_direction_cached(
                                bx, by, cols, rows, grid_blocked, grid_openness, pl_field, pl_desc_x, pl_desc_y, -1,
                            )
                        } else {
                            None
                        };
                        if let Some((gx, gy)) = nav_dir {
                            (gx, gy, 1.0)
                        } else {
                            let rot_x = -dir_x * cos_flank + dir_y * sin_flank;
                            let rot_y = -dir_y * cos_flank - dir_x * sin_flank;
                            let tx = px + pvx * 0.16 + rot_x * 72.0 - bx;
                            let ty = py + pvy * 0.16 + rot_y * 72.0 - by;
                            let tl = len2(tx, ty);
                            if tl > 1e-4 {
                                (tx / tl, ty / tl, 1.0)
                            } else {
                                (dir_x, dir_y, 0.8)
                            }
                        }
                    }
                    3 => {
                        let nav_dir = if wall_count > 0 {
                            field_direction_cached(
                                bx, by, cols, rows, grid_blocked, grid_openness, pl_field, pl_asc_x, pl_asc_y, 1,
                            )
                        } else {
                            None
                        };
                        if let Some((gx, gy)) = nav_dir {
                            (gx, gy, 0.94)
                        } else {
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
                    }
                    4 => {
                        let desired_r = if bot_venom { 96.0 } else { 120.0 };
                        let radial_err = clamp((dist - desired_r) / 60.0, -0.7, 0.7);
                        let vx = perp_x * orbit_sign + dir_x * radial_err;
                        let vy = perp_y * orbit_sign + dir_y * radial_err;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.86)
                    }
                    5 => {
                        let flip = if step < horizon / 2 { -orbit_sign } else { orbit_sign };
                        let vx = perp_x * flip + dir_x * 0.12;
                        let vy = perp_y * flip + dir_y * 0.12;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.94)
                    }
                    6 => {
                        let radial_err = clamp((dist - 146.0) / 55.0, -0.75, 0.75);
                        let vx = dir_x * radial_err + perp_x * orbit_sign * 0.38;
                        let vy = dir_y * radial_err + perp_y * orbit_sign * 0.38;
                        let vl = len2(vx, vy);
                        (vx / vl, vy / vl, 0.78)
                    }
                    7 => {
                        let nav_dir = if wall_count > 0 {
                            field_direction_cached(
                                bx, by, cols, rows, grid_blocked, grid_openness, pl_field, grid_open_dir_x, grid_open_dir_y, 0,
                            )
                        } else {
                            None
                        };
                        if let Some((gx, gy)) = nav_dir {
                            (gx, gy, 0.94)
                        } else {
                            let cx = center_x - bx;
                            let cy = center_y - by;
                            let cl = len2(cx, cy);
                            if cl > 1e-4 { (cx / cl, cy / cl, 0.94) } else { (perp_x, perp_y, 0.5) }
                        }
                    }
                    _ => (0.0, 0.0, 0.0),
                };

                if step == 0 && b_drive > 0.1 {
                    angle_acc_x += b_des_x;
                    angle_acc_y += b_des_y;
                }

                let (p_des_x, p_des_y, p_drive) = match p_mode {
                    0 | 5 => {
                        if !step_los && wall_count > 0 {
                            if let Some((gx, gy)) = field_direction_cached(
                                px, py, cols, rows, grid_blocked, grid_openness, bot_field, bot_desc_x, bot_desc_y, -1,
                            ) {
                                (gx, gy, 0.96)
                            } else {
                                (-dir_x + perp_x * jitter_a * 0.25, -dir_y + perp_y * jitter_a * 0.25, if dist > 68.0 { 0.96 } else { 0.65 })
                            }
                        } else {
                            (-dir_x + perp_x * jitter_a * 0.25, -dir_y + perp_y * jitter_a * 0.25, if dist > 68.0 { 0.96 } else { 0.65 })
                        }
                    }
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
                        if wall_count > 0 {
                            if let Some((gx, gy)) = field_direction_cached(
                                px, py, cols, rows, grid_blocked, grid_openness, bot_field, bot_asc_x, bot_asc_y, 1,
                            ) {
                                (gx, gy, 0.90)
                            } else {
                                let vx = dir_x + (center_x - px) * 0.005;
                                let vy = dir_y + (center_y - py) * 0.005;
                                let vl = len2(vx, vy);
                                (vx / vl, vy / vl, 0.90)
                            }
                        } else {
                            let vx = dir_x + (center_x - px) * 0.005;
                            let vy = dir_y + (center_y - py) * 0.005;
                            let vl = len2(vx, vy);
                            (vx / vl, vy / vl, 0.90)
                        }
                    }
                    _ => {
                        let radial_err = clamp((dist - 146.0) / 60.0, -0.6, 0.6);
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
                let (nbx, nby, nbvx, nbvy) = resolve_move_with_walls(
                    bx, by, bvx, bvy, arena_w, arena_h, wall_margin, wall_rects, wall_count, cols, rows, grid_wall_mask_near,
                );
                bx = nbx;
                by = nby;
                bvx = nbvx;
                bvy = nbvy;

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
                let (npx, npy, npvx, npvy) = resolve_move_with_walls(
                    px, py, pvx, pvy, arena_w, arena_h, wall_margin, wall_rects, wall_count, cols, rows, grid_wall_mask_near,
                );
                px = npx;
                py = npy;
                pvx = npvx;
                pvy = npvy;

                let sdx = px - bx;
                let sdy = py - by;
                let sdist = len2(sdx, sdy);
                if sdist < 27.0 && sdist > 1e-4 {
                    let snx = sdx / sdist;
                    let sny = sdy / sdist;
                    let push = (27.0 - sdist) * 0.5;
                    bx -= snx * push;
                    by -= sny * push;
                    px += snx * push;
                    py += sny * push;
                }

                b_cd = if b_cd > dt { b_cd - dt } else { 0.0 };
                p_cd = if p_cd > dt { p_cd - dt } else { 0.0 };

                let ndx = px - bx;
                let ndy = py - by;
                let ndist = len2(ndx, ndy);
                let post_los = has_los_walls(bx, by, px, py, wall_rects, wall_count, 2.0);
                step_los = post_los;

                if post_los && (tactic == 0 || tactic == 2) && b_cd <= 0.0 && ndist <= 136.0 {
                    let p_lat = (pvx * (-dy * inv_d) + pvy * (dx * inv_d)).abs();
                    let hit_prob = clamp(
                        0.82 - (ndist / 270.0) - (p_lat / 460.0) + (if pl_phase == 4 { 0.25 } else { 0.0 }),
                        0.15,
                        0.96,
                    );
                    let dmg = (0.14 + if bot_venom { 0.05 } else { 0.0 }) * hit_prob;
                    bot_hits += dmg;
                    pv = clamp(pv - dmg, 0.0, 1.0);
                    b_cd = 0.54;
                }

                if post_los
                    && (p_mode == 0 || p_mode == 5 || pl_phase == 2 || pl_phase == 3)
                    && p_cd <= 0.0
                    && ndist <= 132.0
                {
                    let b_lat = (bvx * perp_x + bvy * perp_y).abs();
                    let p_hit_prob = clamp(0.76 - (ndist / 270.0) - (b_lat / 400.0), 0.12, 0.92);
                    let p_dmg = (0.13 + if pl_venom { 0.05 } else { 0.0 }) * p_hit_prob;
                    pl_hits += p_dmg;
                    bv = clamp(bv - p_dmg, 0.0, 1.0);
                    p_cd = 0.60;
                }

                let p_wall = obstacle_clearance_capped(
                    px, py, arena_w, arena_h, wall_margin, wall_rects, wall_count, cols, rows, grid_wall_mask_54, 54.0,
                );
                let b_wall = obstacle_clearance_capped(
                    bx, by, arena_w, arena_h, wall_margin, wall_rects, wall_count, cols, rows, grid_wall_mask_54, 46.0,
                );
                wall_acc += clamp(1.0 - p_wall / 54.0, 0.0, 1.0) - clamp(1.0 - b_wall / 46.0, 0.0, 1.0);

                let sin_rel = if ndist > 1e-4 { -ndy / ndist } else { 0.0 };
                let flank_align = (sin_rel * flank_sign).max(0.0);
                flank_acc += flank_align * pl_skew.abs();

                let ideal_d = if bot_venom { 98.0 } else { 114.0 };
                let sticky_pen = if ndist < 44.0 { (44.0 - ndist) / 44.0 * 0.45 } else { 0.0 };
                spacing_acc += clamp(1.0 - (ndist - ideal_d).abs() / 132.0 - sticky_pen, -0.4, 1.0);

                if post_los && pl_phase == 4 && (tactic == 0 || tactic == 2) {
                    rec_punish_acc += 1.0;
                }

                let want_cover = b_cd > 0.15 || bv < 0.42 || bot_poison > 0.1 || (pl_venom && !bot_venom);
                if wall_count > 0 {
                    los_ctrl_acc += if want_cover {
                        if post_los { -0.45 } else { 0.75 }
                    } else if post_los && ndist <= 160.0 {
                        0.55
                    } else {
                        0.0
                    };
                }

                let b_open = sample_grid_openness(bx, by, wall_count, cols, rows, grid_blocked, grid_openness);
                let p_open = sample_grid_openness(px, py, wall_count, cols, rows, grid_blocked, grid_openness);
                escape_routes_acc += b_open - 0.52;
                if wall_count > 0 && ndist < 195.0 {
                    route_pressure_acc += (1.0 - p_open) * (1.0 - ndist / 210.0) - (1.0 - b_open) * 0.35;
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

            let los_control = los_ctrl_acc * inv_h;
            let escape_routes = escape_routes_acc * inv_h;
            let route_pressure = route_pressure_acc * inv_h;
            let end_path_steps = sample_field_steps(bx, by, pl_field, wall_count, cols, rows, grid_blocked);
            let corridor_intercept = if wall_count > 0 && (tactic == 0 || tactic == 2 || tactic == 5) {
                clamp((start_path_steps - end_path_steps) / 8.0, -0.5, 1.0)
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
                - w[11] * repeat_penalty
                + w[12] * los_control
                + w[13] * escape_routes
                + w[14] * route_pressure
                + w[15] * corridor_intercept;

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
