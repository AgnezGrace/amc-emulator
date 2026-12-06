---
name: amc-mathematics
description: "Design mathematically consistent physics, collisions, procedural motion, simulation and geometry in AMC games."
---


# Everything Is Math
Read the target engine/physics/types and existing tests before choosing an algorithm. Examples: Cat Burglar `engine.ts` and `amcFelineEngine.ts`; Serpent Grid `engine.ts`; Aero Dash (`07-super-jump`) `physics.ts`; Twin Paddle `engine.ts`.

1. State units, coordinate system, time step, bounds, signs, and invariants explicitly. Separate simulation state from visual interpolation and UI. Ensure the same input sequence under the same RNG seed is reproducible where gameplay requires it.
2. Pick the simplest correct model: semi-implicit integration, analytic trajectory, grid transitions or swept collision as appropriate. Do not blindly apply continuous physics to grid games. Bound velocity/acceleration/iteration counts, protect division and square roots, reject NaN/Infinity. Handle zero distances, corner contact, high speed tunneling, spawn overlap and screen resizing.
3. Keep hitboxes aligned with intended gameplay, not incidental sprite or pose shape. Cosmetic changes must not change game difficulty unless requested. Avoid tying speed to display refresh. Preserve target engine's timing policy and input semantics.
4. For motion systems, preserve continuity of joint poses, gait phase, foot contact and facing; use easing/interpolation for visuals without changing gameplay. Measure smoothness and latency, not just screenshots.
5. Use deterministic fixtures, boundary and symmetry checks, collision regression tests and varied dt sequences. For performance, benchmark hot paths; compare error and costs before introducing WASM or complex numeric libraries.

## Acceptance
Document formulas and assumptions, show invariant tests and representative edge cases. Do not claim physical realism or performance without evidence.
