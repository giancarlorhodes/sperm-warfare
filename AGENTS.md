# Sperm Warfare — shared agent instructions

These rules apply to every AI coding agent working in this repository (Claude Code, Codex).
The design reference is [architecture.md](architecture.md); the work queue is [TASKS.md](TASKS.md).
Do not change architecture.md design decisions without explicit human approval.

## Human-only Git control

**Only the human runs Git commands.** Codex, Claude Code and all other agents may suggest
commands and commit messages in chat. The human decides what to run and executes each command.
This rule applies in every mode, including Auto Mode, even after plan approval or a request to
save, commit, push or deploy.

- Never run any Git command, including read-only checks such as `git status`, `git diff`,
  `git log`, `git rev-parse`, `git ls-files` and `git check-ignore`.
- Never perform Git operations through an IDE, terminal, script, hook, library, API, automation
  or another agent. Never edit Git metadata or the index, trigger a push or start a deployment.
- Check scripts before running them. If a tool invokes Git, leave that command to the human.
  Vite currently calls Git for build IDs and the archive tests call Git for tracking checks.
  This also applies to development, preview, build and test commands that load that configuration.
- Read ordinary project files directly. When Git output is needed, suggest the command and ask
  the human to share its output. Label suggested commands as unexecuted and report pending checks.
- The primary branch is `main`. Keep secrets, `.env*` files and `.claude/settings.local.json` private.

## Feature branches and release

- Keep `main` stable for the public game. Use `feature/<name>` for major features and
  experimental redesigns. The Destroyer belongs on `feature/destroyer`.
- Planning can start before branching. Before implementation, wait for the human to approve
  the plan and confirm the active feature branch. If branch context is lost, ask again.
  Never infer the active branch from the folder name or check it yourself.
- Only the human creates or switches branches, commits, pushes, opens pull requests and
  merges. Suggest optional checkpoints after a playable prototype, feedback-driven changes
  and final review. Keep experimental work off `main` and leave Pages deployment rules intact.
- After human gameplay approval and independent Codex review, the human opens a pull request
  into `main`. Recommend **Squash and merge** after release checks pass. The human decides
  when to merge. The existing Pages workflow handles deployment after the merge.

## Playability first and scope control

Build the smallest playable version of the approved mechanic. Let the human try it early
and assess fun, usability, visual clarity, strategic choices and fairness. A short play
session is enough unless the human requests a formal review. Preserve deterministic replay,
simulation correctness, performance and existing gameplay.

Classify findings as a critical correctness blocker, gameplay usability concern, balance
observation or future enhancement. Block play for crashes, corrupt state, wrong winners or
other faults that invalidate the playtest. Bring usability and balance questions to the
player. Keep minor cosmetic issues and speculative improvements on a short deferred list.

**After two unsuccessful corrective iterations on the same gameplay problem, stop.**
Count each attempted fix evaluated against the same expected behavior, even across sessions.
Record both attempts, expected and observed results, player impact and the simplest alternative
in TASKS.md. Mark that task BLOCKED. Get independent Codex review and a human decision to
simplify, redesign, defer or continue before a third attempt. Never waive a correctness
blocker or relax a test just to continue. Avoid broad experiments and premature optimization.

## Commands

The table describes project commands. The human-only Git rule takes precedence over every
instruction to run a command, including validation and benchmarks.

| Command                                   | Purpose                                                       |
| ----------------------------------------- | ------------------------------------------------------------- |
| `npm run dev`                             | Vite dev server (http://localhost:5173)                       |
| `npm test`                                | Vitest, single run                                            |
| `npm run lint`                            | ESLint (includes simulation boundary rules)                   |
| `npm run format` / `npm run format:check` | Prettier                                                      |
| `npm run typecheck`                       | `tsc --noEmit`                                                |
| `npm run build`                           | Type-check, then production build to `dist/` (no source maps) |
| `npm run build:debug`                     | Production build with source maps (`vite build --mode debug`) |
| `npm run bench`                           | Headless Node simulation benchmark                            |

An early local playtest can precede full validation. For release review, require passing
`npm run lint`, `npm test` and `npm run build` results. Use human-provided output for checks
that invoke Git. Record pending checks explicitly.

## Architecture rules

- `src/sim/` imports only `src/sim/` and `src/config/`. No PixiJS, DOM, `window`, `document`,
  `Math.random`, `Date.now` or `performance.now`. Lint (`local/sim-import-boundary`) and `tests/smoke/boundaries.test.ts` enforce this,
  sharing the path-resolving checker in `tools/import-boundaries.js`.
- `src/render/` and `src/ui/` read world state and never mutate it. `src/ai/` reads world state and only emits commands.
- All tunable numbers (balance, arena, presets, performance, rendering) live in `src/config/`. No magic numbers in systems.
- Per-unit state lives in parallel typed arrays preallocated to capacity. No per-unit allocation inside `step()`.
- A unit's ID is its array index for the whole match. Dead units are flagged, never compacted.
- Steering reads only the previous tick's state; integration is a separate pass.
- All randomness uses `src/sim/rng.ts`. Prefer vector maths over `sin`/`cos`/`atan2`/`exp` in the simulation.
- AI decisions run on tick intervals, never wall-clock time, and go through the command path.
- Neighbor caps may apply to local separation only, must be configurable, and must be listed under
  "Simulation approximations" in architecture.md. Never silently truncate combat, targeting,
  selection or victory queries.
- Do not implement deferred features (distance fields, Web Worker, GPU instancing, flow fields)
  unless a task explicitly calls for them. Keep the code compatible with them.
- Avoid expensive post-processing (full-screen blur/bloom filters, per-unit lights).

## Testing

- Every simulation behavior change ships with a seeded Vitest test in `tests/` (mirroring `src/`).
- Tests must be deterministic: fixed seeds, no wall-clock dependence.
- Do not update snapshots or pinned values (for example the RNG sequence) without explaining why in the change summary.

## Performance reporting

Report measurements with: browser and version, device/CPU/GPU, resolution and DPR, seed, units per side,
scenario, p50/p95 tick ms, frame ms/FPS, and build ID. Label targets as targets until measured.

## Workflow

- One writer per file at a time. Keep changes small and reviewable.
- Update the relevant TASKS.md rows in the same change.
- Task statuses: `TODO`, `IN PROGRESS`, `READY FOR REVIEW`, `BLOCKED`, `DONE`.
- Implementers set `READY FOR REVIEW`. A task becomes `DONE` only after its acceptance criteria are verified by review.
- When blocked, set `BLOCKED` and write the reason in the task row.
