---
name: amc-rendering
description: "Create or improve Canvas, SVG, sprite atlases, procedural characters and animation while protecting mobile rendering performance."
---


# Rendering and assets
Read `src/core/canvasSurface.ts`, host render calls and target renderer. Host uses ResizeObserver-backed Canvas 2D, logical CSS pixel dimensions, DPR capped at 2, and avoids unnecessary drawing when stopped. Preserve that transform contract; do not apply DPR twice.

- Isolate draw from update; rendering may not advance gameplay RNG, score, collision or persistent state. Balance canvas save/restore, use explicit transforms, avoid leaking alpha/composite modes. Handle zero size and resize. Cache bounded paths, textures and gradients when measurement warrants it; avoid per-frame asset loading or canvas allocations.
- Prefer procedural geometry for suitable lightweight characters and effects; do not ban sprites. Star Breaker uses `spriteAtlas.ts`; Aero Dash uses `spriteRenderer.ts`; Cat Burglar uses procedural feline pose and rendering. Preserve existing asset pipeline unless requested. Ensure atlas frame sizes, source bounds, loading fallback and licenses.
- Cat Burglar coat variation is cosmetic: verified tests expect same moving silhouette, one roll per new/restored run, stable across nights/deserialization/caught events until actual reset. Keep locomotion pose and gameplay logic independent of coat.
- Use clear silhouettes and visual hierarchy; respect game identity and contrast. Preserve screen/HUD ownership and avoid extra text or decoration that obscures gameplay. Keep accessibility via named controls, not visible labels everywhere.
- Check portrait, supported landscape, high DPR, small viewport, reduced motion and low-end device budgets. Test that cosmetic change preserves state/physics and does not trigger per-frame React rerenders.
