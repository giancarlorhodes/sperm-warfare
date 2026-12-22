# Sperm Warfare

A browser-based real-time strategy game featuring massive autonomous microscopic armies,
science-inspired mechanics and a dark, cinematic, bioluminescent visual aesthetic.

Two armies race to a single egg. Redirect swarms, hold chokepoints and escort racers around the flank.

**Status:** Milestone 1, Phase 1B.3 (living visual identity: animated procedural swimmers, organic tissue obstacles, luminous egg and ambient atmosphere over the 1B.2 autonomous simulation). Not yet playable.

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

Open http://localhost:5173.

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

- **Quality:** `RENDER.quality` is `'high'` (default) or `'low'`. See `RENDER_QUALITY` for what changes: atlas phases and curl levels, swimmer glow, ambient mote counts, egg granules and tissue detail. Gameplay is identical at both levels.
- **Visual scale:** `RENDER.swimmer.visualScale` (default 1.35) enlarges swimmers on screen only; collision radii are unchanged.
- **Palette:** `RENDER.swimmer.palette` (cyan and amber, brightness-matched within 10%, tested).
- **Swimmer preview (development only):** run `npm run dev` and open http://localhost:5173/dev/preview.html for large swimmers, turning curl, desynchronised beats, the atlas sheet, mip behaviour and the egg. Add `?freeze=<seconds>` for a still frame. The page is not part of the production build.

## Project layout

```
src/
  main.ts      wiring only
  config/      all tunable values (balance, arena, presets, rendering)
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

- [architecture.md](architecture.md): game design and technical architecture
- [AGENTS.md](AGENTS.md): shared instructions for AI coding agents
- [CLAUDE.md](CLAUDE.md): Claude Code specific notes
- [TASKS.md](TASKS.md): task tracker
