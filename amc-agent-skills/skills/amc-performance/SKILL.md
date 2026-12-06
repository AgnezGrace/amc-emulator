---
name: amc-performance
description: "Optimize low-end mobile performance, memory, CPU/GPU work and resource budgets with evidence and regression protection."
---


# Performance engineering
Start with a reproducible scenario and baseline: device/browser, resolution, DPR, game/state, elapsed time, input sequence, median and tail frame time, allocation/heap trend, load/bundle size as relevant. Distinguish simulation, draw, React, audio, storage and worker costs. 60 FPS implies ~16.67 ms per frame; not a guarantee or requirement for every device.

- Preserve host RAF, dt cap, ResizeObserver canvas sizing and DPR ceiling. Avoid layout reads per frame unless necessary; keep hot state out of React state when possible. Avoid redundant serialization, timer duplication, per-frame object churn and unnecessary rerendering. Verify cleanup on repeated game launches/exits.
- Bound enemy counts, particles, search nodes, collision checks, caches and queues. Use broadphase/partition only when measured scale justifies it. Pause unnecessary work on hidden or inactive views with safe recovery.
- Compare alternatives including procedural vs sprite/atlas, caching and worker offload. Avoid unconditional dependency additions, blanket lazy loading or WASM migration; eager registry imports definitions, not proof of all assets being eagerly decoded. Measure startup and memory after changes.
- Keep `amcAudio` shared; handle browser audio restrictions, mute and haptic absence. Avoid rapid repeated sound triggers and stale timers.

## Acceptance
Show baseline and after with same scenario, include correctness tests and limitations. If no browser or benchmark available, report static findings as hypotheses, not measured speedups.
