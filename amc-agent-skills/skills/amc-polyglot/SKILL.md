---
name: amc-polyglot
description: "Evaluate and integrate complementary languages or WebAssembly modules without breaking AMC browser contracts and build portability."
---


# Polyglot engineering
Current runtime baseline is React + TypeScript + Vite, browser Canvas/DOM and IndexedDB. No native Rust/C++/Lua/WASM toolchain is established by inspected package/config files. Existing chess worker-related paths are evidence of local worker integration only, not universal compute infrastructure.

- Language diversity is permitted as a proposed implementation strategy, not a mandate. Define the workload, candidate language/runtime, measured baseline, portable browser target, boundary ABI/types, serialization, error semantics and maintenance cost first.
- Rust/C++ may compile to WASM; keep a TS adapter matching `AmcGameEngine` or the narrower existing subsystem. Avoid synchronous initialization assumptions: registry currently expects synchronous `createEngine`; design preload/readiness and fallback explicitly if module is async. Keep JS/WASM crossings coarse, typed buffers bounded, ownership/lifetime clear, and test numerical parity.
- Lua needs a compatible runtime; Python normally belongs to tooling, offline experiments and tests. Native executable/server code cannot directly run in a mobile browser. Never introduce a backend, external AI calls, remote execution or online multiplayer by assumption.
- Add reproducible toolchain versions, build steps, dependency/license review, source and fallback strategy. Do not require user desktop installation. Verify Vite production build, hosting asset paths/CSP and target mobile browser compatibility. For workers, specify messages, cancellation and stale response handling.
- Keep save format independent of implementation language. Compare performance including startup, transfer, memory and size; retain simpler implementation if benefits are not demonstrated.

## Acceptance
Contract tests across language boundary, reproducible build, graceful failure, equivalent outputs and documented tradeoffs. Do not claim AMC already uses a proposed language.
