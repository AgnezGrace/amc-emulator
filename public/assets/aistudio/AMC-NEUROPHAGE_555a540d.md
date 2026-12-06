# AMC — NEUROPHAGE
## Complete Game Implementation Directive

Develop and integrate a new original game into AMC (Adaptive Modular Console), provisionally named **NEUROPHAGE**.

Core philosophy:

**Everything Is Math. Simple Interaction, Complex Simulation.**

The game must appear exceptionally simple from the player's perspective while containing sophisticated mathematical systems, organic locomotion, physical combat, biological damage, and intelligent adversarial behavior.

Do not merely produce a design document. Implement a functional, playable cartridge integrated into the existing AMC application.

---

# 1. Repository Awareness

Before implementation:

- Inspect the current AMC repository and its architecture.
- Read `amc-agent-skills/AGENTS.md` if available.
- Load relevant AMC Agent Skills without unnecessarily loading the entire collection.
- Inspect `src/types/amc.ts`, `src/games/registry.ts`, `src/components/ConsoleHost.tsx`, and the existing save architecture.
- Examine existing cartridges for integration conventions.
- Pay particular attention to the procedural locomotion architecture of Cat Burglar.
- Verify all assumptions against the current source code.

Use the existing cartridge discovery mechanism.

Suggested cartridge location:

`src/games/10-neurophage/`

The directory number is provisional. Adjust it according to the actual repository state.

Preserve every existing game and unrelated AMC feature.

---

# 2. Game Identity

NEUROPHAGE is a real-time tactical biological combat game.

The player controls a fictional semi-fluid parasitic organism fighting another intelligent organism controlled by a bot.

The organism is neither a conventional spider nor an insect.

Its appearance should resemble living, viscous, flexible biological matter capable of extending several organic limbs to pull, anchor, propel, and redirect its central body.

Its behavior should communicate:

- Viscosity.
- Elasticity.
- Organic intelligence.
- Surface adhesion.
- Predatory movement.
- Biological vulnerability.
- Physical momentum.

Do not create a conventional spider with rigid, mechanically synchronized legs.

The creature must appear to be a living mass that temporarily uses organic appendages as locomotion structures.

The visual identity must be original and must not directly reproduce an existing copyrighted character.

---

# 3. Display Architecture

Use one large, uninterrupted gameplay screen.

Prefer AMC's existing `touch-direct` console model if compatible with the current implementation.

The gameplay interface must NOT contain:

- Virtual joysticks.
- Directional pads.
- Attack buttons.
- Skill buttons.
- Ability panels.
- Inventory panels.
- Floating menus.
- Permanent numerical statistics.
- Large health bars.
- Conventional RPG interfaces.

Preserve essential AMC navigation through the existing host architecture without introducing unnecessary in-game controls.

The arena and its organisms should occupy nearly the entire available gameplay area.

The complexity must exist inside the simulation, not inside the interface.

---

# 4. Universal Touch Interaction

The entire combat system must be controlled through two contextual actions.

## Tap Empty Surface

Tapping an unoccupied location issues a movement destination.

The organism must physically crawl toward that position.

A new movement command replaces the previous destination.

Movement must respond immediately to input, but the physical body must obey its current momentum, traction, acceleration, and structural condition.

Never teleport the organism directly to the selected location.

## Tap Enemy

Tapping an enemy issues an attack intention.

The organism attempts to orient, approach if necessary, and execute an attack against that target.

Attack intention does not guarantee a successful hit.

Attack effectiveness must depend on:

- Distance.
- Relative velocity.
- Available limbs.
- Body orientation.
- Attack preparation time.
- Target movement.
- Target reaction time.
- Biological condition.
- Venom availability.

A player who carelessly attacks from an excessive distance should expose themselves to a possible counterattack.

Allow the player to replace a pending approach intention with another movement command before the attack becomes physically committed.

After commitment, an attack must have meaningful physical consequences and cannot be cancelled instantly.

Do not introduce double-tap, hold gestures, or additional mandatory input methods.

---

# 5. Adversarial Intent Detection

This is a defining mechanic.

The enemy bot must detect when the player directly taps its body and selects it as an attack target.

Generate an explicit targeting-intent event.

The bot receives this event and evaluates the threat.

However, detection must NOT grant automatic evasion or immunity.

Its response remains constrained by physical capabilities and reaction latency.

A distant attack provides more preparation time for the defender.

A close-range attack provides significantly less preparation time.

The bot must evaluate:

- Current distance from the attacker.
- Estimated time until impact.
- Incoming attack direction.
- Available escape directions.
- Current velocity and momentum.
- Remaining functional limbs.
- Its own attack readiness.
- Observable condition of the opponent.
- Arena boundaries.
- Potential counterattack opportunities.

Possible responses include:

- Lateral evasion.
- Backward retreat.
- Sudden directional changes.
- Circling the opponent.
- Maintaining position.
- Closing distance.
- Counterattacking.
- Deliberately accepting a minor attack to gain a better position.

The bot should occasionally make imperfect decisions.

Do not implement an omniscient opponent that always knows future player inputs.

The bot may receive the explicit targeting event as intended by the game design, but it must not access future commands, hidden random outcomes, or guaranteed interception results.

Ordinary movement taps must not reveal the player's complete intended movement route to the bot.

Avoid automatic homing attacks that continuously correct themselves until they hit.

A committed attack must have a finite reach, direction, duration, and collision geometry.

---

# 6. Organic Locomotion Engine

Develop a dedicated procedural locomotion system.

The organism consists of:

- A deformable central biological mass.
- Multiple independently controlled organic appendages.
- Temporary surface anchor points.
- Elastic connections between limbs and the body.
- Directional traction.
- Internal locomotion rhythm.

Use six to eight functional locomotion appendages as an initial prototype configuration.

The appendages do not have to be visually identical or symmetrically positioned.

## Locomotion Principles

Each appendage should be capable of:

1. Extending toward a suitable surface position.
2. Establishing an anchor.
3. Contracting or generating propulsion.
4. Pulling the central body.
5. Releasing its anchor.
6. Repositioning itself.

Avoid rigid robotic walking cycles.

The central body should stretch toward its destination, compress during acceleration, deform during sharp directional changes, and gradually recover its neutral shape.

Limbs should appear to grow, stretch, retract, bend, and redistribute themselves dynamically.

Use mathematically controlled curves, spring-damper systems, inverse kinematics where appropriate, and procedural surface contact.

An anchored limb should not simply slide across the ground while the organism moves.

Maintain bounded elastic deformation to prevent unstable stretching, numerical explosions, or unrealistic limb lengths.

---

# 7. Biological Limb Integrity

Limb loss is a core gameplay mechanic, not merely a cosmetic effect.

Both the player and enemy organisms must obey the same biological rules.

Each functional appendage should have its own:

- Attachment position.
- Integrity value.
- Anchor state.
- Extension state.
- Maximum effective reach.
- Available pulling force.
- Recovery state.

An appendage can become damaged, incapacitated, or temporarily detached through combat.

When an appendage is lost, it must cease contributing traction.

Its disappearance must produce a real change in movement.

## Physical Consequences

Reduced limb integrity must affect:

- Maximum sustainable movement speed.
- Acceleration.
- Turning response.
- Braking capability.
- Directional stability.
- Attack stability.
- Evasion effectiveness.

Do not implement limb damage exclusively as a uniform speed multiplier.

The spatial distribution of surviving limbs must also matter.

For example:

- Losing appendages on the left side reduces available traction on that side.
- An unbalanced organism may rotate unintentionally when accelerating.
- Uneven support can cause directional drift.
- Losing most appendages forces the organism to drag its central body.

The same tap destination should produce visibly different movement depending on the organism's structural condition.

An organism with zero functional locomotion appendages may still slowly drag itself using residual body deformation, but it must be extremely vulnerable.

Provide slow, bounded biological recovery as an initial balancing mechanism. Recovery should be interrupted or reduced by continued damage.

Do not make regeneration instantaneous.

Do not introduce graphic blood or realistic gore. Limb damage should be represented through fictional organic deformation, retraction, or dissipating biological matter.

---

# 8. Mathematical Foundation

Construct movement from physical quantities rather than scripted animations alone.

Suggested simulation concepts:

- Position vectors.
- Linear velocity.
- Angular velocity.
- Accumulated force.
- Torque.
- Surface friction.
- Viscous drag.
- Elastic tension.
- Structural integrity.
- Directional traction.
- Body deformation.
- Collision boundaries.

A conceptual traction model:

```text
traction = sum(activeLimbIntegrity * gripEfficiency)

netForce = sum(activeLimbForces) - viscousDrag

acceleration = netForce / bodyMass

velocity += acceleration * dt

position += velocity * dt
```

For rotational response:

```text
torque = sum(cross(limbOffset, limbForce))

angularAcceleration = torque / momentOfInertia

angularVelocity += angularAcceleration * dt
```

Use these equations as conceptual foundations, not mandatory final formulas.

The implementation must remain numerically stable, bounded, and suitable for mobile browsers.

Use a fixed simulation timestep where appropriate.

Separate simulation state from visual interpolation.

The organism must move consistently across different display refresh rates.

---

# 9. Combat System

Combat must prioritize positioning, timing, and structural damage.

Every attack is triggered through the same contextual enemy-tap interaction.

Do not introduce manually activated combat abilities.

Implement an attack lifecycle:

```text
Intent
→ Orientation
→ Preparation
→ Commitment
→ Active Strike
→ Collision Resolution
→ Recovery
```

The attack should visibly originate from the organism's body.

Possible procedural expressions include:

- A rapidly extending organic tendril.
- A sharp biological appendage.
- A piercing extension.
- A short predatory body lunge.

Select the attack expression that best matches the organism's current distance and physical condition.

Attacks must have bounded reach and must be capable of missing.

Use actual collision geometry instead of applying damage merely because an enemy was tapped.

Resolve collisions against the body and individual functional appendages where practical.

An attack contacting an appendage may damage its integrity without necessarily causing equivalent damage to the central body.

An attack contacting the central body may inflict direct biological damage.

Both organisms must be vulnerable to these mechanics.

---

# 10. Passive Venom System

Venom is a passive biological resource.

The player must never need to press a separate venom button.

When venom is available, the organism can automatically infuse its next compatible committed attack with venom.

When unavailable, ordinary attacks remain possible.

Implement:

- Venom availability.
- Venom expenditure.
- Venom recovery cooldown.
- Successful injection.
- Time-dependent poisoning.
- Biological impairment.

Consume the available venom when the venomous attack physically commits.

If the attack misses, the resource is still spent.

This creates a meaningful consequence for careless attacks.

Venom must be transmitted only through successful physical contact.

Poison may temporarily impair:

- Limb contraction strength.
- Traction efficiency.
- Movement responsiveness.
- Structural recovery.
- Overall biological vitality.

Do not allow unlimited poison stacking or permanent impairment loops.

Use bounded effects and clearly defined expiration rules.

The bot must follow the same venom availability and recovery rules as the player.

---

# 11. Diegetic Status Indicators

Do not create conventional skill cooldown interfaces.

Represent biological readiness directly through the organism.

## Venom Ready

A subtle red circular outline beneath the organism indicates that venom is available.

## Venom Unavailable

The outline becomes neutral, dim, or nearly invisible.

The player must learn to recognize readiness through the visual state of the organism.

Keep the indicator exceptionally restrained.

Do not display numerical countdowns.

Additional biological information should be communicated through:

- Visible functional limb count.
- Body deformation.
- Movement instability.
- Contracting or retracting appendages.
- Changes in surface tension.
- Subtle pulsation.
- Changes in silhouette.

Important conditions should remain distinguishable without relying exclusively on color.

Do not clutter the arena with floating text, permanent damage numbers, or excessive particle effects.

---

# 12. Enemy Intelligence

Develop the opponent as a tactical autonomous agent.

Prefer deterministic or bounded mathematical decision-making over external AI services.

No API calls, language models, or internet connectivity should be necessary during gameplay.

The bot should evaluate candidate actions using a utility-based decision system, state machine, or an appropriate hybrid architecture.

Suggested tactical considerations:

```text
attackOpportunity
escapeProbability
distanceAdvantage
venomAdvantage
limbIntegrityAdvantage
predictedInterception
counterattackRisk
boundaryRisk
recoveryOpportunity
```

The bot should be capable of:

- Maintaining an advantageous distance.
- Baiting premature attacks.
- Exploiting missed attacks.
- Recognizing weakened opponents.
- Protecting its own remaining appendages.
- Retreating during unfavorable recovery periods.
- Approaching during opponent vulnerability.
- Choosing alternative attack directions.
- Anticipating movement from observable velocity.
- Avoiding repetitive predictable behavior.

The bot should recognize that an opponent with fewer functional limbs may have difficulty escaping.

Likewise, a damaged bot must adapt its own movement strategy rather than continuing to behave as if its body were intact.

Intelligence must come from decision quality, not from artificial speed advantages, unlimited resources, or guaranteed hit detection.

Introduce a bounded reaction delay and decision commitment so that the opponent remains challenging but defeatable.

---

# 13. Procedural Visual Direction

Use mathematically generated graphics as the primary visual approach.

Prefer Canvas rendering.

Avoid external sprite sheets, image assets, video assets, and heavyweight rendering dependencies for the initial implementation.

The organism should have:

- An irregular viscous central silhouette.
- Flexible organic appendages.
- Smooth elastic curves.
- Subtle layered body surfaces.
- Dynamic deformation.
- Strong visual readability.

Consider Bézier curves, organic contour generation, interpolated limb chains, and controlled procedural noise.

Avoid:

- Conventional spider anatomy.
- Rigid insect skeletons.
- Robotic limb animation.
- Photorealistic textures.
- Excessive glow.
- Neon visual clutter.
- Oversized particles.
- Decorative effects that obscure combat.

Use a restrained dark or neutral visual direction with sufficient contrast between the arena and both organisms.

Player and enemy must be distinguishable through silhouette and subtle tonal differences.

The red venom indicator should remain one of the few meaningful color accents.

---

# 14. Arena and Game Rules

For the initial playable implementation, create a single-screen tactical arena.

Include:

- One player organism.
- One intelligent enemy organism.
- Clear arena boundaries.
- Sufficient space for retreat, pursuit, and lateral evasion.
- A short, visually restrained opening state.
- Victory and defeat conditions.
- Tap-based restart after a completed duel.

Do not introduce scrolling maps, camera tracking, unnecessary environmental obstacles, skill trees, shops, character selection, multiplayer networking, or progression systems in the first version.

The initial victory condition is the defeat of the opposing organism through biological combat.

Limb destruction should primarily create tactical vulnerability rather than automatically ending the duel.

Do not make the match impossible to finish because both organisms are severely damaged.

---

# 15. AMC Integration

Implement the cartridge using AMC's actual current integration contracts.

Respect:

- `AmcGameDefinition`.
- The installed cartridge registry.
- The applicable engine or touch-view lifecycle.
- Existing game status conventions.
- Existing save validation.
- Existing memory-card architecture.
- Existing pause, exit, and reset behavior.

If using a `TouchView`, provide the required state bridge and properly clean it up during unmount.

If using the Canvas engine path, respect the host's existing frame loop and input contract.

Do not create competing animation loops unnecessarily.

Use a stable cartridge ID:

`neurophage`

Create an original SVG cartridge icon representing an abstract organic parasitic organism.

The icon must not contain text.

Do not create a separate save architecture.

Define a small, validated save payload appropriate to the game.

For the initial version, persistent match statistics are sufficient unless active-duel restoration can be implemented safely.

---

# 16. Engineering Structure

Prefer separation of responsibilities.

Suggested internal modules:

```text
10-neurophage/
├── index.tsx
├── types.ts
├── config.ts
├── engine.ts
├── locomotion.ts
├── morphology.ts
├── combat.ts
├── collision.ts
├── venom.ts
├── intelligence.ts
├── renderer.ts
├── arena.ts
├── save.ts
└── tests/
```

Adapt the structure to actual AMC conventions.

Do not create unnecessary abstractions merely to reproduce this directory layout.

Keep simulation logic independently testable.

The rendering layer must not become the authority for combat outcomes or physical state.

Language choice is not restricted unnecessarily. However, any additional language or runtime must demonstrate a concrete benefit and remain compatible with AMC's browser-based environment.

Do not introduce Rust, C++, WebAssembly, or additional dependencies solely for architectural prestige.

---

# 17. Mobile Performance

NEUROPHAGE must remain playable on ordinary mobile devices.

Prioritize:

- Bounded simulation complexity.
- Stable frame timing.
- Reusable objects and buffers.
- Efficient collision calculations.
- Limited procedural detail where it has no gameplay value.
- Minimal unnecessary React rerenders.
- Appropriate device-pixel-ratio handling.
- Clean animation lifecycle.
- Bounded bot decision frequency.

The organic appearance should come primarily from mathematical motion and deformation rather than thousands of expensive particles.

Do not sacrifice responsiveness for visual complexity.

Measure performance where the execution environment permits.

Never claim verified frame rates without actual measurements.

---

# 18. Verification Requirements

Create automated tests for critical behavior.

At minimum, verify:

- Tap movement reaches a valid destination.
- A new destination replaces the old one.
- Enemy targeting generates an intent-detection event.
- Target detection does not guarantee successful evasion.
- Long-distance attacks provide more reaction time.
- Committed attacks can miss.
- Venom is consumed when a venomous attack commits.
- Missed venom attacks still trigger cooldown.
- Ordinary attacks remain available during venom cooldown.
- Limb damage reduces physical traction.
- Asymmetric limb damage affects directional stability.
- Destroyed limbs contribute no propulsion.
- Player and bot follow equivalent physical constraints.
- Poison effects remain bounded.
- Reset restores a valid biological state.
- Victory and defeat are reachable.
- No non-finite values enter simulation state.
- Save payloads satisfy AMC validation requirements.

Test representative simulation conditions at different frame intervals.

Run the repository's applicable validation commands:

```bash
npm run lint
npm test
npm run build
```

Perform browser interaction testing if supported by the environment.

Do not report unperformed tests as successful.

---

# 19. Final Acceptance Criteria

The implementation is successful when:

1. NEUROPHAGE appears as a functional AMC cartridge.
2. The game occupies one large uninterrupted gameplay screen.
3. Movement and combat require only contextual taps.
4. The organism visibly resembles living fluid matter rather than a conventional spider.
5. Its appendages contribute actual mathematical traction.
6. Limb destruction visibly and physically changes locomotion.
7. The enemy detects direct targeting intentions.
8. Careless attacks can be evaded and punished.
9. Venom readiness is communicated by a subtle red ground indicator.
10. The opponent demonstrates meaningful tactical intelligence.
11. Combat is governed by physical contact, distance, timing, and biological condition.
12. Existing AMC cartridges remain unaffected.
13. The game remains responsive and visually coherent on mobile devices.

---

# 20. Execution Authority

You are authorized to make reasonable implementation decisions within the scope of this cartridge.

Treat unspecified numerical values as tunable prototype parameters.

Do not interrupt development merely to request approval for minor mathematical constants, animation parameters, file organization, or balancing decisions.

When a design ambiguity arises, choose the simplest implementation that preserves the fundamental game identity.

Do not expand the scope into unrelated AMC refactoring.

After implementation, provide a concise report covering:

- Implemented mechanics.
- Mathematical and architectural decisions.
- Files created or modified.
- Bot intelligence architecture.
- Verification results.
- Remaining limitations.
- Suggested future improvements.

The objective is not to imitate an existing game.

The objective is to create an original biological combat simulation whose complexity can be experienced through the simplest possible interaction.

**Everything Is Math.**
