![PROJECT AMC — Lunarica Group presents, everything is math.](assets/banner.svg)

# AMC — Adaptive Modular Console

Mobile-first adaptive modular console emulator built with React, TypeScript, Vite, and Tailwind CSS. Each game cartridge dynamically reconfigures the console shell, physical/touch controls, universal layout editor, and `.amc` portable memory card saves.

## Features

- **Adaptive Hardware Shells:** Automatically switches between console models (`classic-dual`, `classic-slim`, `platformer-deck`, `cashier-deck`, `dpad-action`, `single-button`, `dual-button`, `touch-direct`, and more) per cartridge.
- **Auto-Discovered Cartridges:** Games under `src/games/*/index.tsx` are discovered automatically at build time.
- **Universal Layout Editor:** Drag, resize, mirror, and adjust screen/deck proportions with live collision detection.
- **Portable `.amc` Memory Cards:** Export and import all game autosaves and custom control layouts with integrity and safety validation.

## Save compatibility and recovery

AMC reads original V1 single-game files and exports V2 memory cards. The public checksum detects accidental changes. Anyone can recompute it. A portable file is limited to 512 KiB of UTF-8 JSON. Each installed cartridge validates its own payload. Cards can also carry the original Block Stack slot.

Autosaves and layouts live in the browser's IndexedDB. The first save reads the old localStorage key and leaves it intact. Each changed slot keeps its last valid copy. A full import validates every entry, asks before replacing different progress, and commits in one transaction. Slots omitted from a card are preserved. If another tab changes the slot first, AMC reports a conflict.

AMC saves every three seconds, when the page is hidden, and before returning Home. Clearing browser data removes local copies. A downloaded `.amc` file can restore progress on a different browser or device. A sudden shutdown can lose play since the last committed save.

## Development

```bash
npm install
npm run dev
```

## Scripts

- `npm run dev` — Start development server on port `3000`
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview production build locally
- `npm run lint` — Type-check with TypeScript (`strict` mode)
- `npm test` — Run all unit tests via `node:test`
