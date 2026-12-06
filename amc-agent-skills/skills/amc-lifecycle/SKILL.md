---
name: amc-lifecycle
description: "Maintain game lifecycle, fixed or variable timestep, input edges, pause, restart, and state bridge behavior."
---


# Game lifecycle
Read `src/App.tsx`, `src/components/ConsoleHost.tsx`, `src/types/amc.ts` and target adapter. App phases: splash, catalog, player-select, playing. `?autostart=1` enters catalog. Host loads game/layout checkpoints before mount; state carrier is engine or view bridge.

- Host RAF computes seconds from timestamps and clamps dt to [0, 0.05]. It drains queued `justPressed` into each frame, while `held` persists. It suspends engine updates while editing/exiting. Touch/Deck views own their lifecycle and must honor supplied props; inspect their current code.
- Cat Burglar and Aero Dash use fixed 60 Hz steps; Aero Dash caps accumulator at four steps and buffers input edges. Not every game uses fixed timestep. Preserve target model unless change is justified. Never create an extra host-level RAF for a normal canvas game.
- Buffer edges across substep boundaries, consume once; distinguish held from justPressed. Reset accumulators, pending edges, transient events and timers at the appropriate boundaries. Test quick taps on 120 Hz displays and large dt at 30 Hz; cap catch-up work and avoid spiral of death.
- Honor game-specific restart cooldown, scoring and high-score persistence. Distinguish paused/gameover/running states, and game reset from exiting the catalog. Stop listeners, timers, workers and observers on unmount. Ensure stale async work cannot update a replaced game.
- Preserve host snapshot-before-queue saves, confirmation on exit failure, and save scheduling; coordinate with `amc-memory`.

## Verify
Tests for pause, one edge exactly once, reset, save/restore, unmount and reentry. Existing reference: `src/games/07-super-jump/physics.test.ts` and `src/games/logic.test.ts`. Report browser-only checks separately from node tests.
