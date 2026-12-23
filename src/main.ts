import { buildMatchConfig, LOOP } from './config';
import { DEMO, nextSeed, MAX_SEED } from './config/demo';
import { RENDER, RENDER_QUALITY, type RenderQualityName } from './config/render';
import { parseUrlOptions } from './config/url';
import { keyAction, type KeyAction } from './app/keys';
import { DemoLifecycle } from './app/lifecycle';
import { PauseState } from './app/pause';
import { diffSettings, settingsFromUrl, settingsToSearch, type DemoSettings } from './app/settings';
import { FixedStepClock } from './loop/clock';
import { RollingStats } from './loop/stats';
import { createAmbientLayer, type AmbientLayer } from './render/ambient-layer';
import { createArenaLayer, type ArenaLayer } from './render/arena-layer';
import { createEggLayer, type EggLayer } from './render/egg-layer';
import { createRenderer, type GameRenderer } from './render/renderer';
import { createSwarmLayer, type SwarmLayer } from './render/swarm-layer';
import { capMipLevels, createSwimmerAtlas, type SwimmerAtlas } from './render/swimmer-atlas';
import { Container } from 'pixi.js';
import {
  arrivedCount,
  createMatch,
  resetMatch,
  step,
  swimmingCount,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from './sim';
import { createHud, type DebugModel, type HudModel, type UiAction } from './ui/hud';

/**
 * Entry point and demonstration controller (app layer).
 *
 * Real time -> FixedStepClock (x playback speed) -> whole simulation ticks
 * (30 Hz) -> render with interpolation alpha. The simulation never sees
 * wall-clock time, playback speed or any rendering setting; demonstration
 * policy (pause, restart, observation countdown) lives here, not in src/sim.
 *
 * Resources: a normal restart reuses the world buffers (resetMatch) and every
 * render layer. A population change rebuilds the world and the swarm
 * particles only; a quality change rebuilds the visual layers and atlas. The
 * Pixi application, ticker callback and DOM listeners are created once.
 */

/** Visual layers that depend on the rendering quality. */
interface Visuals {
  readonly quality: RenderQualityName;
  readonly atlas: SwimmerAtlas;
  readonly arena: ArenaLayer;
  readonly far: AmbientLayer;
  readonly egg: EggLayer;
  readonly near: AmbientLayer;
  destroy(): void;
}

function buildVisuals(
  world: World,
  qualityName: RenderQualityName,
  renderer: GameRenderer,
  showLanes: boolean,
): Visuals {
  const quality = RENDER_QUALITY[qualityName];
  const ambient = RENDER.ambient;
  const motes = {
    sway: ambient.sway,
    swayPeriodMin: ambient.swayPeriodMin,
    swayPeriodMax: ambient.swayPeriodMax,
  };
  const atlas = createSwimmerAtlas({ quality });
  capMipLevels(renderer.app.renderer, atlas.source, RENDER.atlas.maxMipLevel);
  const arena = createArenaLayer(world.arena, quality, RENDER.obstacle.filletRadius);
  arena.setLanesVisible(showLanes);
  const far = createAmbientLayer(world.arena, {
    ...motes,
    salt: 61,
    count: quality.ambientFar,
    color: ambient.farColor,
    alpha: ambient.farAlpha,
    size: ambient.farSize,
    speed: ambient.farSpeed,
  });
  const egg = createEggLayer(world.arena, quality);
  const near = createAmbientLayer(world.arena, {
    ...motes,
    salt: 62,
    count: quality.ambientNear,
    color: ambient.nearColor,
    alpha: ambient.nearAlpha,
    size: ambient.nearSize,
    speed: ambient.nearSpeed,
  });
  return {
    quality: qualityName,
    atlas,
    arena,
    far,
    egg,
    near,
    destroy() {
      arena.destroy();
      far.destroy();
      egg.destroy();
      near.destroy();
      atlas.destroy();
    },
  };
}

function randomSeed(): number {
  // App layer only: the simulation itself never uses unseeded randomness.
  return crypto.getRandomValues(new Uint32Array(1))[0] % (MAX_SEED + 1);
}

async function main(): Promise<void> {
  const gameEl = document.getElementById('game');
  const hudEl = document.getElementById('hud');
  if (!gameEl || !hudEl) throw new Error('Missing #game or #hud element in index.html');

  const parsed = parseUrlOptions(location.search);
  if (parsed.warnings.length > 0) {
    console.warn(`URL parameters: ${parsed.warnings.join(' ')} Using defaults for those values.`);
  }
  let settings: DemoSettings = settingsFromUrl(parsed.options);

  const pause = new PauseState();
  const hud = createHud(hudEl, {
    onAction: (a) => runAction(a),
    onSpeed: (s) => applySettings({ ...settings, speed: s }),
    onSettingsOpen: (open) => setPauseReason('settings', open),
    onApplySettings: (next) => applySettings(next),
    randomSeed,
  });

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

  // ------------------------------------------------------------ scene
  let world = createMatch(buildMatchConfig(settings.preset), settings.seed);
  let visuals = buildVisuals(world, settings.quality, renderer, settings.showLanes);
  let swarm: SwarmLayer = createSwarmLayer(world, visuals.atlas);
  const slots = {
    arena: new Container(),
    far: new Container(),
    swarm: new Container(),
    egg: new Container(),
    near: new Container(),
  };
  renderer.world.addChild(slots.arena, slots.far, slots.swarm, slots.egg, slots.near);
  const attachVisuals = (): void => {
    slots.arena.addChild(visuals.arena.container);
    slots.far.addChild(visuals.far.container);
    slots.egg.addChild(visuals.egg.container);
    slots.near.addChild(visuals.near.container);
  };
  attachVisuals();
  slots.swarm.addChild(swarm.container);

  const clock = new FixedStepClock({
    tickMs: 1000 / world.config.sim.tickRate,
    maxCatchUpTicks: LOOP.maxCatchUpTicks,
    maxFrameDeltaMs: LOOP.maxFrameDeltaMs,
  });
  clock.speed = settings.speed;
  const lifecycle = new DemoLifecycle({
    autoRestart: settings.autoRestart,
    arrivalThreshold: DEMO.arrivalThreshold,
    maxSeconds: DEMO.maxSeconds,
    observeSeconds: DEMO.observeSeconds,
    tickRate: world.config.sim.tickRate,
  });
  const tickTimes = new RollingStats(LOOP.statsWindow);
  const renderTimes = new RollingStats(LOOP.statsWindow);
  hud.setDebugVisible(settings.showStats);

  // --------------------------------------------------------- lifecycle
  const syncUrl = (): void => {
    const url = `${location.pathname}${settingsToSearch(settings)}${location.hash}`;
    if (url !== `${location.pathname}${location.search}${location.hash}`) {
      history.replaceState(null, '', url);
    }
  };

  /** Restarts the match in place (buffers, particles and layers reused). */
  const restart = (seed: number): void => {
    settings = { ...settings, seed: seed >>> 0 };
    resetMatch(world, settings.seed);
    swarm.reset(world);
    clock.reset();
    if (!pause.paused) clock.resume(performance.now());
    lifecycle.reset();
    tickTimes.clear();
    renderTimes.clear();
    syncUrl();
    refreshHud();
  };

  const rebuildPopulation = (): void => {
    swarm.destroy();
    world = createMatch(buildMatchConfig(settings.preset), settings.seed);
    swarm = createSwarmLayer(world, visuals.atlas);
    slots.swarm.addChild(swarm.container);
  };

  const rebuildQuality = (): void => {
    const oldSwarm = swarm;
    const oldVisuals = visuals;
    for (const slot of Object.values(slots)) slot.removeChildren();
    visuals = buildVisuals(world, settings.quality, renderer, settings.showLanes);
    attachVisuals();
    swarm = createSwarmLayer(world, visuals.atlas);
    slots.swarm.addChild(swarm.container);
    // Render once with the new layers so no GPU bind group still references
    // the old textures, then free them.
    renderer.app.render();
    oldSwarm.destroy();
    oldVisuals.destroy();
  };

  function setPauseReason(reason: 'manual' | 'hidden' | 'settings', active: boolean): void {
    if (!pause.set(reason, active)) return;
    if (pause.paused) clock.pause();
    else clock.resume(performance.now());
    refreshHud();
  }

  function applySettings(next: DemoSettings): void {
    const change = diffSettings(settings, next);
    if (!change.any) return;
    const prev = settings;
    settings = next;
    clock.speed = next.speed;
    if (next.autoRestart !== prev.autoRestart)
      lifecycle.setAutoRestart(next.autoRestart, world.tick);
    if (next.showLanes !== prev.showLanes) visuals.arena.setLanesVisible(next.showLanes);
    hud.setDebugVisible(next.showStats);
    if (change.rebuildPopulation) rebuildPopulation();
    if (change.rebuildQuality) rebuildQuality();
    if (change.restart) restart(next.seed);
    syncUrl();
    refreshHud();
  }

  function runAction(action: UiAction | KeyAction): void {
    switch (action) {
      case 'togglePause':
        setPauseReason('manual', !pause.manual);
        break;
      case 'restart':
        restart(world.seed);
        break;
      case 'newSeed':
        restart(randomSeed());
        break;
      case 'toggleDebug':
        applySettings({ ...settings, showStats: !settings.showStats });
        break;
      case 'toggleHelp':
        hud.setHelpVisible(!hud.helpVisible);
        break;
      case 'toggleSettings':
        if (hud.settingsOpen) hud.closeSettings();
        else hud.openSettings(settings);
        break;
      case 'toggleFullscreen':
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen?.().catch(() => undefined);
        break;
      case 'close':
        hud.closeTop();
        break;
    }
  }

  // --------------------------------------------------------------- HUD
  const hudModel: HudModel = {
    teams: [
      { population: 0, swimming: 0, arrived: 0 },
      { population: 0, swimming: 0, arrived: 0 },
    ],
    elapsed: 0,
    speed: settings.speed,
    status: 'running',
    countdown: null,
    seed: settings.seed,
  };
  const debugModel: DebugModel = {
    buildId: __BUILD_ID__,
    seed: 0,
    preset: settings.preset,
    quality: settings.quality,
    totalUnits: 0,
    swimming: 0,
    orbiting: 0,
    absorbed: 0,
    fps: 0,
    tickRate: 0,
    tickAvg: 0,
    tickP95: 0,
    renderP95: 0,
    dropped: 0,
    fallbacks: 0,
  };
  let ticksSinceHud = 0;
  let lastHud = performance.now();
  function refreshHud(): void {
    const now = performance.now();
    const rate = world.config.sim.tickRate;
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      const v = hudModel.teams[team];
      v.population = world.perTeam;
      v.swimming = swimmingCount(world, team);
      v.arrived = arrivedCount(world, team);
    }
    hudModel.elapsed = world.tick / rate;
    hudModel.speed = settings.speed;
    hudModel.status = pause.paused ? 'paused' : lifecycle.phase;
    hudModel.countdown = lifecycle.countdown(world.tick);
    hudModel.seed = world.seed;
    hud.update(hudModel);

    if (hud.debugVisible) {
      const st = world.stats;
      debugModel.seed = world.seed;
      debugModel.preset = settings.preset;
      debugModel.quality = visuals.quality;
      debugModel.totalUnits = world.capacity;
      debugModel.swimming = hudModel.teams[0].swimming + hudModel.teams[1].swimming;
      debugModel.orbiting = st.orbiting[0] + st.orbiting[1];
      debugModel.absorbed = st.absorbed[0] + st.absorbed[1];
      debugModel.fps = renderer.app.ticker.FPS;
      const elapsed = (now - lastHud) / 1000;
      if (elapsed > 0.05) debugModel.tickRate = ticksSinceHud / elapsed;
      debugModel.tickAvg = tickTimes.mean();
      debugModel.tickP95 = tickTimes.percentile(95);
      debugModel.renderP95 = renderTimes.percentile(95);
      debugModel.dropped = clock.droppedTotal;
      debugModel.fallbacks = st.totalCollisionFallbacks;
      hud.updateDebug(debugModel);
    }
    ticksSinceHud = 0;
    lastHud = now;
  }

  // ------------------------------------------------------------- frame
  const hudInterval = 1000 / LOOP.hudUpdateHz;
  let lastFrame: number | null = null;
  /** Animation time in simulated seconds: frozen while paused, scaled by speed. */
  let renderTime = 0;

  const onFrame = (): void => {
    const now = performance.now();
    const advance = clock.advance(now);
    let alpha = advance.alpha;
    for (let k = 0; k < advance.ticks; k++) {
      const t0 = performance.now();
      step(world);
      tickTimes.push(performance.now() - t0);
      ticksSinceHud++;
      const arrived = arrivedCount(world, TEAM_BLUE) + arrivedCount(world, TEAM_RED);
      if (lifecycle.update(world.tick, arrived, world.capacity)) {
        restart(nextSeed(world.seed));
        alpha = 0;
        break;
      }
    }
    const dt =
      lastFrame === null || clock.paused
        ? 0
        : (Math.min(now - lastFrame, LOOP.maxFrameDeltaMs) / 1000) * clock.speed;
    lastFrame = now;
    renderTime += dt;

    const r0 = performance.now();
    swarm.sync(world, alpha, dt);
    visuals.egg.update(renderTime);
    visuals.arena.update(renderTime);
    visuals.far.update(renderTime);
    visuals.near.update(renderTime);
    renderTimes.push(performance.now() - r0);

    if (now - lastHud >= hudInterval) refreshHud();
  };
  renderer.app.ticker.add(onFrame);

  // ------------------------------------------------------------ input
  const onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target instanceof HTMLElement ? e.target : null;
    const action = keyAction({
      key: e.key,
      code: e.code,
      repeat: e.repeat,
      ctrlKey: e.ctrlKey,
      metaKey: e.metaKey,
      altKey: e.altKey,
      isComposing: e.isComposing,
      targetTag: target?.tagName,
      targetEditable: target?.isContentEditable,
    });
    if (action === null) {
      // Swallow auto-repeat of handled keys (e.g. holding Space) so nothing else reacts.
      if (e.repeat && e.code === 'Space' && !target?.closest('input, textarea, select')) {
        e.preventDefault();
      }
      return;
    }
    if (action === 'close' && !hud.settingsOpen && !hud.helpVisible) return;
    e.preventDefault();
    runAction(action);
  };
  window.addEventListener('keydown', onKeyDown);

  const onVisibility = (): void => {
    lastFrame = null;
    setPauseReason('hidden', document.hidden);
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (document.hidden) onVisibility();

  // Fit the arena between the HUD bars (they change height on narrow screens).
  const updateInsets = (): void => {
    const { top, bottom } = hud.insets();
    renderer.setInsets(top, bottom);
  };
  const resizeObserver = new ResizeObserver(updateInsets);
  resizeObserver.observe(hudEl);
  for (const child of Array.from(hudEl.children)) resizeObserver.observe(child);
  window.addEventListener('resize', updateInsets);
  updateInsets();
  syncUrl();
  refreshHud();

  // Diagnostics for automated browser validation (development or ?debug=stats only).
  if (import.meta.env.DEV || parsed.options.showStats) {
    (window as unknown as Record<string, unknown>).__spermWarfare = {
      get tick() {
        return world.tick;
      },
      get seed() {
        return world.seed;
      },
      get capacity() {
        return world.capacity;
      },
      get stats() {
        return {
          orbiting: Array.from(world.stats.orbiting),
          absorbed: Array.from(world.stats.absorbed),
          arrived: [arrivedCount(world, 0), arrivedCount(world, 1)],
        };
      },
      get particles() {
        return swarm.particleCount;
      },
      get stageNodes() {
        let n = 0;
        const walk = (c: Container): void => {
          n++;
          for (const ch of c.children) walk(ch as Container);
        };
        walk(renderer.app.stage);
        return n;
      },
      get domNodes() {
        return hudEl.getElementsByTagName('*').length;
      },
      get paused() {
        return pause.paused;
      },
      get phase() {
        return lifecycle.phase;
      },
      restart: () => restart(world.seed),
    };
  }

  // Dev only: tear down on hot reload so canvases and GPU resources don't stack up.
  import.meta.hot?.dispose(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('resize', updateInsets);
    resizeObserver.disconnect();
    renderer.app.ticker.remove(onFrame);
    swarm.destroy();
    visuals.destroy();
    renderer.destroy();
  });
}

void main();
