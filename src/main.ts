import { buildMatchConfig, LOOP } from './config';
import { RENDER, RENDER_QUALITY } from './config/render';
import { FixedStepClock } from './loop/clock';
import { RollingStats } from './loop/stats';
import { createAmbientLayer } from './render/ambient-layer';
import { createArenaLayer } from './render/arena-layer';
import { createEggLayer } from './render/egg-layer';
import { createRenderer, type GameRenderer } from './render/renderer';
import { createSwarmLayer } from './render/swarm-layer';
import { arrivedCount, createMatch, step, TEAM_BLUE, TEAM_RED } from './sim';
import { createHud } from './ui/hud';

/**
 * Entry point: wiring only.
 * Real time -> FixedStepClock -> whole simulation ticks (30 Hz) -> render with
 * interpolation alpha. The simulation never sees wall-clock time, and no
 * rendering or quality setting is passed to it.
 */
async function main(): Promise<void> {
  const gameEl = document.getElementById('game');
  const hudEl = document.getElementById('hud');
  if (!gameEl || !hudEl) throw new Error('Missing #game or #hud element in index.html');

  const hud = createHud(hudEl, __BUILD_ID__);

  const config = buildMatchConfig();
  const world = createMatch(config, config.sim.defaultSeed);
  const quality = RENDER_QUALITY[RENDER.quality];

  let renderer: GameRenderer;
  try {
    renderer = await createRenderer(gameEl);
  } catch (err) {
    console.error(err);
    hud.showError(
      'Could not start WebGL. Try an up-to-date desktop browser with hardware acceleration enabled.',
    );
    return;
  }

  const ambient = RENDER.ambient;
  const motes = {
    salt: 0,
    sway: ambient.sway,
    swayPeriodMin: ambient.swayPeriodMin,
    swayPeriodMax: ambient.swayPeriodMax,
  };
  const arenaLayer = createArenaLayer(world.arena, quality, RENDER.obstacle.filletRadius);
  const farMotes = createAmbientLayer(world.arena, {
    ...motes,
    salt: 61,
    count: quality.ambientFar,
    color: ambient.farColor,
    alpha: ambient.farAlpha,
    size: ambient.farSize,
    speed: ambient.farSpeed,
  });
  const swarm = createSwarmLayer(world, quality, renderer.app.renderer);
  const egg = createEggLayer(world.arena, quality);
  const nearMotes = createAmbientLayer(world.arena, {
    ...motes,
    salt: 62,
    count: quality.ambientNear,
    color: ambient.nearColor,
    alpha: ambient.nearAlpha,
    size: ambient.nearSize,
    speed: ambient.nearSpeed,
  });
  renderer.world.addChild(
    arenaLayer.container,
    farMotes.container,
    swarm.container,
    egg.container,
    nearMotes.container,
  );

  const clock = new FixedStepClock({
    tickMs: 1000 / config.sim.tickRate,
    maxCatchUpTicks: LOOP.maxCatchUpTicks,
    maxFrameDeltaMs: LOOP.maxFrameDeltaMs,
  });
  const tickTimes = new RollingStats(LOOP.statsWindow);
  const renderTimes = new RollingStats(LOOP.statsWindow);
  const hudInterval = 1000 / LOOP.hudUpdateHz;
  let lastHud = -Infinity;
  let lastFrame: number | null = null;
  /** Render (animation) time in seconds; frozen while the tab is hidden. */
  let renderTime = 0;

  const onFrame = (): void => {
    const now = performance.now();
    const advance = clock.advance(now);
    for (let k = 0; k < advance.ticks; k++) {
      const t0 = performance.now();
      step(world);
      tickTimes.push(performance.now() - t0);
    }
    const dt =
      lastFrame === null || clock.paused
        ? 0
        : Math.min(now - lastFrame, LOOP.maxFrameDeltaMs) / 1000;
    lastFrame = now;
    renderTime += dt;

    const r0 = performance.now();
    swarm.sync(world, advance.alpha, dt);
    egg.update(renderTime);
    arenaLayer.update(renderTime);
    farMotes.update(renderTime);
    nearMotes.update(renderTime);
    renderTimes.push(performance.now() - r0);

    if (now - lastHud >= hudInterval) {
      lastHud = now;
      hud.setStatus(
        `seed ${world.seed} · t ${(world.tick / config.sim.tickRate).toFixed(1)}s · ` +
          `arrived ${arrivedCount(world, TEAM_BLUE)} / ${arrivedCount(world, TEAM_RED)} · ` +
          `tick avg ${tickTimes.mean().toFixed(2)} p95 ${tickTimes.percentile(95).toFixed(2)} ms · ` +
          `render cpu p95 ${renderTimes.percentile(95).toFixed(2)} ms · ` +
          `fps ${renderer.app.ticker.FPS.toFixed(0)} · ${RENDER.quality}` +
          (clock.droppedTotal > 0 ? ` · dropped ${clock.droppedTotal}` : ''),
      );
    }
  };
  renderer.app.ticker.add(onFrame);

  const onVisibility = (): void => {
    if (document.hidden) {
      clock.pause();
    } else {
      clock.resume(performance.now());
      lastFrame = null;
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Dev only: tear down on hot reload so canvases and GPU resources don't stack up.
  import.meta.hot?.dispose(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    renderer.app.ticker.remove(onFrame);
    swarm.destroy();
    egg.destroy();
    arenaLayer.destroy();
    farMotes.destroy();
    nearMotes.destroy();
    renderer.destroy();
  });
}

void main();
