---
name: amc-game-intelligence
description: "Develop fair bounded game bots, wildlife behavior, decision logic and local AI without unnecessary model or network dependencies."
---


# Game intelligence
Locate the actual AI before designing: `03-serpent-grid/wildlife.ts` and `wildlife.test.ts`, `04-chess/chessLogic.ts` / `stockfishClient.ts` / `chessSearch.worker.ts`, `08-ludo/ludoAi.ts` / `ludoLogic.ts`. These paths were found in the baseline; inspect implementation before changing them. Cat Burglar enemy logic is game-local. Do not assume a universal bot engine exists.

1. Specify legal actions, observations, constraints, decision frequency, difficulty goal and failure behavior. A difficult opponent should still obey the same applicable rules; avoid omniscience or impossible movement unless explicitly intended and documented.
2. Prefer bounded deterministic methods (state machine, utility score, search, grid pathfinding) chosen per game. Separate deciding from executing. Use seeded randomness for reproducible scenarios where appropriate. Limit search nodes/time and replan rate; give a safe legal fallback. Do not block the render thread with expensive search; evaluate worker use.
3. Serpent Grid save contract includes optional wildlife state: species ashen/amethyst/obsidian, memory/history, mode hunt/forage/evade/leave, RNG and timers. Preserve schema and valid segment positions. Separate visual interpolation from legal grid positions. Do not change lunge, consumption or collision rules without checking current behavior.
4. Chess and Ludo: legal moves, turns, terminal state and player count must be respected. Cancel stale worker responses or bot timers after restart/unmount; keep local multiplayer and private information boundaries intact.
5. Test traps, no legal action, tie-breaking, reproducible seeds, fairness, difficulty and bounded worst-case decision cost. Use counters or benchmarks instead of claiming a bot is smarter by intuition.
