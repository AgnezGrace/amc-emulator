# AMC — Adaptive Modular Console

Mobile-first adaptive modular console emulator built with React, TypeScript, Vite, and Tailwind CSS. Each game cartridge dynamically reconfigures the console shell, physical/touch controls, universal layout editor, and `.amc` portable memory card saves.

## Features

- **Adaptive Hardware Shells:** Automatically switches between console models (`classic-dual`, `classic-slim`, `platformer-deck`, `cashier-deck`, `dpad-action`, `single-button`, `dual-button`, `touch-direct`, and more) per cartridge.
- **Auto-Discovered Cartridges:** Games under `src/games/*/index.tsx` are discovered automatically at build time.
- **Universal Layout Editor:** Drag, resize, mirror, and adjust screen/deck proportions with live collision detection.
- **Portable `.amc` Memory Cards:** Export and import all game autosaves and custom control layouts with integrity and safety validation.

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
