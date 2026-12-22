import { buildMatchConfig, LOOP } from './config';
import { FixedStepClock } from './loop/clock';
import { RollingStats } from './loop/stats';
import { createArenaLayer } from './render/arena-layer';
import { createEggLayer } from './render/egg-layer';
import { createRenderer, type GameRenderer } from './render/renderer';
import { createSwarmLayer } from './render/swarm-layer';
import { arrivedCount, createMatch, step, TEAM_BLUE, TEAM_RED } from './sim';
import { createHud } from './ui/hud';

/**
 * Entry point: wiring only.
 * Real time -> FixedStepClock -> whole simulation ticks (30 Hz) -> render with
 * interpolation alpha. The simulation never sees wall-clock time.
 */
async function main(): Promise<void> {
  const gameEl = document.getElementById('game');
  const hudEl = document.getElementById('hud');
  if (!gameEl || !hudEl) throw new Error('Missing #game or #hud element in index.html');

  const hud = createHud(hudEl, __BUILD_ID__);

  const config = buildMatchConfig();
  const world = createMatch(config, config.sim.defaultSeed);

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

  const swarm = createSwarmLayer(world);
  renderer.world.addChild(
    createArenaLayer(world.arena),
    swarm.container,
    createEggLayer(world.arena),
  );

  const clock = new FixedStepClock({
    tickMs: 1000 / config.sim.tickRate,
    maxCatchUpTicks: LOOP.maxCatchUpTicks,
    maxFrameDeltaMs: LOOP.maxFrameDeltaMs,
  });
  const tickTimes = new RollingStats(LOOP.statsWindow);
  const hudInterval = 1000 / LOOP.hudUpdateHz;
  let lastHud = -Infinity;

  const onFrame = (): void => {
    const now = performance.now();
    const advance = clock.advance(now);
    for (let k = 0; k < advance.ticks; k++) {
      const t0 = performance.now();
      step(world);
      tickTimes.push(performance.now() - t0);
    }
    swarm.sync(world, advance.alpha);
    if (now - lastHud >= hudInterval) {
      lastHud = now;
      hud.setStatus(
        `seed ${world.seed} · t ${(world.tick / config.sim.tickRate).toFixed(1)}s · ` +
          `arrived ${arrivedCount(world, TEAM_BLUE)} / ${arrivedCount(world, TEAM_RED)} · ` +
          `tick avg ${tickTimes.mean().toFixed(2)} p95 ${tickTimes.percentile(95).toFixed(2)} ms` +
          (clock.droppedTotal > 0 ? ` · dropped ${clock.droppedTotal}` : ''),
      );
    }
  };
  renderer.app.ticker.add(onFrame);

  const onVisibility = (): void => {
    if (document.hidden) clock.pause();
    else clock.resume(performance.now());
  };
  document.addEventListener('visibilitychange', onVisibility);

  // Dev only: tear down on hot reload so canvases and GPU resources don't stack up.
  import.meta.hot?.dispose(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    renderer.app.ticker.remove(onFrame);
    swarm.destroy();
    renderer.destroy();
  });
}

void main();
