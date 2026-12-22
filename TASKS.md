# Tasks

**Statuses:** `TODO` · `IN PROGRESS` · `READY FOR REVIEW` · `BLOCKED` · `DONE`
**Owners:** `claude` (implementation) · `codex` (review, performance, testing) · `human` (approval, commits)

A task is `DONE` only after its acceptance criteria have been verified by review.

## Milestone 1 — Movement demo

### Phase 1A — Project foundation

| ID    | Description                                                                                                                   | Owner  | Status           | Acceptance criteria                                                                                                                                                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1A-01 | Initialize Git repository on `main`                                                                                           | claude | DONE             | `git branch --show-current` is `main`; no commits or remotes created by agents. Verified by Codex review                                                                                                                                                              |
| 1A-02 | Project docs: architecture.md v0.2, AGENTS.md, CLAUDE.md, TASKS.md, README.md                                                 | claude | DONE             | Docs reflect approved decisions; CLAUDE.md imports `@AGENTS.md` without duplicating it. Verified by Codex review                                                                                                                                                      |
| 1A-03 | Repo hygiene: .gitignore, .gitattributes, .editorconfig, .nvmrc, Prettier config                                              | claude | DONE             | LF line endings enforced; `node_modules`, `dist`, `.env*`, local agent settings ignored. Verified by Codex review                                                                                                                                                     |
| 1A-04 | Vite + TypeScript strict scaffold, npm scripts, dependencies installed                                                        | claude | DONE             | `npm ci` succeeds from lockfile; `npm run typecheck` passes. Verified by Codex review                                                                                                                                                                                 |
| 1A-05 | ESLint (flat config) + Prettier + simulation boundary rules                                                                   | claude | DONE             | `npm run lint` passes; importing `pixi.js` or using `Math.random` in `src/sim` fails lint. Verified by Codex review                                                                                                                                                   |
| 1A-06 | Vitest with meaningful smoke tests (seeded RNG, sim boundary, config)                                                         | claude | DONE             | `npm test` passes (43 tests); RNG determinism and pinned sequence tested. Verified by Codex review                                                                                                                                                                    |
| 1A-07 | PixiJS v8 WebGL full-browser dark canvas with arena outline and build ID HUD                                                  | claude | READY FOR REVIEW | `npm run dev` shows a dark full-window canvas, arena fitted and resizing; no console errors. Verified in headless Chrome (software WebGL) at 1600×900 and 900×1200 with no app console errors. Hardware-GPU browser check and live drag-resize outstanding: see 1A-15 |
| 1A-08 | Production build                                                                                                              | claude | DONE             | `npm run build` passes; `dist/index.html` uses relative asset paths. Verified by Codex review                                                                                                                                                                         |
| 1A-09 | Independent review of Phase 1A                                                                                                | codex  | DONE             | Review and re-review complete: 43 tests, lint and build pass; revisions 1A-10..1A-13 accepted; housekeeping raised as 1A-14                                                                                                                                           |
| 1A-10 | Review fix: sim import boundary resolves relative paths (`import '../main'` previously passed lint)                           | claude | DONE             | `import '../main'` in `src/sim` fails lint and the boundary test; regression tests cover allowed and prohibited imports, nested dirs and lookalike dirs; no new dependencies. Verified by Codex re-review                                                             |
| 1A-11 | Review fix: standardize on Node 24 (`engines.node >=24`, README)                                                              | claude | DONE             | `.nvmrc`, `package.json` and README agree on Node 24; installed Node unchanged. Verified by Codex re-review (lockfile sync tracked in 1A-14)                                                                                                                          |
| 1A-12 | Review fix: `.gitignore` uses `.env*`                                                                                         | claude | DONE             | `git check-ignore` confirms `.env`, `.env.local`, `.envrc`, `node_modules`, `dist`, `.claude/settings.local.json` are ignored. Verified by Codex re-review                                                                                                            |
| 1A-13 | Review fix: production source maps off by default; `npm run build:debug` enables them                                         | claude | DONE             | `npm run build` emits no `.map` files; `npm run build:debug` emits them; dev server unaffected. Verified by Codex re-review                                                                                                                                           |
| 1A-14 | Re-review housekeeping: wrap AI.md workflow diagram in a fenced `text` block; sync package-lock.json `engines.node` to `>=24` | claude | READY FOR REVIEW | Diagram content and alignment unchanged; Prettier passes; lockfile diff is only the root `engines.node` line, no dependency changes; lint, format:check, typecheck, test and build pass                                                                               |
| 1A-15 | Real-browser verification on the reference machine (hardware GPU)                                                             | human  | TODO             | `npm run dev` in a desktop browser: dark arena, outline and build ID visible; arena stays fitted during live window drag-resize; no console errors                                                                                                                    |

### Phase 1B — Living battlefield

| ID    | Description                                                                                                              | Owner  | Status | Acceptance criteria                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | ------ | ------ | ---------------------------------------------------------------------------------------------------- |
| 1B-01 | Config: balance, arena geometry (obstacle, egg, lanes, spawns), presets, performance                                     | claude | TODO   | Arena mirrored left/right; all tunables in `src/config/`                                             |
| 1B-02 | World: typed-array unit storage, `createMatch(config, seed)`, 1,000 Racers per side, 50/50 seeded lanes                  | claude | TODO   | Same seed → identical state hash; capacity preallocated                                              |
| 1B-03 | Spatial grid (counting sort) with radius/rect queries                                                                    | claude | TODO   | Matches brute-force results on seeded random sets                                                    |
| 1B-04 | Autonomous movement: waypoint following, separation (configurable cap), obstacle/bounds collision, two-pass integration  | claude | TODO   | Units reach the egg region; never end inside obstacles; mirror-symmetry test passes within tolerance |
| 1B-05 | Fixed 30 Hz loop with accumulator, catch-up cap, hidden-tab pause, interpolation                                         | claude | TODO   | Smooth motion at 60+ Hz; lag reported; no spiral of death after tab switch                           |
| 1B-06 | Swarm rendering: procedural atlas, cyan/amber glow, animated flagella, organic obstacle, luminous egg, ambient particles | claude | TODO   | Visual identity visible; no post-processing filters                                                  |
| 1B-07 | Performance HUD: unit counts, FPS, p50/p95 tick ms, render ms, lag                                                       | claude | TODO   | Updates at ~5 Hz; values plausible                                                                   |

### Phase 1C — Player interaction

| ID    | Description                                                                    | Owner  | Status | Acceptance criteria                                                              |
| ----- | ------------------------------------------------------------------------------ | ------ | ------ | -------------------------------------------------------------------------------- |
| 1C-01 | Camera: middle-drag pan, cursor-centred wheel zoom, limits                     | claude | TODO   | Point under cursor stays fixed while zooming; browser zoom/autoscroll suppressed |
| 1C-02 | Drag selection of friendly units via spatial grid (not truncated)              | claude | TODO   | Selects exactly the friendly units inside the box                                |
| 1C-03 | Tick-stamped commands, recorder; move orders with group path and arrival slots | claude | TODO   | Moved group changes route; units spread into slots instead of piling up          |
| 1C-04 | Resume autonomy (A, and automatically after move completion)                   | claude | TODO   | Racers rejoin the route to the egg after arriving                                |
| 1C-05 | Pause (Space) and restart                                                      | claude | TODO   | Restart restores initial state hash                                              |
| 1C-06 | Victory: living Racer touches egg; simultaneous = draw; no Racers = draw       | claude | TODO   | Tests for all three outcomes; result shown in UI                                 |

### Phase 1D — Performance and review

| ID    | Description                                                               | Owner  | Status | Acceptance criteria                                          |
| ----- | ------------------------------------------------------------------------- | ------ | ------ | ------------------------------------------------------------ |
| 1D-01 | Render-only stress test at 10k / 50k / 100k per side                      | claude | TODO   | Results recorded with the AGENTS.md reporting format         |
| 1D-02 | Headless simulation benchmark at 1k / 5k / 10k, open field and bottleneck | claude | TODO   | p50/p95 tick ms recorded; compared to 8 ms goal              |
| 1D-03 | Regression tests: determinism, replay, command priority, victory          | claude | TODO   | `npm test` passes; seeded replays reproduce identical hashes |
| 1D-04 | Documentation updates (architecture, approximations, README)              | claude | TODO   | Docs match implementation                                    |
| 1D-05 | Independent review of Milestone 1                                         | codex  | TODO   | Acceptance criteria verified; issues reported                |

## Bugs and follow-ups

| ID  | Description | Owner | Status | Acceptance criteria |
| --- | ----------- | ----- | ------ | ------------------- |
| —   | —           | —     | —      | —                   |
