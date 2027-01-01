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

**Controls.** Drag to select friendly units. Right-click to move, H to hold (H is reserved for Hold since 1C.1; help moved to `?`), A to resume autonomous behavior. Wheel zooms around the cursor, middle-drag pans, Space pauses. Provide 0.5×, 1×, 2× and restart controls. Show selected composition, survivors, casualties and a clear match result. Hold allows attacks in reach without pursuit.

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
- **Step signature.** `step(world, commands = NO_COMMANDS)` (Phase 1C.1). Calls without commands behave exactly as the Phase 1B `step(world)`. Command application happens before the snapshot and grid rebuild (step 1 above).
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

### Egg arrival: demonstration orbit bands (Phase 1B.4; not victory)

Implemented in `src/sim/arrival.ts`, configured in `src/config/arrival.ts`. This is a **demonstration arrival policy**, deliberately separate from the future competitive rule ("a living Racer touching the egg membrane wins", Phase 1C). The arrival radius below must not be reused as a victory radius. Victory will be a separate check against `membraneRadius`, so competitive rules need no change to movement or orbits.

- **States:** `SWIMMING` → `ORBITING` or `SWIMMING` → `ABSORBED`. Each transition happens once and is never reversed. The `alive` flag is unchanged (no combat semantics).
- **Arrival:** a swimmer arrives when its centre is within `arrivalRadius = membraneRadius + orbitBands × bandSpacing` (165 + 4 × 18 = 237 wu). This is the zone's **outer** edge, so incoming swimmers never push through the halo.
- **Bands:**
  - Four bands, centred at `membraneRadius + (b + ½) × bandSpacing`.
  - Capacity per band = ⌊2πr / (slotSpacing × racerScale)⌋, **split evenly between the teams**. At default sizing that's 166 orbit slots per team (332 total); 279 per team at 5k (scaled) and 372 at 10k.
  - A team's arrivals fill its innermost band with room first.
  - Because each team has its own quota, one team's arrivals can never take the other's slots, and processing units in ascending ID order (Blue first) cannot favour Blue. A test arrives mirror partners in the same tick with exactly one slot missing for each team.
- **Orbit motion (kinematic):**
  - Each orbiting unit stores a unit vector from the egg centre. Every tick it rotates by a small per-unit angle, using polynomial cos/sin (no trig). Cyan rotates clockwise on screen and amber counter-clockwise; mirror partners are exact mirror images.
  - The radius eases from the entry point towards the unit's band (7% of the remaining gap per tick), and the orbit speed ramps up over 36 ticks, so there is no teleport and no sudden turn.
  - The heading turns towards the direction of motion at the unit's normal turn rate.
  - Organic variation comes from per-unit speed (±30%), a fixed radial offset (±0.32 band) and a slow radial wobble (value noise), all from the unit's noise key.
- **No interference:**
  - Orbiting units stay in the spatial grid, so they remain visible to future gameplay queries.
  - **Separation sampling ignores every non-swimming unit**, so the halo never pushes or deflects an incoming swimmer (tested: a swimmer reaches the zone on the same tick with and without a full halo). This is the "orbiters yield" rule in its simplest form. It is not complete independence: skipped orbiters still occupy grid cells and the candidate budget, so they can change **which** swimmers a nearby swimmer samples (listed under Simulation approximations).
  - Every grid entry examined, including skipped orbiters, counts towards `separationCandidateCap`, so a swimmer next to halo cells packed with orbiters still scans a bounded number of entries (tested). The bench's candidate counters include these skipped entries.
  - Orbiters have no pairwise interactions at all, so the work per orbiter is O(1). The orbit pass still iterates over the whole capacity each tick, so it is O(capacity), not strictly O(orbiting).
  - The zone is open water (tested clear of obstacles and walls by a margin), so orbiters skip collision.
- **Overflow absorption:** when a team's quota is full, the arrival becomes `ABSORBED`:
  - speed 0, removed from the grid, skipped by every per-tick pass;
  - its `arrivalTick` is recorded;
  - the renderer moves it 60% of the way to the egg centre and fades it out over 1.2 simulated seconds (`RENDER.absorb`).
- **Accounting (tested every tick):**
  - per team, population = swimming + orbiting + absorbed;
  - arrived = orbiting + absorbed;
  - each unit is counted exactly once, and the per-lane arrival statistics are unchanged in meaning.
- **State hash:**
  - `hashWorld` keeps its Phase 1B.2 field list, so its pinned value (default seed, 300 ticks, before any arrival) still proves that pre-arrival navigation is unchanged.
  - `hashArrival` fingerprints the orbit state and counters; determinism and reset tests check both.
- **Measured effect on the default race** (seed 20261221, 1k/side):
  - First arrival is at 13.4 s instead of 13.8 s, and the last at 41.0 s instead of 41.5 s, because the arrival zone is 52 wu larger.
  - 90% have arrived by 33.7 s.
  - At the end, 166 units orbit and 834 are absorbed per team, identical for both.

### Demonstration lifecycle, controls and settings (app layer, Phase 1B.4)

None of this lives in `src/sim/`. The simulation remains a pure function of (config, seed, tick count).

- **Playback speed** (0.25×, 0.5×, 1×, 2×):
  - Speed scales how fast real time fills the fixed-step clock's accumulator, so how many **fixed 1/30 s ticks** run per second. The tick length and every velocity are unchanged, and the same seed and tick count give identical state at every speed (tested with irregular frame times).
  - The catch-up cap scales with speed.
  - Render animation time advances by real dt × speed, and by 0 while paused.
- **Pause reasons** (`src/app/pause.ts`):
  - The simulation runs only while none of `manual`, `hidden` (tab not visible) and `settings` (panel open) is active.
  - A hidden tab can't override a manual pause, and closing settings returns to the previous state.
  - Resuming resets the clock's frame time, so there is no catch-up burst. Phase 1C can let the player issue orders while `manual` is active.
- **Lifecycle** (`src/app/lifecycle.ts`):
  - `running` → `observing` when arrived ≥ 90% of the total population or simulated time ≥ 90 s.
  - After 6 simulated seconds of observation, the app restarts with `nextSeed` = seed + 1, wrapping from 2³²−1 to 0. Orbits and late arrivals continue during observation.
  - With auto-restart off, the cycle ends in `complete` ("Cycle complete"). The simulation keeps running (orbits continue) until the user restarts; it does not stop all animation.
  - Everything is counted in ticks, so pause and speed apply automatically.
- **Restart and resources:**
  - A normal restart calls `resetMatch` (same buffers), `swarm.reset` (re-seeds tail animation, clears fades), `clock.reset` (partial tick, frame history and the dropped-tick total), `lifecycle.reset` and clears the timing statistics.
  - A **population** change creates a new world and new swarm particles but reuses the swimmer atlas.
  - A **quality** change rebuilds the atlas and visual layers. It renders one frame with the new layers before destroying the old textures, so the GPU never samples freed textures.
  - The Pixi application, ticker callback and DOM listeners are created once.
  - Verified in the browser: 50 consecutive restarts leave the stage node count, HUD DOM node count and particle count unchanged, with +0.04 MiB heap. Six quality rebuilds leave the stage node count unchanged.
- **Settings** (`src/app/settings.ts`):
  - The panel edits a draft. Apply commits the whole draft; Cancel or Escape discards it.
  - `diffSettings` decides what to do:
    - population → new world and restart;
    - seed → restart;
    - quality → visual rebuild without a restart;
    - speed, auto-restart, lane guides, statistics → live.
- **URL parameters** (`src/config/url.ts`, pure):
  - `preset`, `seed`, `quality`, `speed`, `debug=lanes,stats`, `autorestart`.
  - Every value is checked against a closed set or range; there is no free population count, so a URL can never request an unbounded allocation.
  - Invalid values fall back to the default with one console warning.
  - The app keeps the address bar in sync (`history.replaceState`, defaults omitted), so a copied URL reproduces the current match.
- **Keyboard** (`src/app/keys.ts`):
  - Space, R, N, S, ?, D, F, Escape. Match mode adds Ctrl/Cmd+A (select all) and A (resume autonomy); N is simulation-only.
  - Ignored while typing in a form field, with Ctrl/Cmd/Alt held, or on auto-repeat.
  - Space on a focused button presses that button (standard keyboard activation) instead of toggling pause; letter shortcuts still work.
  - The speed control is a radio group with one tab stop and arrow / Home / End keys. Help and settings are modal dialogs (`aria-modal`): Tab and Shift+Tab stay inside them, Escape closes them and focus returns to the control that opened them.
  - **H is reserved** for Hold (`RESERVED_KEYS`) and does nothing yet; help is on `?` in both modes (resolved in 1C.1).
- **HUD** (`src/ui/hud.ts`, plain DOM and CSS, no framework):
  - Team panels, title, clock, speed and status, and a bottom control bar.
  - A developer overlay (`D`, off by default).
  - Help and settings panels with focus handling, ARIA labels and tooltips.
  - All elements are created once and updated at 4 Hz, writing only changed values.
  - No `backdrop-filter`: blurring the live canvas would be a full-screen post-process.
  - The renderer fits the arena **between** the top and bottom bars (`setInsets`), so the HUD does not cover the battlefield at normal sizes. A `ResizeObserver` keeps the insets correct when the bars wrap on narrow screens. The insets are capped (top 40%, bottom 30% of the height), so on extreme layouts the bars can overlap the arena edge; clearance is not absolute.
- **Presets:** `small` 1,000, `medium` 5,000 and `large` 10,000 per army. Medium and large are labelled **experimental** in the UI.
  - `scaled` sizing (the game) multiplies the racer body, interaction radii and orbit slot spacing by `racerScale`, so large armies fit the arena.
  - `fixed` sizing keeps scale-1 dimensions for like-for-like performance comparison. Benchmarks report both.
- **Lane guides:** `?debug=lanes` or the settings checkbox (off by default).
- **Phase 1C readiness:**
  - The app already separates the mode label (`Simulation`) and the demo status from the simulation.
  - Start, win and loss states can be added as further `DemoPhase`-like states in the app layer.
  - Player commands will enter through `step(world, commands)` as planned.

### Player match (Phase 1C.1, Checkpoint A)

Entry: `?mode=match`. Simulation (the default URL) is unchanged; the menu arrives in Checkpoint C.

- **Rules as config** (`src/config/rules.ts`). `MatchConfig.rules` is `SIM_RULES` (`arrival: 'demo'`, `commands: false`) or `MATCH_RULES` (`arrival: 'competitive'`, `commands: true`, `timeLimitSeconds: 300`). `step()` branches once per tick on `rules.arrival`: demo runs orbits and arrivals exactly as in 1B.4, competitive runs `checkVictory`. Movement, steering, collision and the grid are shared code for both modes and both teams.
- **Tick order** (competitive): return if decided → apply commands → snapshot → grid → steering → integrate → `updateOrders` → `tick++` → `checkVictory`.
- **Commands** (`src/sim/commands.ts`): `{ tick, seq, team, kind: CMD_MOVE | CMD_RESUME, ids, x, y }`.
  - Applied when `cmd.tick === world.tick`, in (seq, array index) order, so a later command supersedes an earlier one whatever the array order. Other ticks are counted in `commandsRejected`.
  - The whole command is rejected when commands are disabled, the match is decided, the team or kind is invalid, or the target is not finite.
  - IDs are normalised in place (ascending, unique). Each ID must be in range, on `cmd.team`, alive and swimming; others count as `OUTCOME_INVALID`. An army can never order enemy units.
  - App side (`src/input/command-queue.ts`): the queue's team is fixed (Blue). `issue` copies, sorts and dedupes the selection, so later selection changes cannot alter pending or logged commands. `take(tick)` hands commands to `step` and records them in the `CommandLog` (`src/loop/recorder.ts`, capped at `maxLoggedCommands`; on overflow it is flagged incomplete and `replay()` refuses it).
- **Move orders** (`src/sim/orders.ts`), direct movement in Checkpoint A:
  - The destination is clamped to the walls and, if inside tissue, projected to the nearest clear point (radial projection onto each expanded circle plus the pairwise crease intersections). The marker shows the adjusted point.
  - A group is allocated from a preallocated pool (`maxGroups`). Members and hex-lattice slots (`formationSpacing` × `racerScale`, hashed jitter) are sorted on the axis across the approach direction, then each slot is pulled towards the destination until clear.
  - Steering changes only the **seek target** (the slot instead of the lane waypoint). Wander, separation, avoidance and all movement limits stay active.
  - Anti-circling: desired speed drops to `ω·d/2` only when the slot is inside the turning circle (`d < turnCircleFactor·v/ω`) **and** more than 45° off-heading. A unit heading through its slot never slows.
  - Completion: within `arriveTolerance`, or past the slot's plane (normal = issue position → slot) **and** within `settleR = max(settleTolerances·arriveTolerance, group settle disc)`. A unit can never complete far from its slot.
  - Stuck: progress is the best distance to the slot, sampled every `stuckWindowTicks` (3 s). A window with less than `stuckMinProgress` (12 wu) improvement is a strike. A unit with a strike within `settledTolerance` (36 wu) of its slot has settled (COMPLETED); this bound is deliberately independent of `settleR`, which grows with √(group size) (≈ 266 wu for 1,000) and applies only after passing the plane. `stuckWindows` (2) consecutive strikes → STUCK. A regression test (Ctrl+A → (1560, 1840), the 1C.1-A review finding) checks that every COMPLETED is within the near-slot bound or past the plane. Sliding round a lobe counts as progress (tested).
  - Timeout after `orderTimeoutSeconds` (30).
  - Outcomes: COMPLETED, SUPERSEDED, CANCELLED (A key), STUCK, TIMEOUT, INVALID, counted in `orders.outcomes` (dev overlay). Every outcome except SUPERSEDED returns the unit to autonomy.
  - Counters: `orders.active` counts every unit with an order, including internal recovery moves (it gates the order pass). `orders.activeMoves[team]` counts player Move orders only and is what the HUD shows as "under orders" (O(1), no population scan). Both are maintained at assignment and detach; tests compare them with a brute-force count every tick.
  - `orderedSince[i]` records the tick of a unit's last order, for the result's route description.
  - **Known limitation:** no path planning. A straight line into a concave crease between lobe circles ends STUCK; the unit then recovers (below). Checkpoint B adds the navigation graph.
- **Resume autonomy:** the unit picks the lane waypoint minimising distance + remaining route length (`laneSuffix`), among waypoints it can see with `radius + resumeSightMargin` clearance; ties prefer the current lane, then the lane whose incoming segment passes closest. So a unit never returns to an earlier waypoint unnecessarily.
  - If no waypoint is in sight, the unit gets an internal **recovery move** (`ORDER_RECOVER`, not a player order and not counted as an outcome) to a static rim point that sees a waypoint: 8 points round each obstacle circle, plus one **crease mouth** per circle pair (walked outward along the crease bisector until it sees a waypoint). The leg out to the rim only has to stay no closer to tissue than the unit already is. On arrival it resumes again. Only if no rim point is reachable is the cheapest waypoint used blind.
- **Victory** (`src/sim/victory.ts`): each living swimming racer's **segment** from the previous to the current position (both valid after collision) is tested against a circle at the egg of radius `membraneRadius + racer.radius`. Contacts are counted per team over the whole tick: one team → that team wins; both → DRAW. Also DRAW when neither team has a swimmer, or at the time limit. After a result, `step` is a no-op. The demo arrival zone is never consulted.
- **Hashes:** `hashWorld` is unchanged (pins `1073235744` and `1866876105` hold in Simulation mode); `hashOrders` covers order, group and outcome state (since A.1.3 Stage 5 also the F1 `paired` flag: a schema change); `hashResult` covers the result.
- **App layer** (no sim mutation):
  - `render/camera.ts`: one transform pair in CSS px for rendering, selection, orders and markers. DPR never enters gameplay maths. Fit-only in A (zoom and pan in B).
  - `input/selection.ts`: a linear scan over **displayed** (interpolated) positions with the last frame's alpha, so selection matches the picture even though the grid is one tick stale. Pick radius is in screen px; ties go to the lower ID; never truncated.
  - `input/pointer.ts`: click vs box by `dragThresholdPx`; right button orders; pointer capture; cancel aborts cleanly.
  - `input/battlefield-input.ts` (DOM-free): turns gestures into controller actions and drives the drag box and order ping. A match restart or new world calls `reset()`, which cancels any gesture in progress and clears the box and ping, so a release from before the restart can never change the new match's selection or issue an order (tested).
  - `app/match-lifecycle.ts`: briefing (paused at tick 0, 0.5×) → running → ended. Restart clears selection, queue, log, orders, markers and result.
  - Overlays: selection rings in one ParticleContainer, drag box and destination / queued markers as Graphics redrawn on change. (1C.1A.1 adds ring tiers, ordered pips and straight order lines; see below.)
  - The result banner shows the outcome, the winner's simulated time and route. It never shows a margin, because the match freezes at the first contact and the loser's time is not measured. (1C.1A.1 replaces it with the result summary below.)
- **Gameplay gate** (`tests/gameplay/playtest.test.ts`, real selection and command pipeline, seed 20261221, camera 1600×900): untouched → DRAW at tick 418; box over the right part of the Cyan spawn (world 1300–1720 × 2000–2360), Move to (2000, 1500) → VICTORY at 410 (8/8 probe seeds); Ctrl+A, Move to (330, 1300) → DEFEAT at 418. Reproduced in a browser with real CDP mouse events. The gate never writes simulation state, not even in helpers. Margins (how far ahead the winner was) need stepping past the result, so they live only in the separate analysis tool `bench/margins.ts` (`tsx bench/margins.ts`), which is not part of `npm test`.

### Gameplay readability (Phase 1C.1A.1)

Response to Human Playtest 01 (controls A; experience D: clarity, readability, agency and strategy low). **No simulation change**: everything below reads world state in the app and render layers. Pins, hashes and the G1–G3 gate are untouched by construction.

- **Guide panel** (`src/ui/hud.ts`, `.guide`): the mission card and the modal Help dialog are merged into one docked, **non-modal** panel on the left (`role="complementary"`, no backdrop, no focus trap). `?`, the Help button, `Esc` and × toggle it. It never changes pause state, and its pointer events stop at the DOM, so they never reach the canvas. The battlefield stays playable while it is open: only Settings blocks the battlefield. It opens at every match start (briefing). Settings stays a modal dialog.
- **Camera left inset** (`src/render/camera.ts`): `insetLeft` joins the top and bottom insets. `leftInsetFor(camera, panelRight, gap)` returns 0 when the arena already clears the panel at the no-inset fit, otherwise `panelRight + GUIDE.gapPx`. The inset is capped at 45% of the width. The fit then centres the arena in the remaining band, so it shifts right and shrinks only when the height does not already limit it. All screen↔world maths still goes through the single Camera, so picking, orders and markers stay aligned (tests, plus a browser check after toggling the guide and changing preset).
- **Selection visibility** (`render/selection-layer.ts`, `render/selection-style.ts`, values in `MARKERS`):
  - The drag box has a 2 px light border, a 1 px dark outer edge and a 4% fill.
  - A **live count** label shows `Selection.countAfterBox`, which uses the same `inBox` predicate as release, so it always equals what release selects (randomised test). The frame loop calls `BattlefieldInput.refresh(tick, alpha)` every frame, so the count also follows swimmers moving under a stationary pointer; it recounts only when the displayed state (tick or alpha) or the camera transform (scale, offsetX, offsetY: guide inset, resize) changed.
  - **Ring tiers** by selection size (`MARKERS.ringTiers`: 1 / ≤ 25 / ≤ 150 / more) shrink and fade the rings, ending in small cyan-tinted rings, so the whole army reads as dots, not a glow.
  - **Ordered pips**: unselected player-team swimmers under `ORDER_MOVE` get a faint cyan dot. Internal recovery moves (`ORDER_RECOVER`) are excluded. Selected wins over ordered.
  - **Order lines** (`render/race-layer.ts`): a dashed straight line from each active player group's live centroid to its destination ring. This is truthful in Checkpoint A because Move is direct-line steering. The lines are hidden once the match is decided.
  - The Cyan panel's Selected value becomes a chip, and the status line adds "· N selected".
- **Nearest to egg** (`src/app/race-feedback.ts`): per team, the alive SWIMMING swimmer with the smallest straight-line distance to touching the membrane, `max(0, |p − egg| − (membraneRadius + radius))`. That is the victory circle; ties go to the lower ID. It is shown as team-coloured chevrons and "Nearest to egg N wu" in the team panels, and can be turned off with the `showNearest` setting (match only, default on, not in the URL).
  - **Limitation:** straight-line is not route distance. A swimmer behind a lobe can be nearer yet farther to swim. Route distance would need resume and route prediction for ordered units (Checkpoint B navigation), so a mixed metric would be quietly wrong. The UI says "nearest", never "leading".
  - Cost: `RaceFeedback.update` recomputes at most once per simulation tick (not per frame), and costs one O(capacity) scan per team for the nearest swimmer (2 passes) plus one centroid pass only while `activeMoves[player] > 0`: at most 3 O(capacity) passes per tick, over typed arrays, with no allocation. Distances in the HUD and the result use the shared `formatDistance` (`src/app/distance-format.ts`): whole wu with separators, "<1 wu" for any positive distance below 1, and "0 wu" only for contact.
- **Result summary** (`src/app/result-summary.ts`, pure and unit-tested; replaces the old `resultView` in `main.ts`). It states facts, never causes:
  - who touched first, or the draw reason (same tick, none left, time limit);
  - the deciding swimmer's number and order history, from `orderKind`, `orderedSince` and the command log: "was following your Move order (issued at …)", "received your Move order at …, then swam on its own via the …", "swam on its own via the …, with no order", or "was swimming clear of tissue after your Move order";
  - the nearest opposing swimmer's straight-line distance in the frozen final state;
  - the finish time in simulated time with the tick, swimming counts, and orders given ("+" when the log is incomplete).
  - A test forbids causal wording ("because", "won by", "thanks to", …). There is still no margin: `bench/margins.ts` is never imported by the app.
  - The banner moved to **bottom-centre** above the control bar, so the egg and the channel finish stay visible. The deciding swimmer(s) get a gold double ring.
- **Tactical preset** (`src/config/presets.ts`): `tactical` = 100 per army, `racerScale` 1, so body size, turning and formation spacing are identical to the default game, with only fewer bodies. Lanes split 50/50. `RENDER.presetDisplayScale.tactical` = 1.5 enlarges the **sprites only**; simulation radii are unchanged. Available through the URL (`?preset=tactical`), the Settings list ("100 · Tactical") and the bench.
  - Measured with the real pipeline at seeds 20261221 and 1–7: untouched → DRAW 8/8 (ticks 407–452); G2-style corner-cut → WIN 8/8 (393–433); all to the far flank → LOSS 8/8 (410–453). The test asserts ≥ 6/8, not exact ticks.
- **Config** (`src/config/input.ts`, `src/config/render.ts`):
  - `MARKERS.box` (line, edge, fill, label);
  - `MARKERS.ringTiers`;
  - `MARKERS.orderPip`;
  - `MARKERS.orderLine` (color, alpha, width, dash, gap);
  - `MARKERS.nearest` (size, offset, outline);
  - `MARKERS.winner`;
  - `GUIDE.gapPx`;
  - `RENDER.presetDisplayScale`.

### Tactical preparation (Phase 1C.1A.2)

Response to Human Playtests 02A/02B (clarity, readability and responsiveness A; selection visibility D; agency, strategy and replay D/F). **No simulation change.** The simulation never reads `config.preset`, so renaming populations cannot change a hash.

- **Populations** (`src/config/presets.ts`):
  - Playable (Settings, URL, Restore Defaults, HUD, playtest form): `squad` 10, `tactical` 100 (default in both modes), `skirmish` 200, `battle` 500 per army, all at `racerScale` 1.
  - Internal (tests and `npm run bench` only): `reference` 1,000 (the historical regression population, identical numbers to the old `small`), `bench5k` 5,000 @ 0.6 and `bench10k` 10,000 @ 0.45.
  - `buildMatchConfig(population, …)` has no default, so no test can silently move from 1,000 to 100. Pins, G1–G3 (418/410/418) and the camera regressions (456/191) run at explicit `reference`.
  - Legacy `?preset=small|medium|large` is never reinterpreted: it falls back to tactical with a console warning. Numbers and internal keys are rejected.
- **Display scale** (`RENDER.presetDisplayScale`, render only): squad 2.0, tactical 1.5, skirmish 1.35, battle 1.15. Selection ring radii are multiplied by it.
- **Click tolerance** (`pickTolerancePx` in `input/selection.ts`, `INPUT.pick`): `clamp(basePx + radius·scale + max(0, ds − 1)·headHalf·scale, minPx, maxPx)`, with `headHalf = length · visualScale · headLength / 2` (5.35 wu). It grows with the **drawn head** only, so clicking a tail or nearby water still deselects. At the 1600×900 fit (0.307 px/wu): reference 10.5 px (unchanged), battle 10.8, skirmish 11.1, tactical 11.3, squad **12.18 px**. `maxPx` 14 bites only at extreme zoom. `minPx` 8 is a defensive floor (unreachable while `basePx` 9 > 8). The box predicate stays the head point.
- **Feasibility per playable population** (real controller → queue → `step()`, all commands at tick 0, seeds 20261221 / 1 / 2 / 3; result@tick, selection size in brackets; `tests/gameplay/populations.test.ts` asserts the robust parts):

  | Per army | untouched             | corner cut                              | all to far flank | single swimmer            |
  | -------- | --------------------- | --------------------------------------- | ---------------- | ------------------------- |
  | 10       | DRAW ×4               | WIN 489(3) 463(4) 453(5) 445(5)         | LOSS ×4          | DRAW, WIN, **LOSS**, DRAW |
  | 100      | DRAW ×4               | WIN 421(41) 414(37) 417(38) 393(41)     | LOSS ×4          | DRAW, DRAW, WIN, DRAW     |
  | 200      | DRAW ×4               | WIN 401(82) 396(75) 412(81) 407(72)     | LOSS ×4          | DRAW ×4                   |
  | 500      | **LOSS 410**, DRAW ×3 | WIN 390(190) 408(191) 404(184) 408(201) | LOSS ×4          | LOSS 410, DRAW ×3         |

  The race can be influenced at every size, but by the **same single dominant move**; the population changes legibility, not strategy. Ordering one swimmer is unreliable.

- **Known issue (D7, not fixed):** at 500 per army the untouched default seed 20261221 is an Amber win (tick 410), the same crowd asymmetry as 1,000-per-army seed 1 (Float32 mirror drift amplified by contact; see Simulation approximations). Fixing it would be a simulation change.
- **Playback** supports 0.25×, 0.5×, 1× and 2×. Tests check represented time against elapsed time scaled by speed.
- **Selection** (`render/selection-layer.ts`, `render/selection-style.ts`, `MARKERS`, `SELECT_ACCENT`):
  - One meaning per colour: **green `#4dff88` = selected**, cyan = ordered (pips, lines), team colours = chevrons, gold = winner.
  - Drag box: 1 px dark edge, 2 px white outer border, 1.5 px green inner border, 5% green fill, 8 px green corner brackets. One `Graphics`, redrawn only when the box changes.
  - Rings: a 64 px texture (green halo, dark outline, white ring), tier radius × display scale (a single Squad swimmer: 16 px). Still one `ParticleContainer`.
  - Badge: "N selected"; with Shift "T selected (+A)", where T = `countAfterBox(additive)` (the total after release) and A = T − current count (newly added unique swimmers; the selection is a mask, so nothing counts twice). No extra scan. Dark `roundRect` with a green outline, placed by the pure `badgePlacement` outside the pointer corner, flipped and clamped to the safe area (viewport minus the HUD bars and the open guide, set by `selectionLayer.setSafeArea()` from `updateInsets()`). Redrawn only when the box, text or safe area change.
- **Playtest archive** (`tests_user_acceptance/`): `Quick-Retest.html` keeps its pure logic in `<script id="retest-logic">` (tested by evaluating that script alone). `index.html` has three tiers: tools, public reports (static links to tracked files only) and local submissions from an optional, git-ignored `local-reviews.js`.

#### Blockers and Hold (Phase 1C.1A.3, Checkpoint A: simulation only, not wired to the UI)

Fictional gameplay roles, not biology. All values are in `src/config/roles.ts` (`MatchConfig.roles`) and are initial tuning.

- **State** (`world.roles`, preallocated): `role`, `morphing`, `body` (Blocker or morphing), per-unit `radius` (Float64, so the all-Racer value is the same double as before), morph progress and stall, `contactBlocked`, `roleChangeStep`, anti-lockdown episode state (`epStart`, `epLast`, `epProgress`, `blockedSince`, and the pass window `passFrom`/`passUntil`), `unresolvedTicks`, station point; per-team counts; a 32-record command outcome ring (derived feedback, not hashed). Hold adds `ORDER_HOLD`, `holdUntil`, `holdCooldownUntil`; the anchor reuses `slotX/slotY`.
- **Inert without Blockers:** every role pass is skipped while `roles.bodies === 0`, so an all-Racer match is bit-identical to 1C.1A.2 (the `hashWorld` pins are unchanged). `hashRoles` fingerprints the role and Hold state separately.
- **Step order:** commands → snapshot → grid → Blocker influence pre-pass → steering → integration → contact resolution (which rebuilds the grid before and after its corrections, only while bodies exist) → orders (Hold expiry) → morph progress → tick++ → victory.
- **Morph** (`CMD_MORPH`, `sim/roles.ts`): cap `min(floor(0.3·perTeam), perTeam − 1)`; partial acceptance converts the selected Racers farthest from the egg first (ties: hash of the mirror-pair index); rejected unless the full Blocker body fits outside the egg keep-out ring (U4). The radius grows linearly over 1 s, one step per tick, only into free space (A.1.1): every growth decision of a tick is taken from one pre-growth snapshot (fresh grid; each morphing neighbour at its next radius, so the decisions are order-independent and valid together) and requires tissue and the keep-out ring to be clear and no body or obstructed Racer to overlap by more than `contactSlack`; otherwise the unit stalls. After 15 stalled ticks it rolls back to a Racer, which is resolved as a Racer in the same step (back-off or separation against the fixed bodies, else counted unresolved), so a rollback never leaves an unflagged overlap. Growth never pushes neighbours. Partial acceptance uses `rankMorphCandidates` (allocation-free, caller-owned buffers), which the controller's prediction shares with app-owned buffers. A unit whose role changed in step t (`roleChangeStep = t`) is not eligible in that step's victory check (which runs after tick++, so it compares with `world.tick − 1`); a rolled-back unit inside the contact circle cannot score until a step ends with it outside.
- **Contacts** (`sim/contacts.ts`, exact uncapped `queryRadius` around each body, never the capped separation sample): an avoidance and slide-around pre-pass; full overlap correction split by mass (Racer 1, holding Racer 1.5, Blocker 3, holding Blocker 8), accumulated for all pairs then applied (Jacobi), capped at one radius per tick and re-projected against tissue and, for bodies, out of the egg keep-out ring (discarded and counted if not valid); then, with a fresh grid and the bodies fixed, a Racer still overlapping a body by more than `contactSlack` backs off or is separated (see Simulation approximations). Coincident centres use a mirror-fair direction (x negated for Red). Bodies take no part in sampled separation.
- **Anti-lockdown:** a Racer hard-blocked while making less than 20 wu/s progress for 3 s squeezes through Blockers (soft contact) for exactly 1 s: a pass granted at the end of step t covers steps t+1 … t+30 (`passFrom ≤ step < passUntil`, `obstructsAt`), never step t itself, so an audit of step t sees the obstruction that step ran with; Hold lasts 5 s, cannot be refreshed and has a 5 s cooldown after any end; autonomous Blockers station-keep and are pushed out of the egg keep-out ring (membrane + 150 wu).
- **Emergency passage (A.1.2, human-approved Alternative A):** a Racer whose overlap stays unresolved for `emergencyUnresolvedTicks` (5) consecutive hard steps opens an enclosure episode and is granted the same 30-step soft window (`passKind` emergency), at most `emergencyMaxPerEpisode` (2) per episode; a third request is denied (episode exhausted, still hard). The episode ends only on physical clearance on the final stored geometry (`updateEmergency`, after `updateMorphs`), never on a resolved hard step. While a held Racer's own emergency window is active its Hold anchor pull is suspended; on clearance the anchor moves once to the escape position (Hold timer, cooldown and Move/Resume unchanged). A normal 3 s window due on the same step is superseded. Rolled-back Racers are resolved after all growth of the step (pass 3).
- **Hold** (`CMD_HOLD`): anchor = position when the command applies; bounded return speed `min(60, 3·d)` scaled by how directly the unit faces the anchor, 3 wu deadband. Move and Resume cancel it.
- **Geometry audit** (`sim/geometry-audit.ts`, read-only, never called by `step()`): `auditContacts(world, step)` measures, on the stored Float32 positions after a step and with that step's pass eligibility, the largest settled and unresolved obstructed overlap, unflagged violations above `contactSlack` and body-body overlap. Used by the tests and `bench/enclosure.ts` (the Codex production-controller enclosure experiment).
- **Victory:** one rule, `isEligibleRacer` (alive, swimming Racer, not a body, not contact-blocked, role unchanged in the step just run), used by victory and by every race display (nearest swimmer, result summary, race indicator).
- **Hold cooldown:** natural expiry at `holdUntil` → next Hold from `holdUntil + cooldown` (Hold at a, next at a + 300); a Move/Resume at c cancels it → next Hold from c + 150.
- **Failed Morph and paired Hold (F1, A.1.3 Stage 5, human-approved Candidate L):** a Hold _accepted_ for a unit in the same tick as that unit's _accepted_ Morph (either order, with no accepted Move or Resume for the unit between them) is paired with the Morph. If that Morph rolls back, the Hold is released in the rollback step (`onRollback`, Morph pass 3, after the Racer is resolved): `finishOrder(OUTCOME_CANCELLED)` (one `detach`: `holding`/`active` decremented, cooldown from that step, exactly as a manual Resume at that step), then `resumeAutonomy` (`ORDER_NONE` or `ORDER_RECOVER`). A successful paired Morph keeps its Hold to natural expiry; a Hold that ends before the rollback (expiry, Move, Resume) is never released twice. Holds accepted in another tick than the Morph are independent and are kept on rollback.
  - Only accepted per-unit transitions count. Rejected commands, rejected units, invalid IDs (another team's units) and inapplicable commands (Resume for a unit without an order) change nothing; an accepted Move or Resume clears only the pairing pending _so far_ in that tick, so a later Morph + Hold in the same tick can still pair. Examples: M→H, H→M, R→M→H and V→M→H pair; M→V→H does not; M→R→H pairs only if the Resume was inapplicable (no order), not if it cancelled a Move (Q1, human-approved).
  - Same-tick pairing is a simulation rule, not proof of intent: commands queued while paused all land on the same tick and pair. Checkpoint B must define this for the player controls, and must fix independent-Hold trapping (below) before a separate Hold control exists. _Superseded by the A.1.4 closure (below): the player H control is restricted to completed Blockers (HD-2); the simulation fix or enforcement is required before any non-player Hold source (HD-4)._
  - State (`OrderState`): `paired` (persistent, hashed; invariant `paired ⇒ ORDER_HOLD ∧ morphing`, cleared by every Hold end, by Morph completion and by `resetOrders`), plus command-phase scratch `pairTick`/`pairBits` (read only while `pairTick === world.tick`; never hashed; reset to −1/0).
  - **Hash schema change:** `hashOrders` now includes `paired` (appended), so `hashOrders` values are not comparable with earlier checkpoints. `hashWorld` (pins unchanged) and `hashRoles` are unchanged.
- **Slide-tangent near-ties (tie2, A.1.3 Stage 5):** Blocker slide-around (`contacts.ts`) and obstacle slide (`steering.ts`) flip the tangent when it disagrees with the heading/seek direction. Inside the bounded near-tie interval `|dot| < TANGENT_TIE_EPSILON` (1e-6, a correctness constant in `config/sim.ts`) each team takes a fixed mirrored sense (`slideFlip`: Cyan keeps the tangent, Amber flips), as integration already does for exact ties; outside it the sign decides as before.
- **Measured at Checkpoint A** (see TASKS.md 1C.1A.3): a held 7-Blocker wall across the channel delays Amber by about 50 ticks; in real matches only 0–9 Cyan units are ever ahead of Amber's channel leader (mirror symmetry), so the pre-registered tactics did not meet gate criteria 1–2.

#### Blocker readiness (A.1.4 Readiness Closure, human decisions HD-1 to HD-5)

A.1.4 diagnosed the open Blocker issues with observation only (no simulation change); Codex reproduced the key experiments. Decisions:

- **HD-1, dense no-Hold fixture (approved with safeguards).** The directly placed 30-Blocker / 100-Racer fixture (`tests/sim/contacts.test.ts`) is a historical engineering **stress benchmark**. Historical target ≥ 17 (A.1.1 measured 18): **unmet**, kept visible as an expected failure, no longer a prerequisite for A.2. Current measured baseline: 13. Approved non-regression floor: ≥ 13 (ordinary test). A.1.4 found no correctness defect (growth decisions matched an independent replica on every tick; every rollback followed exactly 15 refusals): the deficit is packing (the 30 Blockers alone complete 15) plus growth contention from the conservative next-radius rule. The 18 → 13 attribution to the R1 rollback order and emergency passage is provisional (prior-session record only). The congestion is **not** solved: realistic Battle-density player scenarios also convert poorly (34% of resolved Morphs in the tick-190 enclosure box, 43% at the channel mouth), as A.1.1 did on identical cohorts.
- **HD-2, APPROVED FUTURE PLAYER CONTROL CONTRACT (not implemented; Checkpoint B).**
  - B = Morph eligible Racers into Blockers. H = Hold completed eligible Blockers only. A = Resume. Right-click = Move or reposition. Space = start / tactical pause. Selection controls unchanged.
  - H eligibility: own team, alive, active and eligible under the existing command rules, completed Blocker, not morphing, existing cooldown and Hold rules respected. Racers and morphing units never receive a player Hold. A mixed selection is filtered without losing the player's selection; with 0 eligible units no Hold command is issued. No silent future-Hold queueing.
  - H straight after B, or B and H while paused, may correctly affect 0 newly transforming units; Blockers already completed in the selection are still eligible.
  - The interface must show: selected, eligible Blockers, transforming, transformed, rejected or rolled back, holding, and cooldown or rejection feedback (1CA3-A9).
  - A.1.4 showed feasibility with a scratch controller adapter only. The production controller and simulation are unchanged, and B / H are not player controls today. The F1 same-tick pairing rule stays as it is for internal commands and existing fixtures.
  - **Status (Checkpoint B, SW-B-PLAY-01): implemented as a development-only prototype**, `src/dev/blockers/`, loaded by `src/main.ts` only through dynamic imports guarded by `import.meta.env.DEV` and an exact `?mode=match&blockers=1` (production builds drop the chunks; `blockers` is then an ignored unknown parameter). The H filter is app-layer (`filterPlayerHold`) over a fresh queue-aware claim copy (`MatchController.pendingClaims`) and issues through `MatchController.issueRoleIds`; `MatchController.hold()` (whole selection) stays internal and is never bound to input. Feedback reads `confirmed()` after every step. No simulation change. HD-4 / 1CA3-A19 remain open: the simulation itself still accepts Hold for any unit.
- **HD-3, player-reachable regression guards (approved with changes).** Frozen scripts S1 (starting formation), S4 (channel mouth) and S5 (outer flank), 4 presets × seeds 20261221 / 1 / 2 / 3, through the real controller (`bench/player-scenarios.ts`, `tests/gameplay/player-s*.test.ts`). Per scenario and preset, with the four seeds aggregated: completed ≥ ⌈0.9 × A.1.4 baseline⌉, completion among resolved ≥ baseline − 0.10, selected and accepted ≥ ⌈0.9 × baseline⌉; per trial: accounting, every Morph resolved by the result, command authority, and the existing safety limits (U3, X2, N5, unflagged, fallbacks, keep-out, emergency budget, episode outcomes, I1 / I2 = 0). These are regression references, not balance targets. S6 (group Move, then Morph) was inconclusive (Battle ended before the Morph in all four seeds) and is excluded.
- **Open crowding concern (HD-3.4).** In the new scenarios body-body overlap is recorded, not limited: S5 Battle new-pair run up to 96 ticks, S4 Battle inherited body-body worsening up to 2.2739 wu (both above the enclosure baselines, which still apply only to the enclosure procedure). These are observations awaiting an independent review and a visual check before Human Playtest 04, not accepted values.
- **HD-4 (mandatory, future).** Before any non-player command source (adaptive Amber AI, automated opponents, network commands) may issue Hold: simulation-level Hold eligibility enforcement, or an independently verified fix of independent-Hold trapping (Stage 4C Battle negative controls: Morph 190 / Hold 195 gives U3 48, X2 118; Hold 190 / Morph 195 gives U3 63, X2 133). The limitation stays open.
- **HD-5 (deferred).** A less conservative, order-independent growth-contention rule may be reconsidered after Human Playtest 04 if player experience justifies it.
- **Status (Checkpoint B.1, SW-B1-04B, Pages beta).** After Human Playtest 04A, the public beta offers teleporting Blockers: `?mode=match&blockers=2` (development or a Pages build with `VITE_TELEPORT_BLOCKERS=1`). Mechanism:
  - `step(world, commands, ext?)` takes an optional `StepExtension` with five hooks (after commands, after steering, after contacts, after orders, before `tick++`). Without it `step()` is unchanged (pins, G1–G3).
  - The rules live in `src/sim/ext/freeze-field.ts` (pure simulation code, preallocated, hashable). It is imported only by `src/dev/blockers/b1/` and tests and is not exported from `src/sim/index.ts`.
  - A completed Blocker is set to state `STAGED` (3) in the same step: non-solid and skipped by every physics pass. Move / Hold / Resume reject it (`OUTCOME_INVALID`).
  - A deploy command teleports it (before the prev snapshot) and opens a freeze field (radius 100, 10 s). The field reaches through tissue (prototype decision D4) and needs open water at least 415 wu from the egg.
  - The Blocker is then spent (`alive = 0`, no refund: the cap is a lifetime budget).
  - An enemy Racer that touches a field (endpoint or swept segment, fresh grid, measured displacement bound) is frozen for exactly 150 steps. It is held bit-exactly, and its order clock is paused by masking it around `updateOrders`. It is then immune for 60 steps, and each field catches a given Racer once.

#### Specialist roles: minimum architecture (assessment, 1C.1A.3–5; the Blocker part is superseded by the section above)

- **Blocker.**
  - State: `role: Uint8Array` (0 = RACER, so zero-init keeps today's behaviour) and a per-unit `radius: Float32Array` from config.
  - Hashing: a separate `hashRoles`, like `hashOrders`; adding roles to `hashWorld` would move the pins.
  - Grid: the neighbour search and cell size must use the **maximum** role radius.
  - Morph: grow the radius over N ticks. Collision pushes neighbours out, and tissue/wall/egg projection runs each tick. With no room, the morph is rejected and counted as INVALID.
  - Hold: `ORDER_HOLD` (slot = current position) with higher displacement resistance (mass per role).
  - Victory: `checkVictory` filters `role === RACER`; "no racers left" needs a rule (loss or draw).
  - Selection/commands: role filters; per-team role counts maintained like `activeMoves`.
  - Rendering: one atlas frame per role.
  - Assumptions to revisit: every unit is a Racer (victory, autonomy, lanes, HUD "Swimming").
- **Single-use Destroyer.**
  - State: `target: Int32Array` (−1), elimination reasons, per-team elimination counts.
  - Resolution: a separate combat pass **after integration and before `checkVictory`**. Collect attacker→target contacts into a preallocated buffer, then resolve them **simultaneously** as one matching, not a sequential cascade. A target falls to at most one attacker (by contact distance, then a tick-seeded hash, never ID or team order). A consumed attacker resolves at most one elimination per tick, including conflicting mutual attacks (A→B while B→C) and same-tick chains. Mutual Destroyer contact eliminates both. Eliminated units are flagged dead, never compacted.
  - Targeting: manual (right-click an enemy) and deterministic auto-acquire (nearest eligible, hash tie-break); retarget when the target dies. No friendly fire. Combat state goes into `hashRoles`/`hashCombat`; replay is unchanged (tick-stamped commands).
- **Keyboard.** `D` toggles developer stats today but is the natural Destroyer morph key. Recommendation: **Backquote (`)** for stats (no browser or OS default; F3 is Find, F12 devtools), and the Settings checkbox stays. **`D`is unchanged** until the human approves.`B`and`H` stay unbound.
- **Questions for human decision (later phases):** morph timing (recommend about 1 s simulated, moving while morphing); a minimum of one Racer per team (recommend enforced); a specialist cap (recommend configurable, about 30% of the army); loss or draw when no Racers remain; whether a Destroyer is cancellable before contact and can target Destroyers; combat before or after egg contact on the same tick; anti-lockdown limits for Blockers (Hold duration or channel width); simultaneous attack chains; targeting eligibility. Adaptive Amber (1C.1A.5) would be an `src/ai/` module on tick intervals, emitting commands through the same queue, with no hidden information or bonuses.

### Simulation approximations

Any approximation that changes individual behavior must be listed here, with its config key.

| Approximation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Scope                        | Config                                                                                                   | Status                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Neighbor cap for local separation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Separation steering only     | `separationNeighborCap`, `separationCandidateCap` (1B.2)                                                 | Implemented (1B.2)                        |
| Bounded collision push-out (exact two-circle crease corner) with last-valid-position fallback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Obstacle collision           | `collisionIterations` (1B.2)                                                                             | Implemented (1B.2)                        |
| Polynomial (Taylor) rotation for turn-rate limiting (error < 1e-9 rad at the max per-tick angle)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Heading integration          | (none)                                                                                                   | Implemented (1B.2)                        |
| Positional overlap push, capped at one body radius per tick                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Separation                   | `overlapPush` (1B.2)                                                                                     | Implemented (1B.2)                        |
| Absorption of arrivals beyond each team's orbit-band quota                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Egg arrival (demo only)      | `arrival.orbitBands`, `bandSpacing`, `slotSpacing` (1B.4)                                                | Implemented (1B.4)                        |
| Blocker contact: Jacobi mass-weighted overlap correction, capped at one radius per tick; a Racer may keep up to `contactSlack` overlap with a body                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Blocker contacts             | `roles.racerMass`, `racerHoldMass`, `blocker.mass`, `blocker.holdMass`, `blocker.contactSlack` (1C.1A.3) | Implemented (1C.1A.3 A, corrected A.1)    |
| Squeeze back-off (A.1): with bodies fixed, a Racer still overlapping a body by more than `contactSlack` backs off along its step (corrected → midpoint → start of tick), else takes a bounded separation push (`collisionIterations` passes, ≤ its radius) from the best candidate; otherwise it keeps the best candidate and counts as unresolved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Blocker contacts             | `blocker.contactSlack`, `collisionIterations`                                                            | Implemented (1C.1A.3 A.1)                 |
| Unresolved-overlap bound (U3): ≤ `contactSlack` unless counted unresolved; unresolved ≤ Racer radius, resolved within 10 ticks. A.1.2 (rollback after all growth, five-tick emergency passage): 0 unflagged overlaps; non-inherited unresolved overlap ≤ 5 wu everywhere (worst 3.97 wu); the 10-tick run is met in the dense fixtures and in Squad/Tactical/Skirmish production matches (max 5) but **not** in Battle (seeds 20261221/1/2/3: 5/5/31/42; held Racers whose third grant is denied). Inherited Racer-body overlap (present before the Morph was accepted) is a separate Open category (HD-R4): 5.588 wu in the held dense cluster (step 0 now audited; A.1.1's 5.195 missed it) and it grows on some hard steps in Battle (I2, up to 1.47 wu). **A.1.3 Stage 5 (F1 + tie2):** the 10-tick run is met in every preset (max 5 in all 16 trials); I1, I2 and the dense held inherited overlap stay Open with their guards | Blocker contacts             | `blocker.contactSlack`                                                                                   | **Open (inherited I1/I2, dense held)**    |
| Morph growth only into free space (A.1.1): decided from one pre-growth snapshot; a step that would overlap a body or obstructed Racer by more than `contactSlack` stalls (rollback after `morphStallTicks`). Cost: in a packed crowd many morphs roll back (A.1.4, completed of resolved, four seeds: Battle 34% in the tick-190 enclosure box, 43% at the channel mouth, 73% on the outer flank, 83% at the start; Skirmish 65–99%)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Blocker contacts             | `blocker.morphStallTicks`, `blocker.contactSlack`                                                        | Implemented (1C.1A.3 A.1.1)               |
| Body-body overlap (A.1.2 categories): inherited at acceptance, new after acceptance, both completed, morphing, growth-created (0 everywhere). New pairs stay ≤ 5 wu (worst 4.30) but persist up to 82 ticks (limit 10) because Hold anchors set when the units were Racers pull grown bodies together; inherited pairs grow by up to 2.25 wu in Battle. Measured and reported                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Blocker contacts             | (none)                                                                                                   | **Open (A.1.2, reported)**                |
| Egg keep-out as a hard invariant on stored Float32 positions: bodies are projected radially out of the ring (≤ one radius per tick, else previous position) with an outward margin larger than the Float32 distance error (√2·2⁻¹³ ≈ 1.73e-4 wu below 4096)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Integration, contacts, morph | `blocker.eggKeepOut`, `blocker.keepOutMargin` (1e-3)                                                     | Implemented (1C.1A.3 A.1)                 |
| Specialist bodies excluded from sampled separation (they still count towards the candidate cap)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Separation steering          | (none)                                                                                                   | Implemented (1C.1A.3 A)                   |
| Anti-lockdown squeeze-through (A.1 blocked episodes): an episode opens on hard contact or Blocker avoidance above `avoidEpisodeThreshold`, survives gaps of `pinGraceTicks`, excludes holding Racers, and measures progress towards the unit's own seek target; under `pinMinProgress` over `pinSeconds` the Racer passes Blockers softly for `passSeconds`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Blocker contacts             | `roles.antiLockdown.*` (1C.1A.3, A.1)                                                                    | Implemented (1C.1A.3 A.1)                 |
| Emergency passage (A.1.2): five consecutive unresolved hard steps grant a 30-step soft window, at most 2 per enclosure episode; the episode ends only on physical clearance on final geometry. Physical-overlap run (hard + soft) measured up to 112 steps in Battle (A.1.2) against a provisional ceiling of 70; 55 since A.1.3 Stage 5 (Skirmish 50), within the ceiling                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Blocker contacts             | `roles.antiLockdown.emergencyUnresolvedTicks`, `emergencyMaxPerEpisode` (A.1.2)                          | Implemented (A.1.2; X2 met A.1.3 Stage 5) |
| Orbiting units are kinematic: no separation or collision among them; swimmers ignore them for separation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Egg arrival (demo only)      | `arrival.*` (1B.4)                                                                                       | Implemented (1B.4)                        |
| Skipped orbiters still occupy grid cells and the candidate budget, so they can change which swimmers are sampled                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Separation (demo only)       | `separationCandidateCap` (1B.4)                                                                          | Accepted (documented 1C.1)                |
| Direct-movement orders (no path planning); stuck detection by best distance per window                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Move orders (match)          | `orders.stuckWindowTicks`, `stuckMinProgress`, `stuckWindows`, `orderTimeoutSeconds` (1C.1)              | Implemented (1C.1 A)                      |
| Recovery from tissue creases via static rim / crease-mouth points (single hop)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Resume autonomy (match)      | `orders.creaseStep`, `creaseReach`, `resumeSightMargin` (1C.1)                                           | Implemented (1C.1 A)                      |

| Slide-tangent near-tie (tie2): inside `\|dot\| < TANGENT_TIE_EPSILON` the side is the team's canonical sense, not the (rounding-dependent) sign. A bounded interval, not an exact-zero rule; mirrored placements still differ by up to ~1e-3 wu (Float32), e.g. 1 of 102 C5 placements per layout and 2 balanced opposing-wall winner mismatches over 56 fixtures | Blocker and obstacle slide | `TANGENT_TIE_EPSILON` (correctness constant, A.1.3 Stage 5) | Implemented (A.1.3 Stage 5) |
| Independent Hold on a failing Morph (Hold issued in another tick than the Morph) is kept on rollback and can still anchor the Racer among grown Blockers (Battle Morph, then Hold 5 ticks later: U3 48 / X2 118 in Stage 4C) | Hold + Morph | (none) | **Open.** Not reachable from the player interface. The approved player contract restricts H to completed Blockers (HD-2, Checkpoint B); simulation enforcement or a verified fix is required before any non-player Hold source (HD-4); Hold 190 / Morph 195 gives U3 63 / X2 133 |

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
- **Still requires human verification:** a headed browser on your own monitor (60 Hz and high-refresh) and a long-running session for memory. (5,000 and 10,000 per side were measured headless in Phase 1B.4, below.)

### Measured results (Phase 1B.4)

Measured 2026-12-22 on the reference machine: Intel Core Ultra 9 285H, Intel Arc 140T, Windows 11, Node v25.1.0, Google Chrome 159.0.8154.108. Seed 20261221.

**Simulation (headless Node, `npm run bench`; not browser or GPU numbers).** "Before" is 1B.3, whose simulation is identical to `073a2b1`, run the same day on the same machine. The run used here followed a discarded run that a system suspend interrupted (a 3,650,958 ms outlier).

| Scenario (fixed sizing unless stated)       | Units/side | Before p95 ms | 1B.4 p95 ms | 1B.4 max ms | Orbiting / absorbed at end |
| ------------------------------------------- | ---------- | ------------- | ----------- | ----------- | -------------------------- |
| Open field                                  | 1k         | 1.15          | 1.41        | 5.70        | 0 / 0                      |
| Open field                                  | 10k        | 24.54         | 24.25       | 75.87       | 0 / 0                      |
| Bottleneck                                  | 1k         | 2.42          | 2.06        | 10.69       | 21 / 0                     |
| Bottleneck                                  | 10k        | 25.03         | 27.44       | 33.16       | 110 / 0                    |
| Egg convergence                             | 1k         | 0.52          | 0.58        | 0.82        | 332 / 1,668                |
| Egg convergence                             | 10k        | 14.62         | 14.22       | 18.47       | 332 / 19,668               |
| **Sustained orbit** (bands full + incoming) | 1k         | n/a           | 0.39        | 0.45        | 332 / 1,668                |
| Sustained orbit                             | 5k         | n/a           | 3.96        | 6.41        | 332 / 9,668                |
| Sustained orbit                             | 10k        | n/a           | 12.12       | 18.73       | 332 / 19,668               |
| Sustained orbit, scaled                     | 10k        | n/a           | 5.59        | 9.27        | 744 / 19,256               |
| `resetMatch`, scaled (50 resets, p50 / max) | 1k / 10k   | n/a           | 0.21 / 2.38 | 0.79 / 3.13 | n/a                        |

Re-run after the review fix that counts skipped orbiters towards the separation candidate cap (2026-12-23): open-field counters are identical, accepted neighbours are unchanged within 2 per tick (egg 10k: 39,860 → 39,858), candidate counts rise slightly where orbiters are scanned (egg 1k: 2,142 → 2,203 per tick), route timing is identical, and tick times are within run-to-run noise (sustained orbit 1k p95 0.43 ms, 10k 11.66 ms).

- **Impact of the new arrival behaviour:**
  - Open-field neighbour and candidate counters are identical to before, so navigation is unchanged and timing differences are run-to-run noise.
  - Bottleneck candidates differ by 2 per tick (48,030 vs 48,032), because a few units now arrive earlier in the larger zone.
  - Orbit cost is bounded: 332 orbiters at 1k cost about 0.1 ms per tick.
  - Collision fallbacks were 0 in every scenario.
- **Default race:**
  - first arrival 13.4 s (was 13.8 s), 90% arrived at 33.7 s, all arrived at 41.0 s (was 41.5 s);
  - 166 orbiting and 834 absorbed per team, identical for both armies.

**Browser, hardware GPU** (headless Chrome over the DevTools protocol):

- Setup: production build with `?debug=stats`, ANGLE Direct3D 11 on the Arc 140T, viewport 1600×900, DPR 1.
- FPS and frame times come from a `requestAnimationFrame` log over a 10 s window. The window starts at 13 s for 1k (channel convergence, first orbits and absorption) and at 8 s for 5k and 10k (dense swimming).
- Simulation tick and render CPU figures are the developer overlay's rolling values at the end of the window. Render CPU is the JavaScript per-frame render update, not GPU time.

| Population / quality | FPS   | Frame p50 / p95 ms | Draws / frame | Sim tick avg / p95 ms | Render CPU p95 ms | JS heap at 40 s         |
| -------------------- | ----- | ------------------ | ------------- | --------------------- | ----------------- | ----------------------- |
| 1k HIGH (default)    | 144.1 | 6.9 / 7.0          | 7             | 1.35 / 1.90           | 0.40              | 5.9 MiB                 |
| 1k LOW               | 144.1 | 6.9 / 7.0          | 6             | 1.26 / 1.80           | 0.40              | 15.6 MiB (no forced GC) |
| 5k HIGH              | 143.7 | 6.9 / 7.0          | 7             | 8.44 / 10.80          | 1.80              | 19.7 MiB                |
| 10k HIGH             | 106.0 | 7.0 / 20.8         | 7             | 16.15 / 19.60         | 3.30              | 20.9 MiB                |
| 10k LOW              | 106.3 | 7.0 / 20.8         | 6             | 16.26 / 20.20         | 3.20              | 16.8 MiB                |

- 1k and 5k are capped by the 144 Hz refresh rate, so they show no regression but do not measure headroom.
- At 10k, frames that run a simulation tick take about 21 ms. The simulation, not the GPU, limits the frame rate: HIGH and LOW are the same.
- The 1k render CPU p95 (0.40 ms) is higher than in 1B.3 (0.20 ms), for two reasons:
  - particle colour is now dynamic, for the absorption fade;
  - 1B.3 skipped absorbed units entirely, and its measurement window ended with most units already absorbed.

  Both numbers are far below a frame budget.

- **Restarts** (browser, production build):
  - 50 consecutive restarts left stage nodes (27), HUD DOM nodes (234) and particles (2,000) unchanged, with a heap change of +0.04 MiB after forced GC.
  - Six HIGH↔LOW rebuilds left the stage node count unchanged.
- **Still requires human verification:**
  - a headed browser on your own monitor, including 60 Hz;
  - a long multi-cycle session watched for memory;
  - real tab switching (the automated hidden-tab check simulates `visibilitychange`);
  - fullscreen;
  - touch devices (not designed yet).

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
