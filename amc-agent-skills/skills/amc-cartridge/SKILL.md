---
name: amc-cartridge
description: "Add or modify bundled AMC cartridges, game definitions, registry discovery, and engine or view adapters."
---


# Cartridge integration
Read `src/types/amc.ts`, `src/games/registry.ts`, and a comparable existing cartridge. Registry uses eager `import.meta.glob('./*/index.{ts,tsx}')`, checks the default export and sorts by order then id. There is no user ROM or executable cartridge loader in this snapshot.

## Procedure
1. Pick a unique stable ID, appropriate order, valid `ConsoleModelId`, supported `playerModes`, accessible vector `Icon`, `acceptsSave`, and `createEngine`. Validate ID against `isGameId` in `saveSecurity.ts`.
2. Place entry under `src/games/<directory>/index.tsx` (or `.ts` if no JSX). Export the definition as default. Avoid editing the catalog merely to register a game.
3. Implement the `AmcGameEngine` methods: `update(dt,input)`, `renderMain(ctx,width,height)`, optional `renderTopHud` and pointer handlers, `serialize`, `deserialize`, `reset`, `getStatus`. For `TouchView`/`DeckView`, honor the bridge ref and host-provided props; `createEngine` remains required even if a stub is used.
4. Choose suitable existing shell; do not invent button IDs. Read `amc-input-layout` if changing controls. Read `amc-memory` when creating/changing any payload.
5. Keep game-specific simulation, view/rendering and assets local; extract shared code only with evidence of duplication and stable semantics.

## Acceptance
Registry discovers exactly one definition for the ID; appropriate players can launch, pause where applicable, resume, reset, exit; save validator accepts the game's own serialization and rejects invalid payloads. Test a fresh session and restored session; preserve other cartridges. Existing registry only checks basic shape, so do not mistake it for exhaustive validation.
