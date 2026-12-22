# Sperm Warfare | Battle sandbox architecture

**Status** Approved v0.2 · Single-player desktop browser · Mouse and keyboard

Sperm Warfare is a browser-based real-time strategy game featuring massive autonomous microscopic armies, science-inspired mechanics and a dark, cinematic, bioluminescent visual aesthetic.

Can a player spot a threat, redirect a swarm and understand why a lone racer got through? Test that before investing in a campaign. Specialized combat roles are speculative fiction. Use currents, movement and limited energy for biological inspiration.

## Population targets

| Stage             | Units per army | Status |
| ----------------- | -------------- | ------ |
| Initial prototype | 1,000          | Target |
| Beta              | 10,000         | Target |
| Long-term stretch | 100,000        | Target |

These are performance targets, not measured results. Each must be validated by benchmarking (see Delivery). Counts refer to simulated individuals.

## First playable match

**Arena.** A 4000 × 2400 world-unit landscape arena. Both armies enter from the lower portion: **Blue (cyan) from the lower left**, **Red (amber) from the lower right**. One luminous egg sits near the **upper centre**. Both armies compete for the same destination.

A central organic obstacle splits each army's route into a **short, narrow channel** and a **longer, wider flank**. The layout is mirrored left-to-right about the vertical centre line, so each team's channel and flank are exact mirror copies and neither team has an inherent starting advantage. A player can hold the channel with blockers while escorting racers around the flank. The AI uses the same orders and movement limits.

**Victory.** Only a living Racer touching the egg can win. Resolve simultaneous arrivals on the same tick as a draw. End in a draw if neither side has racers left.

Suggested starting mix is 60% Racers, 15% Blockers, 15% Hunters and 10% Guardians. Keep all balance values in `src/config/`.

| Role     | Autonomous behavior                                                       | Player use                       |
| -------- | ------------------------------------------------------------------------- | -------------------------------- |
| Racer    | Follow the route to the egg and steer away from nearby hunters            | Send a group down the open flank |
| Blocker  | Spread across a short line and slow nearby enemies within a capped radius | Hold the channel                 |
| Hunter   | Pursue the closest enemy racer within range and damage on cooldown        | Intercept a breakout             |
| Guardian | Stay near allied racers and attack approaching hunters                    | Escort a push                    |

**Autonomy and orders.**

- Racers are assigned to lanes **50/50, chosen by the seeded RNG**.
- Player commands take priority over autonomous behavior, except collision avoidance and essential movement constraints (separation, obstacle and arena bounds, speed and acceleration limits). Those always remain active.
- After a player-issued move order completes, units **automatically resume their autonomous role**. A Racer then rejoins the route to the egg from where it is.
- A move order creates a **group**. The group shares one path through the waypoints. Each unit gets an individual **arrival slot**, its offset from the group centroid, compressed so the formation fits within a radius proportional to √n. Units go to their slots instead of piling onto one point.
- A unit's order completes when it reaches its slot, or when it stalls beyond a configurable timeout.

**Controls.** Drag to select friendly units. Right-click to move, H to hold, A to resume autonomous behavior. Wheel zooms around the cursor, middle-drag pans, Space pauses. Provide 0.5×, 1×, 2× and restart controls. Show selected composition, survivors, casualties and a clear match result. Hold allows attacks in reach without pursuit.

Add energy and currents after the first combat test. Sprinting costs energy, drifting conserves it. Defer fog, staggered arrivals, immune hazards, extra roles, multiplayer, Android packaging and the evolutionary campaign. Later, campaign traits can supply match configuration without changing the simulation loop.

## Visual direction

The first prototype already shows the intended identity:

- Dark microscopic environment with subtle drifting particles, where affordable.
- Cyan (Blue) and amber (Red) glowing armies with distinct silhouettes by role.
- Organic swimming motion with animated flagella. Tails are animated by atlas frames with a per-unit phase, not trail histories.
- A luminous egg and organic-looking obstacles.
- Orders, selection and the egg are always readable above effects.

Prioritize smooth movement and battlefield readability. **No expensive post-processing:** no full-screen blur or bloom filters, no per-unit lights. Glow is baked into textures and drawn with additive blending. When zoomed out, shorten tails and simplify glow. Cap render resolution (`maxResolution`, default 1.5× DPR) because fill rate is the first GPU bottleneck for overlapping glow.

## Stack and boundaries

Use TypeScript in strict mode, Vite, PixiJS v8 with WebGL (explicitly `preference: 'webgl'`), plain HTML/CSS for the HUD, Vitest for simulation tests, and ESLint plus Prettier. Ship static files with relative asset paths (`base: './'`). No accounts, database or game server required. Commit the npm lockfile.

Keep browser APIs and PixiJS out of the simulation so tests and benchmarks run without graphics. ESLint and a boundary smoke test enforce this.

| Path        | Responsibility                                                                            |
| ----------- | ----------------------------------------------------------------------------------------- |
| src/main.ts | Wiring only: load configuration, start match, connect input, loop, simulation and drawing |
| src/config/ | All balance, arena, population-preset, performance and render settings                    |
| src/sim/    | Seeded RNG, typed arrays, spatial grid, navigation, movement, roles, combat, victory      |
| src/ai/     | Tick-based opponent decisions, issuing group orders through the command path              |
| src/loop/   | Fixed-step clock, interpolation alpha, catch-up cap, command recorder and replay          |
| src/input/  | Screen-to-world conversion, selection, command queue                                      |
| src/render/ | Camera, batched swarm layer, arena, egg, glow, tails and selection indicators             |
| src/ui/     | DOM controls, match summary and performance counters                                      |
| tests/      | Seeded scenarios, determinism, command priority, combat, spatial queries, boundaries      |
| bench/      | Headless Node benchmarks for simulation ticks                                             |

**Import rules.**

- `sim` imports only `sim` and `config`.
- `ai` reads `sim` and only emits commands.
- `render` and `ui` read world state and never mutate it.

### Runtime contract

- `createMatch(config, seed)` returns a world, and `step(world, commands)` advances exactly one tick. The renderer reads world state without mutating it. Human and AI orders carry a tick, team, unit IDs, order kind and an optional world-space target.
- **Fixed 30 Hz simulation** with a frame-time accumulator. Render independently with `requestAnimationFrame`.
  - Clamp large frame deltas and cap catch-up at a configurable number of ticks per frame. Report lag.
  - Pause on hidden tabs. Record the seed and tick-stamped orders for reproducing bugs.
- **Render interpolation.** The world keeps previous and current positions. The renderer blends them by `alpha = accumulator / tickDuration`, so 30 Hz simulation looks smooth at 60–144 Hz.
- Each tick runs these steps in order:
  1. Apply orders.
  2. Rebuild the spatial grid.
  3. Choose targets.
  4. Compute steering.
  5. Integrate movement.
  6. Resolve queued damage simultaneously.
  7. Check victory.
- **Two-pass steering.** Every unit computes its steering from the previous tick's state. All units integrate in a separate pass. Updating positions in the same pass would favour lower IDs, and so one team.
- Break targeting ties by stable unit ID.
- **Data layout.**
  - Store per-unit state in parallel typed arrays: position, previous position, velocity, team, role, alive flag, order, group, lane, waypoint, health and cooldown.
  - Pre-allocate arrays to capacity at match creation. Avoid per-unit allocation in the tick.
  - **Stable unit IDs:** a unit's ID is its array index for the whole match. Dead units are flagged and skipped, never compacted.
- **Determinism.**
  - All randomness comes from the seeded RNG. No `Math.random`, `Date` or `performance.now` in the simulation.
  - Prefer vector maths to transcendental functions (`sin`, `cos`, `atan2`, `exp`), which can differ between JS engines.
  - Replays are guaranteed on the same browser and engine.
- **Tick-based AI.** The AI evaluates lane pressure every N ticks (default 15, twice per simulated second), never on wall-clock time. Its commands pass through the same command path and are recorded.
- **Navigation and collision (prototype).**
  - Simple obstacle geometry (circles and capsules) with direct collision tests.
  - Shared lane waypoints, and a small waypoint graph for move-order paths.
- **Spatial partitioning.**
  - A uniform grid rebuilt each tick with a counting sort (O(n), allocation-free). Query nearby cells and avoid all-pairs scans.
  - Measure dense chokepoints separately, because a crowded cell can still cause quadratic work.
  - Stagger target refreshes across ticks.
- **Performance goal:** **p95 simulation tick ≤ 8 ms at 1×** on the main thread. A tick shares its 16.7 ms frame with rendering, so a 16 ms tick could not hold 60 FPS.

### Future-compatible, not implemented yet

These are deferred until profiling or navigation complexity justifies them. The architecture must not block them:

- **Distance field** for obstacle avoidance and push-out. Obstacle queries stay behind one interface in `sim/`.
- **Web Worker simulation** with transferable snapshots. The sim is pure, with no DOM, and state lives in typed arrays.
- **GPU instancing** for the swarm. The renderer reaches units only through a swarm-layer interface fed from typed arrays.
- **Flow fields** for many simultaneous destinations.

### Simulation approximations

Any approximation that changes individual behavior must be listed here, with its config key.

| Approximation                     | Scope                    | Config                                  | Status  |
| --------------------------------- | ------------------------ | --------------------------------------- | ------- |
| Neighbor cap for local separation | Separation steering only | `neighborCap` (to be added in Phase 1B) | Planned |

Neighbor limits are configurable and apply **only** to local separation. Combat, targeting, selection, victory and other gameplay-critical spatial queries are never silently truncated.

## Delivery and acceptance

### Milestone 1 — Movement demo

1. **Phase 1A: project foundation.**
   - Git, documentation and the Vite/TypeScript scaffold.
   - ESLint, Prettier and Vitest.
   - The directory structure and a PixiJS full-browser dark canvas.
   - A meaningful smoke test.
   - Verified dev server, lint, tests and build.
2. **Phase 1B: living battlefield.**
   - Seeded simulation, the arena and egg, and two armies of 1,000 Racers.
   - Autonomous movement, animated swimming, spatial partitioning and collision avoidance.
   - Render interpolation and a basic performance HUD.
3. **Phase 1C: player interaction.**
   - Camera movement and cursor-centred zoom.
   - Drag selection, move orders, formation movement and resume.
   - Pause, restart and victory.
   - Acceptance: moving a selected group changes its route, and restart restores the initial positions.
4. **Phase 1D: performance and review.**
   - Rendering stress tests (10k, 50k and 100k per side, render-only).
   - Simulation benchmarks.
   - Performance measurements and regression tests.
   - Documentation updates and the Codex review handoff.

### Later milestones

2. **Battle sandbox.**
   - Add the other roles, health, AI, hold, speed controls and casualties.
   - Test that a Guardian can stop a Hunter, a dead Racer cannot win, and a non-Racer crossing the egg does nothing.
   - Play both lanes and check that a deliberate flank can change the outcome.
3. **Scale test.**
   - Run 60-second open-field and bottleneck scenarios at 1k, 5k and 10k per side after warm-up.
   - Record browser, device, resolution, seed, p95 tick time, frame time and peak population.
   - Aim for 60 FPS and a p95 tick ≤ 8 ms at 1× on the reference laptop.
   - Share the highest smooth preset and label larger ones experimental.
4. **Stretch goal.**
   - Test 25k, 50k and 100k per side.
   - If drawing dominates, try instanced geometry and distant swarm rendering.
   - If simulation dominates, benchmark a worker with transferable snapshots.
   - Disclose any approximations that change individual behavior.

### Claude Code and Codex workflow

- **Claude Code** is the primary implementation agent for Milestone 1.
- **Codex** is the independent code reviewer, performance reviewer and testing agent. It reviews diffs against the acceptance criteria, runs tests and the production build, and reports reproducible issues. After handoff it may add regression tests or fix one issue at a time.
- Only one agent modifies a given file at a time. Keep changes small and reviewable.
- Tasks are not marked DONE until their acceptance criteria have been verified. See TASKS.md.
- Agents never commit, push, create remotes or deploy. The human reviews and commits each working phase. The primary branch is `main`.
- Shared agent instructions live in AGENTS.md. CLAUDE.md imports them and adds Claude-specific notes. Keep this document as the shared design reference.

### Fast beta distribution

npm scripts: `dev`, `test` (vitest run), `build` (`tsc --noEmit` followed by `vite build`), `lint`, `format`, `bench` and `preview`.

1. Run `npm test` and `npm run build`. Preview `dist` locally with `npm run preview`.
2. Check a fresh browser load, play through a win and restart.
3. **Only after explicit approval to publish**, upload only `dist` to Netlify Drop and open the resulting URL in a second browser. Treat the URL as public.
4. Ask testers which order felt unclear, what decided the match and when the game slowed down. Include build ID, device and unit count in feedback.

Start with desktop testers. If phone access becomes important, test touch selection, tap-to-command, pinch zoom and lower population presets in Android Chrome before considering native distribution.

References: [Vite static deployment](https://vite.dev/guide/static-deploy.html) · [Netlify manual deploys](https://docs.netlify.com/deploy/create-deploys/) · [Google Play testing](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en) · [Human sperm interaction study](https://pubmed.ncbi.nlm.nih.gov/10643078/)
