# Neurophage White Labyrinth Rework — Validation Notes & Balancing Summary

Date: 2026-12-06  
Branch: `feat/neurophage-white-labyrinth`  
Arena Layout: `white-labyrinth-v1` (`src/games/10-neurophage/labyrinthLayout.json`)  
Planner Kernel: CORTEX Apex ABI v2 (`native/cortex-wasm/src/lib.rs`, `src/core/cortexPlannerTs.ts`, `tools/cortex-selfplay/train_weights.py`)

---

## 1. Arena Redesign — White Labyrinth

- **Single source of truth**: `src/games/10-neurophage/labyrinthLayout.json` (imported by TypeScript runtime and loaded directly by the Python self-play trainer).
- **Geometry**: 13 internal rectangular monolith walls (12u thick, 180° rotational symmetry around arena center `(180, 320)`) plus outer containment perimeter (`360 × 640`, `wallMargin = 12`).
- **Tactical topology**:
  - Central monolith `(144, 304, 72, 32)` splits direct center rushes into left/right flank corridors and ambush corners.
  - Symmetric wing chambers, corner alcoves (dead-end risk traps), flanking channels, and choke crossings.
  - **100% reachability verified** across all free nav-grid cells (`20u` cell size, `18 × 32` grid) and both symmetric spawns `(180, 486)` and `(180, 154)`.
- **Navigation & physics integration** (`src/games/10-neurophage/labyrinth.ts`):
  - Circle-vs-AABB wall collision with smooth tangential sliding and wall restitution (`0.32`).
  - Line-of-sight (LOS) segment-vs-AABB raycasting (`hasLineOfSight` & `raycastWalls`) gates strikes and clamps strike tips against walls (no attacking through solid cover).
  - Precomputed nav grid with clearance, `5 × 5` openness map (distinguishing open junctions from narrow dead-ends), BFS distance fields, and LOS-smoothed waypoint pathing.
  - Wall taps project cleanly onto the nearest free navigable floor point (`projectToFreePoint`).
- **Test compatibility**: `createNeurophageWorld` defaults to `layout: 'labyrinth'` and supports `layout: 'open'` for isolated physics/locomotion regression tests.

---

## 2. Organism Color Identity & Mobile Performance

- **Environment**: Bright studio-white floor (`#FFFFFF` → `#EDF1F6`) with crisp matte-white raised monolith walls, directional floor drop-shadows, and cool-slate structural edge strokes (`rgba(15, 23, 42, 0.24)`).
- **Player organism**: Pure/near-white organic tissue (`#FFFFFF` / `#F7F9FC` / `#D8E0EB`), subtle cool-slate shading, dark graphite outline (`rgba(15, 23, 42, 0.88)`), and arterial crimson core/veins for unambiguous separation against the white floor.
- **Enemy organism**: Deep solid obsidian black (`#07080B` / `#020204`) with dark crimson visceral pulse (`rgba(166, 20, 38, 0.76)`), immediately threatening and readable at high motion speeds.
- **Mobile rendering budget**:
  - Labyrinth walls are batched into **3 lightweight draw calls** and cached to an offscreen `2×` canvas when DOM is present.
  - Zero `shadowBlur` or CSS/Canvas filters; renderer stays well within the `< 160` draw calls/frame budget and preserves non-mechanical asymmetric organic anatomy.

---

## 3. Movement Speed & Tactical Combat Rebalance

| Parameter / Metric | Previous (Open Arena) | New (White Labyrinth) | Purpose |
|---|---:|---:|---|
| `maxSpeed` | `335` | `420` (+25.4%) | Sharper tap responsiveness & burst ceilings |
| `limbBasePullForce` | `268` | `395` (+47.4%) | Faster acceleration out of tap changes |
| `linearViscousDrag` / `quadraticViscousDrag` | `2.02` / `0.0048` | `2.35` / `0.0034` | Crisp deceleration without slippery overshoot |
| `maxAngularSpeed` | `10.4` | `13.5` (+29.8%) | Faster orientation around maze corners |
| `limbStepMinDuration` / `MaxDuration` | `0.058s` / `0.098s` | `0.046s` / `0.082s` | Tighter tetrapod gait cadence at higher tempo |
| `arrivalStopRadius` / `SlowRadius` | `10` / `48` | `9` / `42` | Snappier precision stops on tapped destinations |
| Body separation `minDist` padding | `+0` | `+7.5` | Reduces body-gluing face-to-face sticking |
| Separation impulse | `0.55×` closing | `1.12×` closing `+ 28` (+ overlap repel) | Clean elastic rebound after contact |
| Lunge `knockback` / `recoveryDuration` | `135` / `0.32s` | `175` / `0.38s` | Forces spacing reset & punishes whiffed lunges |
| Pierce `maxTriggerDistance` / `reach` | `122` / `126` | `126` / `130` | Rewards mid-range corridor spacing over hugging |
| Tendril `maxTriggerDistance` / `reach` | `158` / `162` | `162` / `168` | Enhances flanking poke & corner punish reach |
| `botIdealCombatDistance` | `96` | `112` | Shifts bot spacing preference out of body-stick range |
| `botDecisionInterval` | `0.10s` | `0.08s` | Keeps tactical reactions crisp at elevated tempo (while preserving human-like reaction delays `0.07s–0.145s`) |

### Measured Locomotion Telemetry (`scratch/measure_movement.ts`)
- **Open dash**: sustained top crawl `286.1 u/s`, `100u` in `0.48s`, `200u` in `0.80s`, full settle in `0.98s` with `7.95u` overshoot.
- **180° reversal from full speed**: stops northward velocity in `0.25s`, reaches `150 u/s` southward in `0.50s`, max forward slip `28.9u`.
- **Full labyrinth traversal (`(180, 486) → (180, 154)`)**: navigates around central monolith & corridor walls in `2.05s`, arriving within `0.27u`.

---

## 4. CORTEX Compatibility Review & ABI v2 Upgrade

All CORTEX subsystems were audited and updated for the White Labyrinth:

- **`src/core/cortex.ts`**: Dual-timescale memory, 2-gram transition predictor, regret minimization, and cross-game transfer remain valid and benefit from maze-aware context cues (`cover` band added when LOS is blocked; `MAX_CUES = 32` respected).
- **`src/games/10-neurophage/intelligence.ts`**:
  - Evaluates `hasLineOfSight`, local `openness`, and `playerTrapped` (low-openness dead-end pressure).
  - Gates `attackOpportunity` by LOS and routes `close_in`, `retreat`, `evade_lateral`, `trade_position`, and `bait` through maze-aware BFS waypoints, junction selection (`findMazeJunctionPoint`), and escape scoring (`findMazeEscapePoint`).
  - Packs labyrinth walls into the zero-GC `WALLS_BUF` passed to the planner kernel.
- **`src/core/cortexPlanner.ts`, `src/core/cortexPlannerTs.ts`, `native/cortex-wasm/src/lib.rs`**:
  - Upgraded to **ABI v2**: added `WALLS` flat `Float32Array` buffer (`1 + 32 × 4`), `get_walls_ptr` export, and expanded `WEIGHTS` from `12` → `16` terms:
    - `[12] wLosControl` — cover-seeking when recovering/poisoned/low HP, LOS acquisition when hunting.
    - `[13] wEscapeRoutes` — preference for high-openness junctions with multiple exits.
    - `[14] wRoutePressure` — cornering and pressuring the player inside low-openness dead-ends/chokepoints.
    - `[15] wCorridorIntercept` — reducing BFS path distance through corridors to cut off fleeing prey.
  - Updated rollout physics constants (`maxSpeed = 420`, `accel = 430`, `drag = 2.35`, wall sliding, LOS-gated strikes, anti-sticking penalty `< 44u`).
  - Added per-cell 32-bit wall spatial bitmasks (`GRID_WALL_MASK_NEAR`, `GRID_WALL_MASK_54`) and lazy per-cell BFS direction memoization in Rust/WASM for bit-exact acceleration.
- **Numerical parity & mobile latency benchmarks** (`src/core/cortex.test.ts` at Threat 1.0 = `24 × 16 × 9` rollouts in White Labyrinth):
  - Rust/WASM vs TypeScript max score delta across 30 open + maze cases: **`0.000000`** (`< 1e-4` required).
  - Rust/WASM mean latency: **`1.233 ms`** (budget `< 2.0 ms`, `55,116` bytes `.wasm`).
  - TypeScript fallback mean latency: **`2.842 ms`** (budget `< 4.0 ms`).

---

## 5. CORTEX Retraining & Held-Out Tournament Validation

### Historical Champion Archival
- Original open-arena production weights archived untouched at:  
  `tools/cortex-selfplay/champions/champion-v1-20261206-open-arena.json`

### Retraining Runs (White Labyrinth Simulator — `tools/cortex-selfplay/train_weights.py`)
1. **Candidate A (`candidate-v2-20261206-labyrinth.json`)**:
   - Trained from `BASELINE_WEIGHTS_V2` against 7 White Labyrinth archetypes (`22` generations, `4,900` bouts, randomized symmetric spawns).
   - Held-out archetypes: `90.0%` win rate (`+1.4533` fitness), `96.7%` unfamiliar win rate.
   - Weakness found by validation: dropped `wTempoPressure` to `0.181`, resulting in lower vitality-margin fitness (`+1.4533` vs `+1.5546`) and poor head-to-head play against aggressive CORTEX opponents.
2. **Candidate B (`candidate-v2-20261206-hybrid.json`)**:
   - Fixed a simultaneous-strike ordering asymmetry discovered in `simulate_head_to_head` (verified via symmetric mirror check `9W–1D–10L`), then trained with **hybrid self-play + champion sparring** (`60%` 7 labyrinth archetypes + `40%` side-swapped head-to-head sparring against `champion_v1_padded` and current elite; `18` generations, `4,686` bouts).
   - Learned active labyrinth weights (`wLosControl = 0.196`, `wEscapeRoutes = 0.383`, `wRoutePressure = 0.708`, `wCorridorIntercept = 0.337`) while preserving high tempo (`wTempoPressure = 0.979`, `wStrikeWindow = 1.866`, `wRecoveryPunish = 1.438`).

### Held-Out Tournament Results (10 Unseen Seeds: `9001..9043`, 100 Archetype Bouts + 60 Head-to-Head Duels)

Report: `tools/cortex-selfplay/candidates/tournament-v2-20261206-hybrid-report.json`

| Model | Known Archetypes (70 bouts) | Unfamiliar Archetypes (30 bouts) | Combined (100 bouts) | H2H vs `candidate_v2_hybrid` (20 bouts, swapped) |
|---|---:|---:|---:|---:|
| **`candidate_v2_hybrid`** | `+1.3897` / **88.6% W** / 10.0% L | **`+1.6962`** / **96.7% W** / 3.3% L | `+1.4817` / **91.0% W** / 8.0% L | — |
| **`champion_v1_padded`** *(v2 kernel, archived v1 weights + 0 maze weights)* | **`+1.5777`** / 87.1% W / **2.9% L** | `+1.5008` / 86.7% W / 6.7% L | **`+1.5546`** / 87.0% W / **4.0% L** | **12W–0D–8L** (`+0.5084` for champ) |
| `champion_v1_legacy` *(v1 maze-blind kernel)* | `+1.4253` / 84.3% W / 11.4% L | `+1.8144` / 96.7% W / 0.0% L | `+1.5420` / 88.0% W / 8.0% L | **12W–0D–8L** (`+0.3055` for champ) |
| `baseline_v2` *(hand-tuned 16 weights)* | `+0.8059` / 74.3% W / 11.4% L | `+0.9985` / 83.3% W / 10.0% L | `+0.8637` / 77.0% W / 11.0% L | 6W–2D–12L (**`-0.5070`**, candidate won) |

#### Notable Per-Archetype Findings
- `candidate_v2_hybrid` achieved the **highest combined win rate (`91.0%`)** and substantially outperformed `champion_v1_padded` against deceptive and maze-specialist opponents:
  - `unfamiliar_chokepoint_guardian`: **`+1.9192` (100% W)** vs `champion_v1_padded` `+1.1004` (70% W, 20% L).
  - `habit_switching_flanker`: **`+1.5425` (90% W, 0% L)** vs `champion_v1_padded` `+1.0517` (70% W).
  - `unfamiliar_maze_marathon_kiter`: **`+1.8382` (100% W)** vs `champion_v1_padded` `+1.6725` (90% W).
- However, `champion_v1_padded` (benefiting directly from the new maze-aware ABI v2 rollout physics) retained higher combined mean fitness (`+1.5546` vs `+1.4817`), half the loss rate (`4.0%` vs `8.0%`), and a `12–8` head-to-head edge over `candidate_v2_hybrid`.

### Promotion Gate Decision
- **Decision**: **Do NOT auto-promote** `candidate-v2-20261206-hybrid.json` to production yet, because it did not beat `champion_v1_padded` on both combined fitness and direct head-to-head (`8–12`).
- **Active production weights**: `src/core/cortexTrainedWeights.json` and `DEFAULT_TRAINED_WEIGHTS` in `src/core/cortexPlannerTs.ts` retain the validated `champion_v1_padded` vector (ABI v2 schema, `16` weights, held-out fitness `+1.5546` vs baseline `+0.8637`), while running on the upgraded maze-aware ABI v2 WASM/TS kernel.
- **Staged candidates**: Both retrained candidates and their full held-out tournament JSON reports are preserved under `tools/cortex-selfplay/candidates/` for inspection or optional manual promotion if higher unfamiliar-opponent win rate (`96.7%` vs `86.7%`) is prioritized over vitality-margin fitness and H2H dominance.

---

## 6. White Labyrinth v2 Update — Intricate Thick/Tall Walls, Compact Organisms & Pure White AMC UI

- **Intricate Thick-Walled Labyrinth (`white-labyrinth-v2`)**:
  - Expanded from 13 walls (`12u` thick) to **31 merged monolith segments (`16u` thick)** on a `6 × 10` corridor grid (`40u` clear corridor width, `16u` nav cell size), featuring **12 tactical junctions**, **10 dead-end alcoves**, exact 180° rotational symmetry around `(180, 320)`, and **100% reachability** across all 60 maze cells and 456 free nav cells.
  - Symmetric spawns moved to `(180, 530)` (player) and `(180, 110)` (enemy), each with `22.0u` wall clearance.
- **Taller 2.5D Wall Elevation & Layering (`src/games/10-neurophage/renderer.ts`)**:
  - Split labyrinth rendering into two cached offscreen passes: floor + elongated cast drop-shadows (`+4.5, +7.5`) drawn below organisms, and elevated `9u`-tall monoliths (matte `#D9E1EC` south facades + fused seamless `#FFFFFF` top slabs) drawn above organisms.
- **Smaller Organisms & Zero Leg-Over-Wall Clipping**:
  - Scaled `bodyRadius` from `9.8` → **`6.8`**, `limbBaseReach` from `78` → **`44`**, proportional attack triggers/reaches (`lunge 58/62`, `pierce 98/102`, `tendril 126/130`), and corridor-calibrated tactical distances in `intelligence.ts`, `lib.rs`, `cortexPlannerTs.ts`, and `train_weights.py`.
  - Added `clampPointAlongWallRayInto()` in `labyrinth.ts` and enforced it across spawn limb placement, foot targets, idle probes, stepping arcs, anchored feet, coiling tips, `midWorld`, and `whipWorld`. Verified across 360 full-traversal ticks in `neurophage.test.ts` Test 20 that no limb segment crosses any wall.
- **WASM/TS Performance on 31-Wall Labyrinth v2** (Threat 1.0 = `24 × 16 × 9`):
  - Rust/WASM mean latency: **`1.545 ms`** (`< 2.0 ms` budget); TypeScript fallback: **`2.937 ms`** (`< 4.0 ms` budget); bit-exact parity **`maxDiff = 0`**.
- **Pure White Apple-Clean AMC Settings UI & Secret CORTEX**:
  - Replaced the dark slate overlay in `NeurophageTouchView.tsx` with a native pure-white `<dialog closedby="any">` using Apple inset grouped rows (`Sound` + `Restart Duel`) and crisp high-contrast `Resume` button, audited to `0` issues with `@gessobuild/anti-slop`.
  - Removed the visible CORTEX status pill, Adaptive AI toggle, and Reset AI Memory button so CORTEX runs silently in the background with persistent IndexedDB learning.

