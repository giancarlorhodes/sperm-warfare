import { buildMatchConfig, LOOP, MATCH_RULES, SIM_RULES } from './config';
import { GUIDE, INPUT } from './config/input';
import { DEMO, nextSeed, MAX_SEED } from './config/demo';
import { RENDER, RENDER_QUALITY, type RenderQualityName } from './config/render';
import { parseUrlOptions } from './config/url';
import { keyAction, type KeyAction } from './app/keys';
import { DemoLifecycle } from './app/lifecycle';
import { MatchController } from './app/match-controller';
import { MatchLifecycle } from './app/match-lifecycle';
import { BattlefieldInput } from './input/battlefield-input';
import { createOrderLayer, queuedMoves } from './render/order-layer';
import { createRaceLayer } from './render/race-layer';
import { RaceFeedback } from './app/race-feedback';
import { summarizeResult } from './app/result-summary';
import { createSelectionLayer, type SelectionLayer } from './render/selection-layer';
import { PauseState } from './app/pause';
import { diffSettings, settingsFromUrl, settingsToSearch, type DemoSettings } from './app/settings';
import { FixedStepClock } from './loop/clock';
import { RollingStats } from './loop/stats';
import { createAmbientLayer, type AmbientLayer } from './render/ambient-layer';
import { createArenaLayer, type ArenaLayer } from './render/arena-layer';
import { createEggLayer, type EggLayer } from './render/egg-layer';
import { leftInsetFor } from './render/camera';
import { createRenderer, type GameRenderer } from './render/renderer';
import { createSwarmLayer, type SwarmLayer } from './render/swarm-layer';
import { capMipLevels, createSwimmerAtlas, type SwimmerAtlas } from './render/swimmer-atlas';
import { Container } from 'pixi.js';
import {
  arrivedCount,
  createMatch,
  OUTCOME_CANCELLED,
  OUTCOME_COMPLETED,
  OUTCOME_INVALID,
  OUTCOME_STUCK,
  OUTCOME_SUPERSEDED,
  OUTCOME_TIMEOUT,
  RESULT_NONE,
  resetMatch,
  step,
  swimmingCount,
  TEAM_BLUE,
  TEAM_RED,
  type World,
} from './sim';
import { createHud, type DebugModel, type HudModel, type UiAction } from './ui/hud';
import type { BlockersPrototype } from './dev/blockers/prototype';
import type { B1Prototype } from './dev/blockers/b1/prototype';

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

  // Pages opts into B.1 only. The legacy Hold prototype stays development-only.
  const allowTeleport = import.meta.env.DEV || import.meta.env.VITE_TELEPORT_BLOCKERS === '1';
  const blockersFlags = allowTeleport ? await import('./dev/blockers/flag') : null;
  const parsed = parseUrlOptions(
    blockersFlags ? blockersFlags.stripBlockersParam(location.search) : location.search,
  );
  if (parsed.warnings.length > 0) {
    console.warn(`URL parameters: ${parsed.warnings.join(' ')} Using defaults for those values.`);
  }
  let settings: DemoSettings = settingsFromUrl(parsed.options);
  /** Simulation (1B.4 demonstration) or player match (Phase 1C.1). Fixed per page load in Checkpoint A. */
  const mode = parsed.options.mode;
  const isMatch = mode === 'match';
  // Variant: blockers=1 → legacy Checkpoint B; blockers=2 → B.1 (teleporting Blockers).
  const prototypeFlag = blockersFlags?.prototypeFlag(location.search, mode) ?? null;
  if (prototypeFlag?.reason) console.info(prototypeFlag.reason);
  const blockersFlag = blockersFlags?.blockersFlag(location.search, mode) ?? null;
  /** The prototype instance (null in ordinary matches). */
  let proto: BlockersPrototype | B1Prototype | null = null;
  /** The B.1 prototype when active (extra hooks: step extension, pointer, counts). */
  let b1: B1Prototype | null = null;
  const rules = isMatch ? MATCH_RULES : SIM_RULES;
  const matchConfig = (): ReturnType<typeof buildMatchConfig> =>
    buildMatchConfig(settings.preset, undefined, { rules });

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
  /** Render-only sprite scale of the current preset (also widens the click tolerance). */
  const displayScale = (): number => RENDER.presetDisplayScale[settings.preset];
  let world = createMatch(matchConfig(), settings.seed);
  let visuals = buildVisuals(world, settings.quality, renderer, settings.showLanes);
  let swarm: SwarmLayer = createSwarmLayer(world, visuals.atlas, displayScale());
  const slots = {
    arena: new Container(),
    far: new Container(),
    swarm: new Container(),
    egg: new Container(),
    near: new Container(),
  };
  const overlay = new Container();
  renderer.world.addChild(slots.arena, slots.far, slots.swarm, slots.egg, slots.near, overlay);

  // Player-match input pipeline and feedback layers (unused in simulation mode).
  const controller = new MatchController(world, renderer.camera);
  controller.displayScale = displayScale();
  const matchLife = new MatchLifecycle();
  let selectionLayer: SelectionLayer = createSelectionLayer(world.capacity, displayScale());
  /** Badge safe area (viewport minus HUD bars and the open guide), reapplied after rebuilds. */
  let safeArea = { x0: 0, y0: 0, x1: window.innerWidth, y1: window.innerHeight };
  const orderLayer = createOrderLayer();
  // Read-only race feedback (nearest to egg, order lines, result highlight).
  const raceFeedback = new RaceFeedback(world.config.orders.maxGroups);
  const raceLayer = createRaceLayer();
  // Battlefield pointer input. The visuals are looked up at call time because
  // a population change replaces the selection layer.
  const input = new BattlefieldInput(
    controller,
    {
      setBox: (box) => selectionLayer.setBox(box),
      ping: (x, y, valid) => orderLayer.ping(x, y, valid),
      clearPing: () => orderLayer.clearPing(),
    },
    INPUT.dragThresholdPx,
  );
  overlay.addChild(selectionLayer.rings, raceLayer.container, orderLayer.container);
  renderer.app.stage.addChild(selectionLayer.screen);
  let queuedCache: { x: number; y: number }[] = [];
  /** Bottom HUD bar height (CSS px), cached by updateInsets. */
  let bottomInset = 0;
  let queuedCount = -1;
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
    const search = settingsToSearch(settings, mode);
    const kept =
      proto && blockersFlags ? blockersFlags.withBlockersParam(search, b1 ? '2' : '1') : search;
    const url = `${location.pathname}${kept}${location.hash}`;
    if (url !== `${location.pathname}${location.search}${location.hash}`) {
      history.replaceState(null, '', url);
    }
  };

  /** Restarts the match in place (buffers, particles and layers reused). */
  const restart = (seed: number): void => {
    settings = { ...settings, seed: seed >>> 0 };
    resetMatch(world, settings.seed);
    controller.reset();
    input.reset();
    raceFeedback.reset();
    proto?.reset();
    queuedCount = -1;
    if (isMatch) {
      // Back to the paused briefing at tick 0.
      matchLife.reset();
      hud.showResult(null);
      hud.setHelpVisible(true);
      updateInsets();
      pause.set('manual', true);
      clock.pause();
    }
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
    world = createMatch(matchConfig(), settings.seed);
    swarm = createSwarmLayer(world, visuals.atlas, displayScale());
    slots.swarm.addChild(swarm.container);
    controller.setWorld(world);
    controller.displayScale = displayScale();
    raceFeedback.reset();
    input.reset();
    selectionLayer.destroy();
    selectionLayer = createSelectionLayer(world.capacity, displayScale());
    selectionLayer.setSafeArea(safeArea);
    overlay.addChildAt(selectionLayer.rings, 0);
    renderer.app.stage.addChild(selectionLayer.screen);
    proto?.setWorld(world);
  };

  const rebuildQuality = (): void => {
    const oldSwarm = swarm;
    const oldVisuals = visuals;
    for (const slot of Object.values(slots)) slot.removeChildren();
    visuals = buildVisuals(world, settings.quality, renderer, settings.showLanes);
    attachVisuals();
    swarm = createSwarmLayer(world, visuals.atlas, displayScale());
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
        if (isMatch) {
          if (matchLife.phase === 'ended') break;
          // The guide stays open: it is docked beside the arena, not over it.
          if (matchLife.phase === 'briefing') matchLife.start();
        }
        setPauseReason('manual', !pause.manual);
        break;
      case 'selectAll':
        controller.selectAll();
        refreshHud();
        break;
      case 'resumeAutonomy': {
        // Resume must run even without a prototype (normal match): never inside ?.().
        const resumeCmd = controller.resume();
        proto?.noteResume(resumeCmd);
        queuedCount = -1;
        refreshHud();
        break;
      }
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
        // Never touches the pause state (a manual pause survives the guide).
        hud.setHelpVisible(!hud.helpVisible, true);
        updateInsets();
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
        if (!hud.closeTop() && isMatch) controller.clearSelection();
        updateInsets();
        refreshHud();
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
    match: isMatch
      ? { briefing: true, selected: 0, ordered: 0, queued: 0, nearest: [-1, -1] }
      : null,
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
    orders: '',
  };
  let ticksSinceHud = 0;
  let lastHud = performance.now();
  function refreshHud(): void {
    const now = performance.now();
    const rate = world.config.sim.tickRate;
    for (const team of [TEAM_BLUE, TEAM_RED]) {
      const v = hudModel.teams[team];
      v.population = world.perTeam;
      v.swimming = b1 ? b1.racerCount(world, team) : swimmingCount(world, team);
      v.arrived = arrivedCount(world, team);
    }
    hudModel.elapsed = world.tick / rate;
    hudModel.speed = settings.speed;
    if (hudModel.match) {
      controller.selection.prune(world, TEAM_BLUE);
      hudModel.match.briefing = matchLife.phase === 'briefing';
      hudModel.match.selected = controller.selection.count;
      hudModel.match.ordered = world.orders.activeMoves[controller.team];
      hudModel.match.queued = controller.queue.pending.length;
      if (settings.showNearest && world.match.result === RESULT_NONE) {
        raceFeedback.update(world, controller.team);
        const near = hudModel.match.nearest ?? [-1, -1];
        for (let t = 0; t < 2; t++) {
          near[t] = raceFeedback.nearest[t] >= 0 ? raceFeedback.distance[t] : -1;
        }
        hudModel.match.nearest = near;
      } else hudModel.match.nearest = null;
      hudModel.status =
        matchLife.phase === 'ended' ? 'complete' : pause.paused ? 'paused' : 'running';
      hudModel.countdown = null;
    } else {
      hudModel.status = pause.paused ? 'paused' : lifecycle.phase;
      hudModel.countdown = lifecycle.countdown(world.tick);
    }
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
      const oc = world.orders.outcomes;
      debugModel.orders = isMatch
        ? `done ${oc[OUTCOME_COMPLETED]} · repl ${oc[OUTCOME_SUPERSEDED]} · cancel ${oc[OUTCOME_CANCELLED]} · stuck ${oc[OUTCOME_STUCK]} · timeout ${oc[OUTCOME_TIMEOUT]} · invalid ${oc[OUTCOME_INVALID]} · cmds ${world.orders.commandsApplied}/${world.orders.commandsRejected}${controller.log.complete ? '' : ' · LOG INCOMPLETE'}`
        : 'n/a';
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
      if (isMatch) {
        if (!matchLife.canTick) break;
        const t0 = performance.now();
        const applied = controller.commandsForStep();
        b1?.beforeStep();
        step(world, applied, b1?.stepExtension);
        tickTimes.push(performance.now() - t0);
        // Tick boundary: the prototype reads each step's command outcomes.
        proto?.afterStep(applied);
        ticksSinceHud++;
        queuedCount = -1;
        if (world.match.result !== RESULT_NONE) {
          matchLife.end();
          hud.showResult(
            summarizeResult(
              world,
              controller.team,
              controller.log.length,
              controller.log.complete,
              b1 ? (w, t) => b1!.racerCount(w, t) : undefined,
            ),
          );
          refreshHud();
          break;
        }
        continue;
      }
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
    if (isMatch && matchLife.phase === 'ended') alpha = 1;
    controller.alpha = alpha;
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
    if (isMatch) {
      // The drag-box count follows the swimmers even while the pointer is still.
      input.refresh(world.tick, alpha);
      selectionLayer.sync(world, controller.selection, alpha, renderer.camera, controller.team);
      const pending = controller.queue.pending;
      if (pending.length !== queuedCount) {
        queuedCount = pending.length;
        queuedCache = queuedMoves(world, pending);
      }
      orderLayer.sync(world, TEAM_BLUE, queuedCache, renderer.camera, now / 1000);
      // Once per simulation tick (skipped when unchanged): one O(capacity) scan per
      // team, plus a centroid scan while Move orders are active (at most 3).
      raceFeedback.update(world, controller.team);
      raceLayer.sync(world, raceFeedback, alpha, renderer.camera, settings.showNearest);
      proto?.sync(alpha, bottomInset);
    }
    renderTimes.push(performance.now() - r0);

    if (now - lastHud >= hudInterval) refreshHud();
  };
  renderer.app.ticker.add(onFrame);

  // ------------------------------------------------------------ input
  const onKeyDown = (e: KeyboardEvent): void => {
    if (proto?.onKey(e)) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const action = keyAction(
      {
        key: e.key,
        code: e.code,
        repeat: e.repeat,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        isComposing: e.isComposing,
        targetTag: target?.tagName,
        targetEditable: target?.isContentEditable,
      },
      mode,
    );
    if (action === null) {
      // Swallow auto-repeat of handled keys (e.g. holding Space) so nothing else reacts.
      if (e.repeat && e.code === 'Space' && !target?.closest('input, textarea, select')) {
        e.preventDefault();
      }
      return;
    }
    if (
      action === 'close' &&
      !hud.settingsOpen &&
      !hud.helpVisible &&
      !(isMatch && controller.selection.count > 0)
    ) {
      return;
    }
    e.preventDefault();
    runAction(action);
  };
  window.addEventListener('keydown', onKeyDown);

  // ------------------------------------------------- battlefield pointer
  const canvas = renderer.app.canvas;
  const local = (e: PointerEvent | MouseEvent): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  // The guide is non-modal: the battlefield stays playable while it is open.
  const blocked = (): boolean => hud.settingsOpen;
  const onPointerDown = (e: PointerEvent): void => {
    if (!isMatch || blocked()) return;
    const p = local(e);
    // B.1 targeting consumes right-clicks (deploys) and Ready-hexagon picks
    // before the Racer input sees them: a consumed press never becomes a Move.
    if (b1?.onPointerDown(e, p.x, p.y)) {
      e.preventDefault();
      return;
    }
    if (!input.down(e.button, p.x, p.y, e.shiftKey)) return;
    canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent): void => {
    if (b1) {
      const h = local(e);
      b1.onPointerMove(h.x, h.y);
    }
    if (!input.active) return;
    const p = local(e);
    input.move(p.x, p.y);
  };
  const onPointerUp = (e: PointerEvent): void => {
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    const p = local(e);
    if (!input.up(e.button, p.x, p.y)) return;
    proto?.noteQueue();
    queuedCount = -1;
    refreshHud();
  };
  const onPointerCancel = (): void => input.cancel();
  const onPointerLeave = (): void => b1?.onPointerLeave();
  const onContextMenu = (e: MouseEvent): void => {
    if (isMatch) e.preventDefault();
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('lostpointercapture', onPointerCancel);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', isMatch ? 'Battlefield: player match' : 'Battlefield');
  if (isMatch) canvas.style.touchAction = 'none';

  const onVisibility = (): void => {
    lastFrame = null;
    setPauseReason('hidden', document.hidden);
  };
  document.addEventListener('visibilitychange', onVisibility);
  if (document.hidden) onVisibility();

  // Fit the arena between the HUD bars (they change height on narrow screens).
  function updateInsets(): void {
    const { top, bottom } = hud.insets();
    bottomInset = bottom;
    // Shift the arena right only if the open guide would otherwise cover it.
    const left = leftInsetFor(renderer.camera, hud.guideRight(), GUIDE.gapPx, top, bottom);
    renderer.setInsets(top, bottom, left);
    const guide = hud.guideRight();
    safeArea = {
      x0: guide > 0 ? guide + GUIDE.gapPx : 0,
      y0: top,
      x1: window.innerWidth,
      y1: window.innerHeight - bottom,
    };
    selectionLayer.setSafeArea(safeArea);
  }
  const resizeObserver = new ResizeObserver(updateInsets);
  resizeObserver.observe(hudEl);
  for (const child of Array.from(hudEl.children)) resizeObserver.observe(child);
  window.addEventListener('resize', updateInsets);
  hud.setMode(mode);
  if (import.meta.env.DEV && isMatch && blockersFlag?.active) {
    const { createBlockersPrototype } = await import('./dev/blockers/prototype');
    proto = createBlockersPrototype({
      controller,
      overlay,
      paused: () => pause.paused,
      briefing: () => matchLife.phase === 'briefing',
      displayScale,
      resume: () => runAction('resumeAutonomy'),
      settingsOpen: () => hud.settingsOpen,
      resultVisible: () => hud.resultVisible,
      setGuideExtra: (node) => hud.setGuideExtra(node),
    });
  }
  if (allowTeleport && isMatch && prototypeFlag?.variant === 'b1') {
    const { createB1Prototype } = await import('./dev/blockers/b1/prototype');
    b1 = createB1Prototype({
      controller,
      overlay,
      paused: () => pause.paused,
      briefing: () => matchLife.phase === 'briefing',
      displayScale,
      resume: () => runAction('resumeAutonomy'),
      settingsOpen: () => hud.settingsOpen,
      resultVisible: () => hud.resultVisible,
      setGuideExtra: (node) => hud.setGuideExtra(node),
    });
    proto = b1;
  }
  if (isMatch) {
    hud.setHelpVisible(true);
    setPauseReason('manual', true);
  }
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
        return isMatch ? matchLife.phase : lifecycle.phase;
      },
      get mode() {
        return mode;
      },
      get match() {
        return {
          result: world.match.result,
          reason: world.match.reason,
          resultTick: world.match.resultTick,
          contacts: Array.from(world.match.contacts),
          selected: controller.selection.count,
          ordered: world.orders.activeMoves[controller.team],
          recovering:
            world.orders.active - world.orders.activeMoves[0] - world.orders.activeMoves[1],
          queued: controller.queue.pending.length,
          logged: controller.log.length,
          logComplete: controller.log.complete,
          outcomes: Array.from(world.orders.outcomes),
        };
      },
      /** Unit state for automated playtests (read-only). */
      unit: (i: number) => ({
        x: world.posX[i],
        y: world.posY[i],
        team: world.team[i],
        selected: controller.selection.mask[i] === 1,
      }),
      /** Pending (queued) Move targets in world units, as issued. */
      get pending() {
        return controller.queue.pending.map((c) => ({ x: c.x, y: c.y }));
      },
      get layout() {
        return { insetLeft: renderer.camera.insetLeft, guideRight: hud.guideRight() };
      },
      get perf() {
        return {
          fps: renderer.app.ticker.FPS,
          tickP50: tickTimes.percentile(50),
          tickP95: tickTimes.percentile(95),
          renderP50: renderTimes.percentile(50),
          renderP95: renderTimes.percentile(95),
        };
      },
      get nearest() {
        return { ids: Array.from(raceFeedback.nearest), wu: Array.from(raceFeedback.distance) };
      },
      /** World point -> canvas CSS px (for automated pointer playtests). */
      toScreen: (x: number, y: number) => ({
        x: renderer.camera.worldToScreenX(x),
        y: renderer.camera.worldToScreenY(y),
      }),
      restart: () => restart(world.seed),
    };
  }

  // Dev only: tear down on hot reload so canvases and GPU resources don't stack up.
  import.meta.hot?.dispose(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('keydown', onKeyDown);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('lostpointercapture', onPointerCancel);
    canvas.removeEventListener('contextmenu', onContextMenu);
    selectionLayer.destroy();
    orderLayer.destroy();
    raceLayer.destroy();
    window.removeEventListener('resize', updateInsets);
    resizeObserver.disconnect();
    renderer.app.ticker.remove(onFrame);
    proto?.destroy();
    swarm.destroy();
    visuals.destroy();
    renderer.destroy();
  });
}

void main();
