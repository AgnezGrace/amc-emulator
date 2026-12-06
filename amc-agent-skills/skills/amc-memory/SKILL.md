---
name: amc-memory
description: "Maintain AMC save envelopes, IndexedDB checkpoints, import/export, recovery, validation and backwards compatibility."
---


# Portable memory and data integrity
Read `src/types/amc.ts`, `src/core/saveSecurity.ts`, `src/core/saveFields.ts`, `src/core/memoryStore.ts`, `src/components/CatalogView.tsx`, host and affected game validator.

## Current contract
- Accept legacy `AMC_SAVE_V1` single-game cards; export `AMC_MEMORY_V2` with games/layouts and timestamp/checksum. Catalog downloads `AMC_SAVE.amc`. Limit 512 KiB UTF-8 JSON. Preserve exact canonical serialization and checksum compatibility. Public checksum detects corruption, not authenticity, encryption, DRM or signatures.
- IndexedDB `amc-memory` has `slots` and `damaged` stores. Game slots use `amc:autosave:v1:<id>`, layout slots use `amc:layout:v1:<model>`. Legacy localStorage remains intact. Preserve last valid copy, recovery and compare-and-write revision conflict detection. Transaction success means completion, not merely a successful put.
- Import validates entire card and installed cartridge payloads before commit, asks before replacement, preserves omitted slots and retains damaged records where applicable. Retired `block-stack` slot is intentionally supported. Legacy model aliases matter (Kasir Ceria formerly touch-direct).
- Host snapshots mutable state using structuredClone before queued saves; autosave about every 3s, on hidden/pagehide and before exit. Browser shutdown can lose uncommitted progress. Temporary play without saves requires user choice.

## Change procedure
Validate unknown JSON with bounds and strict allowed schema; reject dangerous keys/unsafe text, non-finite numbers, unsupported versions and unknown game IDs. Never execute imported data. Coordinate acceptsSave, serialize, deserialize and migration. Do not silently drop old fields or loosen validation to make tests pass. No real user saves in tests; use fixtures/fake-indexeddb. Preserve existing conflict/recovery UI.

## Verify
V1/V2 round trips; invalid extension/size/checksum/schema/unknown ID; corrupted current + valid previous; legacy migration; atomic multi-slot failure; canceled overwrite; cross-tab conflict; quota/storage failure; unchanged omitted slots; every cartridge's own payload. Inspect `src/core/saveSecurity.test.ts` and `memoryStore.test.ts`. GAME.amc licensing/Forge is not verified current implementation; design separately only on explicit request.
