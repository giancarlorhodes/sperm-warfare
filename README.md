# Sperm Warfare

A browser-based real-time strategy game featuring massive autonomous microscopic armies,
science-inspired mechanics and a dark, cinematic, bioluminescent visual aesthetic.

Two armies race to a single egg. Redirect swarms, hold chokepoints and escort racers around the flank.

**Play it:** <https://giancarlorhodes.github.io/sperm-warfare/>

**Status:** Milestone 1, Phase 1C.1A.3. A playable browser-based RTS prototype: autonomous racing armies, player selection and movement commands. Blocker and Hold mechanics are under development and are not yet available through normal player controls.

**New here? Read [HOW_TO_PLAY.md](HOW_TO_PLAY.md).**

Population targets (to be validated by benchmarks): 1,000 units per army (prototype),
10,000 (beta), 100,000 (stretch).

## Requirements

- Node.js 24 or newer (24 LTS recommended; see `.nvmrc`)
- A desktop browser with WebGL 2 and hardware acceleration

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:5173. Add `?mode=match` to command the cyan army in a player match. Press `?` in the game for help; see [HOW_TO_PLAY.md](HOW_TO_PLAY.md) for controls, settings and troubleshooting.

### URL parameters

Validated; invalid values fall back to the default with one console warning. The address bar is kept in sync with the current settings, so a copied link reproduces the same match.

| Parameter     | Values                                                                                                       | Default                |
| ------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------- |
| `mode`        | `sim` (watch), `match` (you command Cyan)                                                                    | `sim`                  |
| `preset`      | `squad` (10/army), `tactical` (100), `skirmish` (200), `battle` (500); sprites drawn larger at smaller sizes | `tactical`             |
| `seed`        | integer `0`..`4294967295`                                                                                    | `20261221`             |
| `quality`     | `high`, `low`                                                                                                | `high`                 |
| `speed`       | `0.25`, `0.5`, `1`, `2`                                                                                      | `1` (`0.5` in a match) |
| `autorestart` | `true`, `false` (ignored in a match)                                                                         | `true`                 |
| `debug`       | `lanes`, `stats` (comma-separated)                                                                           | off                    |

Example: `http://localhost:5173/?mode=match&preset=squad&seed=42&speed=0.25`.

Older links with `preset=small`, `medium` or `large` (1,000 / 5,000 / 10,000 per army) are no longer playable: they open the default Tactical preset and print a console warning. Those populations remain as internal regression and benchmark populations (`reference`, `bench5k`, `bench10k`) used only by tests and `npm run bench`.

## Scripts

| Script                | Description                                                       |
| --------------------- | ----------------------------------------------------------------- |
| `npm run dev`         | Start the Vite dev server                                         |
| `npm test`            | Run Vitest once                                                   |
| `npm run test:watch`  | Run Vitest in watch mode                                          |
| `npm run lint`        | ESLint                                                            |
| `npm run format`      | Format with Prettier                                              |
| `npm run typecheck`   | TypeScript type-check                                             |
| `npm run build`       | Type-check and build static files to `dist/` (no source maps)     |
| `npm run build:debug` | Same as build, but emits source maps for debugging a built bundle |
| `npm run preview`     | Serve `dist/` locally                                             |
| `npm run bench`       | Headless simulation benchmark (Node)                              |

## Rendering and visual settings

All visual values live in `src/config/render.ts`. None of them is read by the simulation.

- **Quality:** `RENDER.quality` is `'high'` (default) or `'low'`; also switchable in-game (Settings) or with `?quality=`. See `RENDER_QUALITY` for what changes: atlas phases and curl levels, swimmer glow, ambient mote counts, egg granules and tissue detail. Gameplay is identical at both levels.
- **Visual scale:** `RENDER.swimmer.visualScale` (default 1.35) enlarges swimmers on screen only; collision radii are unchanged.
- **Palette:** `RENDER.swimmer.palette` (cyan and amber, brightness-matched within 10%, tested).
- **Swimmer preview (development only):** run `npm run dev` and open http://localhost:5173/dev/preview.html for large swimmers, turning curl, desynchronised beats, the atlas sheet, mip behaviour and the egg. Add `?freeze=<seconds>` for a still frame. The page is not part of the production build.

Demonstration settings (auto-restart threshold, time limit, observation period, playback speeds) are in `src/config/demo.ts`; the orbit bands around the egg in `src/config/arrival.ts`.

## Project layout

```
src/
  main.ts      wiring and the demonstration controller
  app/         demonstration lifecycle, pause reasons, settings, keyboard map (pure, tested)
  config/      all tunable values (balance, arena, arrival, demo, presets, rendering, URL parser)
  sim/         pure deterministic simulation (no DOM, no PixiJS)
  ai/          tick-based opponent (Milestone 2)
  loop/        fixed-step clock, interpolation, replay (Phase 1B)
  input/       selection and commands (Phase 1C)
  render/      PixiJS v8 WebGL rendering (procedural textures baked at startup)
  dev/         development-only preview page script (not in the production build)
  ui/          DOM HUD and controls
tests/         Vitest tests mirroring src/
bench/         headless benchmarks
dev/           development-only HTML pages (served by `npm run dev` only)
```

## Documentation

- [HOW_TO_PLAY.md](HOW_TO_PLAY.md): player guide for the current version
- [architecture.md](architecture.md): game design and technical architecture
- [AGENTS.md](AGENTS.md): shared instructions for AI coding agents
- [CLAUDE.md](CLAUDE.md): Claude Code specific notes
- [TASKS.md](TASKS.md): task tracker
