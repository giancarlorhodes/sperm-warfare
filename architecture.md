# Sperm Warfare | Battle sandbox architecture

**Status** Approved v0.3 (Phase 1B decisions) · Single-player desktop browser · Mouse and keyboard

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

A central organic obstacle made of two lobes gives each army two routes to the egg (approved in Phase 1B):

- **A short, narrow central channel** between the lobes. Both armies share and contest it.
- **A long, wide flank** around the outside of the army's own lobe. Each army has its own.

The channel is shorter than the flank for both teams from every part of the spawn area. A test checks this on the actual route polylines (channel ≤ 0.9 × flank).

**Mirror by construction.** Only the Blue (left) half of the arena is configured (`src/config/arena.ts`). The simulation derives Red's obstacle circles, lanes and spawn area by mirroring x → width − x. Red unit `n + i` is the exact mirror image of Blue unit `i`, with the same traits and a mirrored position and heading. Fairness therefore comes from the code, not from hand-tuned coordinates.

**Collision geometry.** Each lobe is a union of circles. The renderer draws the same circles, so the visible obstacle matches collision exactly. Filler circles close any enclosed gaps between circles, and a flood-fill test makes sure there are no unreachable pockets that collision push-out could trap a unit in. A player can hold the channel with blockers while escorting racers around the flank. The AI uses the same orders and movement limits.

**Victory.** Only a living Racer touching the egg can win. Resolve simultaneous arrivals on the same tick as a draw. End in a draw if neither side has racers left.

Suggested starting mix is 60% Racers, 15% Blockers, 15% Hunters and 10% Guardians. Keep all balance values in `src/config/`.

| Role     | Autonomous behavior                                                       | Player use                       |
| -------- | ------------------------------------------------------------------------- | -------------------------------- |
| Racer    | Follow the route to the egg and steer away from nearby hunters            | Send a group down the open flank |
| Blocker  | Spread across a short line and slow nearby enemies within a capped radius | Hold the channel                 |
| Hunter   | Pursue the closest enemy racer within range and damage on cooldown        | Intercept a breakout             |
| Guardian | Stay near allied racers and attack approaching hunters                    | Escort a push                    |

**Autonomy and orders.**

- Racers are assigned to lanes **exactly 50/50 per army**. Units are ranked by spawn x plus seeded jitter (`laneMixing`), and the leftmost half take the flank, so the two streams don't criss-cross at the start.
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
- Organic swimming motion with animated flagella.
  - Tails are animated from a procedural sprite atlas: 16 wave phases × 5 curl levels × 2 teams, drawn with a Pixi `ParticleContainer`.
  - Each unit has its own animation phase and beat rate, so no two tails move in sync.
  - Atlas frames sit in power-of-two cells with padding, so frames don't bleed into each other at smaller mip levels.
- A luminous egg in a **neutral pearl/rose** that belongs to neither team, and organic-looking obstacles.
- Navigation lane guides are a **debug overlay only** (`RENDER.debug.showLanes`, off by default). The default view should feel organic.
- Orders, selection and the egg are always readable above effects.

Prioritize smooth movement and battlefield readability. **No expensive post-processing:** no full-screen blur or bloom filters, no per-unit lights. Glow is baked into textures. Swimmers use normal alpha blending so dense crowds keep their colour instead of washing out to white; additive blending is used only for the egg corona and inner glow. When zoomed out, shorten tails and simplify glow. Cap render resolution (`maxResolution`, default 1.5× DPR) because fill rate is the first GPU bottleneck for overlapping glow.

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
- **Step signature (staged).** Phase 1B uses `step(world)`. The `commands` parameter is added in Phase 1C, along with the Command type.
- **Two-pass steering.** Every unit computes its steering from the previous tick's state. All units integrate in a separate pass. Updating positions in the same pass would favour lower IDs, and so one team.
- Break targeting ties by stable unit ID.
- **Data layout.**
  - Store per-unit state in parallel typed arrays: position, previous position, heading and speed (velocity = heading × speed, so units cannot slide sideways), team, role, alive flag, lane, waypoint, and later order, group, health and cooldown.
  - Arrays are introduced in the phase that needs them (staged layout). Each is still preallocated to capacity.
  - Pre-allocate arrays to capacity at match creation. Avoid per-unit allocation in the tick.
  - **Stable unit IDs:** a unit's ID is its array index for the whole match. Dead units are flagged and skipped, never compacted.
- **Determinism.**
  - All randomness comes from the seeded RNG. No `Math.random`, `Date` or `performance.now` in the simulation.
  - Prefer vector maths to transcendental functions (`sin`, `cos`, `atan2`, `exp`), which can differ between JS engines.
  - Repeatability is guaranteed only within the same runtime environment and build. Cross-browser determinism is not claimed without verification.
  - Spawning uses the sequential seeded RNG. Per-tick variation (wander) uses stateless hashed noise keyed by unit and tick, so it doesn't depend on loop order and mirror partners match.
- **Tick-based AI.** The AI evaluates lane pressure every N ticks (default 15, twice per simulated second), never on wall-clock time. Its commands pass through the same command path and are recorded.
- **Navigation and collision (prototype).**
  - Simple obstacle geometry (unions of circles) with direct collision tests.
  - Clearance invariant: a unit's centre stays at least `circleR + unitRadius` from every obstacle circle, and inside the walls inset by `unitRadius`.
  - Collision push-out runs a bounded number of iterations (`collisionIterations`). If a unit is still inside geometry, it falls back to its last valid position and `collisionFallbacks` is counted. Units are never left inside geometry silently.
  - Shared lane waypoints, and a small waypoint graph for move-order paths.
- **Spatial partitioning.**
  - A uniform grid rebuilt each tick with a counting sort (O(n), allocation-free). Query nearby cells and avoid all-pairs scans.
  - Measure dense chokepoints separately, because a crowded cell can still cause quadratic work.
  - Stagger target refreshes across ticks.
  - **Fair neighbour sampling** for separation:
    - each unit keeps the K nearest neighbours (`separationNeighborCap`) among a bounded scan (`separationCandidateCap`);
    - the scan starts at a rotated, hashed offset in each cell, so ascending ID order cannot favour low IDs or one team;
    - ties are broken by hashed ID;
    - units at identical positions push apart in exact opposite directions.
  - Gameplay queries (`queryRadius`: selection, combat, victory) are never truncated.
- **Performance goal:** **p95 simulation tick ≤ 8 ms at 1×** on the main thread. A tick shares its 16.7 ms frame with rendering, so a 16 ms tick could not hold 60 FPS.

### Future-compatible, not implemented yet

These are deferred until profiling or navigation complexity justifies them. The architecture must not block them:

- **Distance field** for obstacle avoidance and push-out. Obstacle queries stay behind one interface in `sim/`.
- **Web Worker simulation** with transferable snapshots. The sim is pure, with no DOM, and state lives in typed arrays.
- **GPU instancing** for the swarm. The renderer reaches units only through a swarm-layer interface fed from typed arrays.
- **Flow fields** for many simultaneous destinations.

### Egg arrival (temporary, Phase 1B; not victory)

- A Racer **arrives** when it reaches the outer edge of the arrival zone (`membraneRadius + orbitBands × bandSpacing`), so incoming swimmers never have to push through the halo.
- Arrived Racers orbit in **orbit bands**, filling the inner bands first. Cyan orbits clockwise and amber counter-clockwise.
- Arrived Racers yield to swimmers: separation is one-way.
- When all bands are full, further arrivals are **absorbed**: they're removed from the grid and from movement, fade into the membrane, and still count as arrived.

> **Phase 1B.2 interim:** orbit bands are not built yet. Every Racer that comes within `membraneRadius + arrivalMargin` is absorbed immediately and hidden by the renderer. Phase 1B.4 replaces this with the bands described above.

### Demo mode, presets and URL parameters (outside the simulation)

- **Demo auto-restart** (`demo.autoRestart`, on by default). Once 90% of Racers have arrived, or after 90 simulated seconds, the app waits a 6-second observation period, then restarts with seed + 1. `resetMatch(world, seed)` reuses every buffer, so repeated restarts don't grow memory. It runs in the app layer, not in the sim.
- **Presets:** `small` 1,000, `medium` 5,000 and `large` 10,000 per army.
  - `scaled` sizing multiplies the racer body and interaction radii by `racerScale`, so large armies fit the arena. Use it for visual play.
  - `fixed` sizing keeps scale-1 dimensions for like-for-like performance comparison. Benchmarks use it by default.
  - Reported measurements always state which sizing was used.
- **URL parameters:** `?preset=small|medium|large&seed=<0..4294967295>`, plus `debug=lanes`. They're validated by a pure parser, and invalid values fall back to the documented defaults with a console warning.

### Simulation approximations

Any approximation that changes individual behavior must be listed here, with its config key.

| Approximation                                                                                             | Scope                    | Config                                                   | Status                                   |
| --------------------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------- | ---------------------------------------- |
| Neighbor cap for local separation                                                                         | Separation steering only | `separationNeighborCap`, `separationCandidateCap` (1B.2) | Implemented (1B.2)                       |
| Bounded collision push-out (exact two-circle crease corner) with last-valid-position fallback             | Obstacle collision       | `collisionIterations` (1B.2)                             | Implemented (1B.2)                       |
| Polynomial (Taylor) rotation for turn-rate limiting (error < 1e-9 rad at the max per-tick angle)          | Heading integration      | (none)                                                   | Implemented (1B.2)                       |
| Positional overlap push, capped at one body radius per tick                                               | Separation               | `overlapPush` (1B.2)                                     | Implemented (1B.2)                       |
| Interim egg arrival: every Racer within `membraneRadius + arrivalMargin` is absorbed (no orbit bands yet) | Egg arrival              | `egg.arrivalMargin` (1B.2)                               | Interim; replaced by orbit bands in 1B.4 |
| Absorption of arrivals beyond orbit-band capacity                                                         | Egg arrival              | `orbitBands`, `bandSpacing` (1B.4)                       | Planned                                  |

Mirror fairness is exact at spawn but not bit-exact over time: positions are stored as Float32 and `x` and `W − x` round independently, and crowd contact amplifies the difference. Measured drift before the armies meet is about 0.04 world units (tested below 0.1, 2% of a body radius); mean arrival times per army agree within 0.1% over 5 seeds (tested within 5%).

Neighbor limits are configurable and apply **only** to local separation. Combat, targeting, selection, victory and other gameplay-critical spatial queries are never silently truncated.

### Rendering (Phase 1B.3)

Rendering lives in `src/render/`, reads the world and never writes it. All values are in `src/config/render.ts`.

- **Procedural swimmer atlas** (`swimmer-atlas.ts`, `atlas-layout.ts`). Every frame is drawn once at startup with Canvas 2D into one power-of-two texture (HIGH: 1024×512, 160 frames = 16 wave phases × 5 curl levels × 2 teams). Cells are 64×32 px with a 4 px transparent gutter. Every frame has the same size and the same head anchor, so a particle changes frame by changing UVs only (`ParticleContainer` with `uvs: true`, `vertex: false`). All frames share one texture source, so the swarm is one draw call.
- **Mip cap.** PixiJS 8.24 on WebGL generates a full mip chain and ignores `lodMaxClamp`. `capMipLevels` sets `TEXTURE_MAX_LEVEL` once after upload (WebGL2 only) to `atlas.maxMipLevel` (2), the deepest level at which the gutter is still at least one texel, so frames never blend into each other.
- **Traveling-wave flagellum** (`flagellum.ts`). `lateral(s) = L·(A·env(s)·sin(2π(k·s − phase)) + curl·B·s²)` with `env(s) = s·(e0 + (1 − e0)·s)`: zero at the head, growing to the tip, the wave travelling head → tip, arc length preserved, periodic in phase.
- **Per-unit animation** (`swim-anim.ts`, render-side state only). Each unit's starting phase and beat frequency (2.4 Hz ± 25%) come from a hash of the match seed and unit ID. The beat slows to 40% when a unit is stationary. Curl follows the simulation's heading change per tick, smoothed with a frame-rate-independent exponential (0.18 s), so tails trail behind turns. Animation time advances only while the fixed-step clock runs (frozen on hidden tabs; steps clamped to 0.1 s).
- **Visual scale** (`swimmer.visualScale`, default 1.35) enlarges sprites only; physics radii are unchanged.
- **Quality levels** (`RENDER_QUALITY`): HIGH (default) and LOW (8 phases, 3 curls, no baked swimmer glow, fewer motes, egg granules and tissue cells, no tissue motion). The simulation never reads render settings; a test runs the default match at both settings and compares state hashes.
- **Obstacle tissue** (`obstacle-art.ts`, `tissue-geometry.ts`, `distance-transform.ts`). The left lobe is baked once and the right lobe reuses the textures mirrored. The outline is the exact union of collision circles, with crease fillets whose radius equals the racer radius (they only cover space no racer body can reach). Shading uses a **render-only Euclidean distance transform**, computed once at startup over the baked mask, so depth shading follows the true outline without internal circle seams. This is **not** the deferred simulation distance field: collision and steering still use the exact circles.
- **Egg** (`egg-layer.ts`): baked corona, zona with follicle-like cells, cytoplasm, nucleus and slowly turning granules. Only the corona and inner glow breathe (6.5 s period); the membrane never changes size.
- **Atmosphere**: a baked background (gradient, mottling, faint cell outlines) and two `ParticleContainer` mote layers (far below the swarm, near above it). Motes are round, desaturated and dim, so they never read as units.
- **Resources.** Every texture and canvas is created at startup; the frame loop allocates no textures or particles. Each layer has `destroy()`, and `main.ts` calls them on hot reload. Estimated GPU texture memory at HIGH ≈ 20.5 MiB (RGBA8 including mips): obstacle tissue 10.3, egg 4.6, background 3.1, swimmer atlas 2.6.
- **Development preview:** `dev/preview.html` (served by `npm run dev` only; the production build includes only `index.html`).

### Measured rendering results (Phase 1B.3)

Measured 2026-12-22 on the same machine as below, in headless Google Chrome 159.0.8154.108 driven over the DevTools protocol, production builds (`vite build`), viewport 1600×900, DPR 1, default seed and population (1,000 per side). FPS and frame times come from a `requestAnimationFrame` log over a 10 s window, and draw calls from wrapping the WebGL draw functions. "Render CPU" is the JavaScript time of the per-frame render update (swarm sync and layer updates), from the HUD p95. It is not GPU time.

| Build                | GPU path                                     | FPS   | Frame p50 / p95 ms | Draw calls / frame | Render CPU p95 |
| -------------------- | -------------------------------------------- | ----- | ------------------ | ------------------ | -------------- |
| 1B.2 (`073a2b1`)     | Intel Arc 140T, ANGLE Direct3D 11 (hardware) | 144.2 | 6.9 / 7.1          | 6                  | not measured   |
| 1B.3 HIGH            | Intel Arc 140T, ANGLE Direct3D 11 (hardware) | 144.2 | 6.9 / 7.1          | 7                  | 0.20 ms        |
| 1B.3 LOW             | Intel Arc 140T, ANGLE Direct3D 11 (hardware) | 144.2 | 6.9 / 7.1          | 6                  | 0.10 ms        |
| 1B.3 HIGH, 2560×1440 | Intel Arc 140T, ANGLE Direct3D 11 (hardware) | 143.9 | 6.9 / 7.2          | 7                  | 0.20 ms        |

- Every hardware run is capped at the 144 Hz display refresh rate, so these runs show **no measurable regression** but do **not** measure GPU headroom.
- Software rendering (SwiftShader) runs at 13–17 FPS for every build, dominated by CPU pixel fill, and are not used as performance evidence.
- JS heap (hardware runs): 4 s after load, 1B.3 is about 8 MiB higher than 1B.2 (15.7 vs 6.9 MiB) because of transient bake buffers. At 40 s they are comparable (1B.3 HIGH 5.8, LOW 5.5, 1B.2 6.2 MiB). No growth was observed in a 40 s window; longer sessions are not yet measured.
- **Still requires human verification:** a headed browser on your own monitor (60 Hz and high-refresh), 5,000 and 10,000 per side (no URL preset switch until 1B.4), and a long-running session for memory.

### Measured benchmark results

Headless Node only (`npm run bench`); **not** browser or GPU measurements. Machine: Intel Core Ultra 9 285H, Windows 11, Node v25.1.0. Seed 20261221; 60 warm-up + 300 measured ticks; fixed sizing unless stated. Measured 2026-12-21 at Phase 1B.2 (uncommitted working tree on top of `173650b`).

| Scenario           | Units/side | p50 tick ms | p95 tick ms | max tick ms | Separation candidates per unit | Collision fallbacks |
| ------------------ | ---------- | ----------- | ----------- | ----------- | ------------------------------ | ------------------- |
| Open field         | 1k         | 1.13        | 1.84        | 2.65        | 13.8                           | 0                   |
| Open field         | 5k         | 8.78        | 11.61       | 14.49       | 36.0                           | 0                   |
| Open field         | 10k        | 20.90       | 25.94       | 46.77       | 47.3                           | 0                   |
| Bottleneck         | 1k         | 1.66        | 2.19        | 7.91        | 24.0                           | 0                   |
| Bottleneck         | 5k         | 11.33       | 14.05       | 17.74       | 49.9                           | 0                   |
| Bottleneck         | 10k        | 23.90       | 28.83       | 35.65       | 58.1                           | 0                   |
| Egg (interim)      | 10k        | 0.64        | 15.08       | 19.85       | 47.3                           | 0                   |
| Open field, scaled | 10k        | 14.53       | 19.12       | 22.49       | 24.9                           | 0                   |
| Bottleneck, scaled | 10k        | 20.84       | 26.07       | 42.56       | 38.6                           | 0                   |

- **Re-run at Phase 1B.3 (2026-12-22):** the simulation source is unchanged. Route timing and every neighbour, fallback and arrival counter are identical; tick times are within run-to-run noise (for example 1k scaled: open p95 1.18 ms, bottleneck p95 2.03 ms; Codex measured 1.67 ms and 2.74 ms independently).
- 1k per side is well inside the 33 ms tick budget. 10k per side does **not** meet the 8 ms p95 goal yet (Phase 1D optimisation; see TASKS 1D-02).
- Route timing, default match (1k/side, scaled): channel mean 18.4 s (route ≈ 2,211 wu), flank mean 31.0 s (route ≈ 3,638 wu); all 2,000 arrived by 41.5 s; mean speed ≥ 97% of max on both routes (no measurable congestion at 1k). Identical for both armies.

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
