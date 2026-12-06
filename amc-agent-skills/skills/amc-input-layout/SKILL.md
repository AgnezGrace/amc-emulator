---
name: amc-input-layout
description: "Modify adaptive shells, touch controls, layout editor, pointer and keyboard input, module transitions and accessibility."
---


# Adaptive hardware and input
Read `src/types/amc.ts`, `src/components/ConsoleHost.tsx`, `src/core/layoutEngine.ts`, target controls and `src/index.css`. Ten console model IDs are listed in the type contract; use existing model/button mapping before adding any.

- Preserve the main screen, optional HUD/status/details and control deck as cartridge-specific modules. `TouchView` is used by Chess/Ludo; `DeckView` is used by Kasir Ceria. Do not force every game into a three-part layout. Honor existing renderModules, paused, mirrored, editMode and bridge props where applicable.
- Current layout editor is real: draft vs committed layout, per-cluster offsets/scales, mirror, deck/HUD proportions, collision against obstacles and bounds. Use `clampLayout`, effective cluster scale and `detectLayoutCollisions`; do not bypass commit on collisions. Layout is saved by model. Preserve valid serialized optional fields.
- For input, use held vs edge semantics, pointer capture and cancel/lost capture cleanup. Check multitouch, blur/visibility, rapid tap and release outside control. Normalize canvas pointer coordinates per existing host. Do not add conflicting global handlers.
- Prefer icon-first visual controls with `aria-label`, focus affordances and discernible states. Maintain thumb reach, safe spacing, small-screen layout and reduced-motion behavior. Current code has cool light shell and colored accents; do not assume monochrome was implemented or restyle without request.

## Verify
Run layout tests; manually check drag/resize/mirror, collision refusal, cancel preserving saved layout, touch input, keyboard where supported, small viewport, settings, and return to catalog. Do not claim device verification without actual device/browser evidence.
