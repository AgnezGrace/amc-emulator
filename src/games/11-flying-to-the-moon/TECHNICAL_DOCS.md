# FLYING TO THE MOON — Technical Documentation

**Cartridge ID:** `flying-to-the-moon`  
**Display Title:** Flying to the Moon  
**Console Model:** `dpad-action` (Solo, `playerModes: [1]`)  
**Philosophy:** *Everything Is Math.*

---

## 1. Architecture Overview

All game logic, physics, terrain/atmosphere, passenger simulation, cockpit warnings, telemetry, evaluation, procedural audio, rendering, and save serialization live cleanly inside `src/games/11-flying-to-the-moon/`:

- `types.ts` — Strongly typed SI physics state, contact points, atmosphere, passengers, warnings, telemetry, evaluation, achievements, and save structures.
- `config.ts` — Centralized aircraft configuration (`DEFAULT_AIRCRAFT_CONFIG`, LUNARICA L-12), evaluation weights (`EVALUATION_WEIGHTS`), 5 physically feasible scenario presets, achievement definitions, and deterministic Mulberry32 PRNG.
- `atmosphere.ts` — ISA tropospheric air density, seeded procedural terrain/runway generator with guaranteed departure climbout and 3-degree approach clearance corridors, and temporally continuous wind/shear/turbulence field.
- `physics.ts` — Independent 2D aerodynamic & 5-point rigid-body ground contact physics engine with semi-implicit (symplectic) Euler integration at 120 Hz.
- `passengers.ts` — Lightweight 10 Hz per-passenger physiological/emotional simulation driven by vestibular-filtered specific force, jerk, turbulence, stall, and ground impacts, plus aggregate cabin audio state.
- `warnings.ts` — Physically triggered cockpit GPWS/envelope warning system with strict priority ordering, hysteresis, repeat intervals, audio interruption, and duplicate prevention.
- `atc.ts` — Deterministic ATC Tower VHF landing clearance system (`APPROACH_DESCENT`, `CLEARED_TO_LAND`, `RUNWAY_TOUCHDOWN`, `LONG_LANDING`/`GO_AROUND`), ILS glideslope deviation calculator, and GPWS Mode 6 Radio Altimeter altitude callout engine (`2500`, `1000`, `500`–`10 ft`, `MINIMUMS`, `RETARD`).
- `telemetry.ts` — Continuous monotonic flight telemetry recorder separating atmospheric gust allowances from pilot-induced loads and violations.
- `evaluation.ts` — Deterministic weighted rating engine (`0–100%`, Grades `S–F`), outcome/injury/damage caps, deterministic satirical passenger feedback (solemn incident report on fatalities), and achievement evaluation.
- `audio.ts` — Procedural Web Audio API synthesizer sharing AMC's `AudioContext` (`amcAudio`), behind a master `DynamicsCompressorNode`, including VHF ATC radio PTT squelch/carrier static and GPWS Mode 6 Radio Altimeter callouts, with complete `dispose()` cleanup.
- `renderer.ts` — Pure read-only Canvas 2D renderer (sky + crescent moon, parallax mountains, procedural terrain, flush-grounded architectural runways with world-space markings, ALSF approach lights, 4-light ICAO PAPI, background ATC towers, animated aircraft control surfaces/flaps/spoilers/retractable gear/reversers, ultra-minimal icon-first HUD with prominent WARNING banners, monochromatic Post-Flight Report, and dev-only debug vector overlay).
- `FlightDeckView.tsx` & `flightDeck.css` — Native AMC `DeckView` professional icon-first flight pedestal (analog thrust quadrant with TOGA/CLB/IDLE/REV detents, 4-position flaps lever, retractable landing gear lever with 3-green LEDs, 3-state speedbrake/autospoiler switch, hydraulic wheel brake pedal, knurled stabilizer pitch trim wheel, and spring-centered proportional pitch sidestick).
- `save.ts` — Strict AMC-compatible save schema using `src/core/saveFields.ts`.
- `engine.ts` — 6-phase flight lifecycle coordinator (`ground-prep` -> `takeoff` -> `climb` -> `en-route` -> `approach` -> `landing` -> `complete`), 120 Hz fixed-step runner, and decoupled visual camera.
- `index.tsx` — Native AMC cartridge registration (`export default flyingToTheMoonGame`), lazy `DeckView` wiring, lifecycle hooks (`dispose()`, `visibilitychange`), and dev-only debug keybind (`` ` `` or `F3`).

---

## 2. Physical Equations vs. Game-Specific Approximations

### Coordinate System & Units
- Internal units are strictly SI: meters (`m`), seconds (`s`), kilograms (`kg`), Newtons (`N`), radians (`rad`), Pascals (`Pa`).
- `+x` is forward toward the arrival runway; `+y` is upward; `+theta` is nose-up pitch.
- Display instrumentation converts to readable cockpit units (`KT` via `1.94384449`, `M` AGL, `m/s` V/S, `KM` distance).

### Established Physical Equations Used
1. **Gravity:** $\vec{F}_g = (0, -m \cdot g)$, with $g = 9.80665\text{ m/s}^2$, always active regardless of engine or flight phase.
2. **ISA Tropospheric Air Density:** $\rho(h) = 1.225 \cdot (1 - 2.25577 \times 10^{-5} h)^{4.25588}$.
3. **Relative Air Velocity & Angle of Attack:** $\vec{V}_{\text{air}} = \vec{V}_{\text{aircraft}} - \vec{V}_{\text{wind}}$, $\gamma_{\text{air}} = \text{atan2}(v_{ay}, v_{ax})$, $\alpha = \text{normalizeAngle}(\theta - \gamma_{\text{air}})$.
4. **Aerodynamic Lift & Drag:**
   - $L = \frac{1}{2} \rho V_{\text{air}}^2 S C_L(\alpha)$, perpendicular ($+90^\circ$) to $\vec{V}_{\text{air}}$.
   - $D = \frac{1}{2} \rho V_{\text{air}}^2 S C_D(\alpha)$, opposing $\vec{V}_{\text{air}}$.
   - Induced drag: $C_{Di} = \frac{C_L^2}{\pi e AR}$ with $AR = b^2 / S$.
5. **Mechanical Energy:** $KE = \frac{1}{2} m v^2$, $PE = m g h$ — naturally exchanged without scripted speed caps.
6. **Specific Force & Load Factor:** $\vec{f}_{\text{spec}} = \vec{F}_{\text{non-g}} / m$, projected onto body-normal and body-forward axes so steady 1G climbs and descents produce zero false passenger discomfort.
7. **Rotational Rigid-Body Dynamics:** $\dot{\omega} = \sum M / I_{yy}$ with dynamic-pressure-scaled elevator control moment $M_{\text{ctrl}}$, stabilizer-trimmed static stability $M_{\text{stab}} \propto C_{m\alpha}(\alpha - \alpha_{\text{trim,eff}})$, and pitch damping $M_{\text{damp}} \propto C_{mq} \frac{\omega \bar{c}}{2 V}$.
8. **Integration:** Fixed-timestep 120 Hz (`dt = 1/120 s`) semi-implicit (symplectic) Euler integration with catch-up cap (`MAX_SUBSTEPS = 8`).

### Game-Specific Approximations
1. **2D Planar Flight:** Roll, yaw, and lateral crosswind are omitted; the aircraft operates in the vertical `(x, y)` plane.
2. **Smooth Analytical Stall Blending:** Attached linear lift $C_{L\alpha}(\alpha - \alpha_0)$ blends via a smooth logistic separation curve $f_{\text{sep}}(\alpha)$ into flat-plate separated lift $1.05 \sin(2\alpha_e)\cos(0.25\alpha_e)$ and separated pressure drag $f_{\text{sep}}(0.18 + 1.15\sin^2\alpha_e)$.
3. **Ground Effect:** Exponential near-ground induced-drag reduction (up to 35%) and slight lift boost (up to 8%) within ~1.2 wingspans AGL.
4. **Retractable Landing Gear, Flaps & Spoilers:** Gear retracts/extends hydraulically in flight (protected by a weight-on-wheels squat switch on ground), eliminating gear drag when retracted and triggering `TOO LOW, GEAR!` when descending low without gear locked down. Four-position Fowler flaps shift zero-lift camber and add drag (with Vfe overspeed limits); 3-position speedbrakes (`RET`/`ARM`/`EXT`) dump lift and auto-deploy on touchdown when armed.
5. **Route Scale & Fuel Burn:** Routes span 5.2–7.2 km (~1.5–2.2 minutes real time) with fuel flow scaled so fuel management and reserve margins are meaningful within a mobile arcade-simulation session without artificially accelerating physics.
6. **Vestibular Specific-Force Filter:** Passenger jerk perception uses a `0.18 s` exponential low-pass filter on specific force to match human vestibular integration and filter out 120 Hz rigid-body contact solver micro-steps.
7. **Continuous Deterministic Turbulence:** Multi-frequency trigonometric wind/gust field rather than stochastic CFD, ensuring temporal continuity and full seed reproducibility.

---

## 3. Asset Licensing Documentation

All visual, audio, and data assets in `src/games/11-flying-to-the-moon/` are **100% original procedural code** created specifically for AMC:

| Asset Category | Origin | License | External Files |
|---|---|---|---|
| Aircraft, terrain, runway, moon, vernier altimeter, HUD, and report graphics | Original procedural Canvas 2D / inline SVG geometry (clean-white architectural AMC theme) | Project native (original work) | None |
| Engine turbine core, N1 spool whine, jet exhaust rush, dual-band aerodynamic wind, stall buffet/shaker, creaking, tire chirp, runway joints, and cabin ambience | Original Web Audio API procedural synthesis (`audio.ts`) | Project native (original work) | None |
| Cockpit warning callouts (`PULL UP!`, `STALL!`, `TERRAIN!`, `SINK RATE!`, `OVERSPEED!`, `LOW FUEL!`, `ENGINE FAILURE!`, `DON'T SINK!`, `TOO LOW, GEAR!`) | Original Web Audio API aviation alert cadences (GPWS whoop-whoop, stall cricket, overspeed clacker, cavalry chime) + local browser Web Speech API spoken voice callouts + visual Canvas HUD banners | Project native / local OS speech engine (100% offline, zero external files) | None |
| Passenger feedback lines & achievement copy | Original authored text (`evaluation.ts`, `config.ts`) | Project native (original work) | None |

No third-party audio samples, flight simulator recordings, copyrighted textures, or external network assets are bundled or fetched. The cartridge operates 100% offline.

---

## 4. Development Debug Mode

Available **only** in development builds (`import.meta.env.DEV`):
- Press `` ` `` or `F3` during flight to toggle the physics vector debug overlay.
- Displays Lift (`L`), Drag (`D`), Thrust (`T`), Gravity (`G`), velocity vector, predicted terrain clearance curve, Center of Mass crosshair, 5 ground contact points (green clear / red contact), and live `AoA`, `CL`, `CD`, `n (G)`, flow separation, mass, airspeed/ground speed, wind, and clearance readouts.
- Programmatic deterministic overrides (`DebugOverrides` in `createFlightWorld`) allow testing custom mass, thrust, fuel, wind, turbulence, lift slope, and parasitic drag in automated tests without exposing score manipulation in gameplay.

---

## 5. Integration Changelog

- **AMC Core (`src/types/amc.ts`):** Added optional `dispose?: () => void` lifecycle method to `AmcGameEngine` and optional `'brake'` icon variant to `AmcGameDefinition.actionIcon`.
- **AMC Audio (`src/core/audioSynth.ts`):** Added master volume (`getVolume`, `setVolume`, `getEffectiveVolume`), shared `getContext()`, and `subscribe()` notifications to `amcAudio` while keeping all existing methods backwards-compatible.
- **AMC Settings & Host (`src/components/controls/SettingsDrawer.tsx`, `src/components/ConsoleHost.tsx`):** Added compact 3-state audio volume/mute toggle (`High` / `Low` / `Muted`) to `SettingsDrawer`, wired `engine.dispose?.()` on `ConsoleHost` unmount, and added minimalist brake icon rendering for `actionIcon: 'brake'` on `dpad-action`.
- **New Cartridge (`src/games/11-flying-to-the-moon/`):** Auto-discovered by `src/games/registry.ts` as `flying-to-the-moon` (order `11`) with AMC V2 memory-card save compatibility and zero changes to existing cartridges.
- **DeckView Settings Support (`src/types/amc.ts`, `src/components/ConsoleHost.tsx`):** Added opt-in `customSettingsModal?: boolean` on `AmcGameDefinition` and optional `settingsOpen`, `onCloseSettings`, and `onToggleMirror` props on `AmcDeckViewProps` so `flying-to-the-moon` can host its clean-white Settings & Miltron AI Pilot modal without affecting other `DeckView` cartridges.

---

## 6. Commercial Auto Pilot (MCP) & Miltron AI Pilot

- **Auto Pilot (`autopilot.ts`):** Deck-mounted MCP glare-shield trigger opens a clean-white `<dialog>` modal exposing authentic commercial AFCS controls: `AP` master, `A/THR` autothrottle, `F/D` flight director caret, 7 flight modes (`ALT HOLD`, `V/S`, `FLCH`, `PITCH`, `APP ILS`, `TO/GA`, `CAT III AUTOLAND`), and target bug steppers (`ALT`, `SPD`, `V/S`, `PITCH`). All guidance operates exclusively through standard `FlightControlInputs` with alpha-floor, overspeed, and G-load envelope protections plus manual sidestick override.
- **Miltron AI Pilot (`miltron.ts`):** Toggled from the clean-white Flight Settings modal (`Gear` icon). Driven by the explicit, developer-extensible `MILTRON_POLICY` parameter vector (`v1.3-trained`), Miltron handles full takeoff-to-rollout flights across all 5 scenarios (achieving 98–99% Grade S with zero warnings) as well as mid-air upset recovery (stall, overspeed dive, high-energy approach), while honestly flagging physically unavoidable terrain impacts (`UNRECOVERABLE`) without cheating aerodynamics. Any flight where Miltron is enabled sets `miltronAssisted = true`, preventing achievement unlocks and leaving player `saveData` career stats untouched.
- **Clean-White HUD & Zero-Dot Visual Language (`renderer.ts`, `FlightDeckView.tsx`, `flightDeck.css`):** Abbreviated instrument labels (`SPD`, `ALT`, `V/S`, `DIST`, `THR`/`REV`, `FUEL`, `STR`, `CAB`) frame the flight canvas; all warnings, toasts, ATC radio transmissions, and GPWS callouts render as floating clean-white cards with priority-colored typography; all circular indicator dots/pips are replaced by rectangular machined segment bars and text statuses.

