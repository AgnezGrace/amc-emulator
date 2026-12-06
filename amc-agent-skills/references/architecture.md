# AMC architecture snapshot

Baseline: [`5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6`](https://github.com/AgnezGrace/amc-emulator/commit/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6), inspected 2026-12-06 Asia/Jakarta. This is an evidence-backed snapshot, not a complete audit of every implementation file. Read current checkout before changes.

## Verified core
- React 19, TypeScript strict ES2022/ESNext, Vite and Tailwind; `package.json` declares chess.js, lucide-react, fake-indexeddb and tsx. Versions are declarations, not verified installations.
- `src/App.tsx`: splash -> catalog -> optional player-select -> playing via ConsoleHost; `?autostart=1` skips splash. `src/main.tsx` React root. Registry eager discovers default exports under `src/games/*/index.{ts,tsx}`.
- `src/types/amc.ts` owns `AmcGameDefinition`, `AmcGameEngine`, `AmcTouchBridge`, input, layout, save envelopes, model and button IDs.
- `src/components/ConsoleHost.tsx` owns host RAF, input and layout, view bridge, checkpoints, exit. Canvas uses CSS dimensions + DPR cap 2 through `src/core/canvasSurface.ts`; dt seconds capped 0.05; fixed step is cartridge-specific.
- `src/core/layoutEngine.ts` clamps layouts and tests collisions. Layout editor exists. `src/index.css` uses a cool light console shell and reduced motion should be respected. `src/core/audioSynth.ts` synthesizes sound/haptics.
- `src/core/memoryStore.ts` and `saveSecurity.ts` preserve V1 read/V2 export, IndexedDB checkpoints, legacy storage, transactional import, revision conflict, recovery. No claim of cryptographic authenticity. `src/components/CatalogView.tsx` handles `AMC_SAVE.amc` import/export.

## Nine discovered cartridge definitions (source IDs authoritative)
| Directory under src/games | ID | Display title | Model | Player modes | Runtime path |
|---|---|---|---|---|---|
| 01-star-breaker | star-breaker | Star Breaker | classic-dual | 1 | Canvas / atlas |
| 02-cat-burglar | cat-burglar | Cat Burglar | classic-slim | 1 | Canvas / feline locomotion |
| 03-serpent-grid | serpent-grid | Serpent Grid | dpad-action | 1 | Canvas / wildlife |
| 04-chess | chess | Chess | touch-direct | 1,2 | TouchView |
| 05-pulse-hop | pulse-hop | Pulse Hop | single-button | 1 | Canvas |
| 06-twin-paddle | twin-paddle | Twin Paddle | dual-button | 1 | Canvas + pointer |
| 07-super-jump | super-jump | Aero Dash | platformer-deck | 1 | Canvas / fixed step |
| 08-ludo | ludo | Ludo | touch-direct | 1,2,3,4 | TouchView |
| 09-kasir-ceria | kasir-ceria | Kasir Ceria | cashier-deck | 1 | DeckView (lazy CashierView) |

`block-stack` is retained as a retired memory slot, not one of the discovered active definitions. Do not rename Aero Dash's ID to its title. Kasir Ceria accepts legacy model `touch-direct`.

## Console model IDs
`classic-dual`, `classic-slim`, `platformer-deck`, `cashier-deck`, `arcade-rotate`, `dpad-only`, `dpad-action`, `single-button`, `dual-button`, `touch-direct`.

## Button IDs
`up`, `down`, `left`, `right`, `a`, `b`, `select`, `start`, `rotateCw`, `rotateCcw`, `action`, `leftAction`, `rightAction`.

## Not established in this audit
A general native game engine, ROM import, GAME.amc licensing, cross-project skill registration, mandatory WASM/Rust/C++ runtime, a shared bot engine or online multiplayer. Treat as separate proposals, not existing features. Repository source/config inspected; app was not built or executed here. AGENTS.md was not found at the pinned root. No repository files were changed.

## Primary source links
- [README.md](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/README.md)
- [package.json](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/package.json)
- [tsconfig.json](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/tsconfig.json)
- [vite.config.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/vite.config.ts)
- [src/App.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/App.tsx)
- [src/types/amc.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/types/amc.ts)
- [src/games/registry.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/registry.ts)
- [src/components/ConsoleHost.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/components/ConsoleHost.tsx)
- [src/components/CatalogView.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/components/CatalogView.tsx)
- [src/core/memoryStore.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/core/memoryStore.ts)
- [src/core/saveSecurity.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/core/saveSecurity.ts)
- [src/core/layoutEngine.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/core/layoutEngine.ts)
- [src/core/canvasSurface.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/core/canvasSurface.ts)
- [src/core/audioSynth.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/core/audioSynth.ts)
- [src/index.css](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/index.css)
- [src/games/01-star-breaker/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/01-star-breaker/index.tsx)
- [src/games/02-cat-burglar/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/02-cat-burglar/index.tsx)
- [src/games/03-serpent-grid/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/03-serpent-grid/index.tsx)
- [src/games/04-chess/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/04-chess/index.tsx)
- [src/games/05-pulse-hop/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/05-pulse-hop/index.tsx)
- [src/games/06-twin-paddle/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/06-twin-paddle/index.tsx)
- [src/games/07-super-jump/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/07-super-jump/index.tsx)
- [src/games/08-ludo/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/08-ludo/index.tsx)
- [src/games/09-kasir-ceria/index.tsx](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/09-kasir-ceria/index.tsx)
- [src/games/logic.test.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/logic.test.ts)
- [src/games/02-cat-burglar/felineCoats.test.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/02-cat-burglar/felineCoats.test.ts)
- [src/games/07-super-jump/physics.test.ts](https://github.com/AgnezGrace/amc-emulator/blob/5bf4ac55605ff3b85c6ff5bc2dd2aba016f2ead6/src/games/07-super-jump/physics.test.ts)
