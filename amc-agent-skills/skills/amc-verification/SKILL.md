---
name: amc-verification
description: "Review, test and debug AMC changes with reproducible regression evidence, source-aware checks and honest reporting."
---


# Verification and regression
Inspect `package.json`, lockfile and relevant tests. Baseline commands: `npm run lint` (tsc --noEmit), `npm test` (tsx + node:test), `npm run build` (Vite). Use the actual checkout's package manager/lockfile and avoid lockfile churn. If deps cannot install or command fails, capture exact blocker. Never report tests as passed from code reading.

1. Reproduce issue or define executable acceptance case; note pre-existing failures. Locate root cause before broad edits.
2. Use focused tests via installed `tsx --test <path>` (e.g. `npx --no-install tsx --test src/games/07-super-jump/physics.test.ts` when available); use node:assert/strict and node:test style. Add regression tests with deterministic seeds and controlled timers as needed.
3. Check applicable boundary contracts: registry ID and mode, game engine/view bridge, timing/input, save schema, layout, mobile browser. Test failure paths, not just happy path. Do not delete assertions or weaken security to obtain green output.
4. Run lint/test/build where feasible, and smoke test catalog -> game -> reset -> exit -> restore. For UI use real browser/device if available; screenshots are evidence of appearance, not complete behavioral verification. Keep user saves and credentials out of fixtures/logs.
5. Review diff for unrelated changes, new deps, leaked secrets, generated files and concurrency hazards. Do not stage or publish without permission.

## Report
Task, skills used, change summary, exact commands/results, manual checks, untested paths and residual risk. Classify each as passed, failed, or not run with reason.
