/**
 * Development-only Blockers prototype (Phase 1C.1A.3, Checkpoint B).
 *
 * Loaded by main.ts ONLY through a dynamic import guarded by
 * `import.meta.env.DEV` and a strict `?mode=match&blockers=1` (flag.ts);
 * production builds fold the guard to false and emit no chunk for it.
 *
 * Reads world state and issues commands only through the MatchController
 * command path (core.ts). Never writes simulation state.
 */
import type { Container } from 'pixi.js';
import { ORDER_HOLD, ROLE_BLOCKER, type Command, type World } from '../../sim';
import { plainShortcutAllowed } from '../../app/keys';
import type { MatchController } from '../../app/match-controller';
import { PROTOTYPE_HUD } from '../../config/blockers-prototype';
import { PrototypeCore, type PrototypeAction } from './core';
import { createPanel, guideNote, type GuideFacts } from './panel';
import { createRoleLayer } from './role-layer';

export interface PrototypeDeps {
  readonly controller: MatchController;
  /** World-space overlay container (the role layer goes under the selection rings). */
  readonly overlay: Container;
  paused(): boolean;
  briefing(): boolean;
  displayScale(): number;
  /** The app's 'resumeAutonomy' action (A key path). */
  resume(): void;
  /** Keys are ignored while these are open. */
  settingsOpen(): boolean;
  resultVisible(): boolean;
  setGuideExtra(node: HTMLElement | null): void;
}

export interface BlockersPrototype {
  /** Handles B / H; returns true if the key was consumed. */
  onKey(e: KeyboardEvent): boolean;
  run(action: PrototypeAction): void;
  /** After every simulation step, with the commands given to it. */
  afterStep(applied: readonly Command[]): void;
  /** Once per rendered frame (overlay every frame; panel throttled). */
  sync(alpha: number, bottomInset: number): void;
  noteResume(command: Command | null): void;
  noteQueue(): void;
  setWorld(world: World): void;
  reset(): void;
  destroy(): void;
}

function facts(world: World): GuideFacts {
  const r = world.config.roles;
  return {
    morphSeconds: r.blocker.morphSeconds,
    holdSeconds: r.hold.seconds,
    cooldownSeconds: r.hold.cooldownSeconds,
    capPercent: Math.round(r.blocker.capFraction * 100),
    minRacers: r.blocker.minRacers,
    speedPercent: Math.round(r.blocker.speedScale * 100),
  };
}

export function createBlockersPrototype(deps: PrototypeDeps): BlockersPrototype {
  const c = deps.controller;
  const core = new PrototypeCore({
    controller: c,
    paused: deps.paused,
    briefing: deps.briefing,
  });
  let world = c.world;
  const layer = createRoleLayer(world);
  deps.overlay.addChildAt(layer.container, 0);
  const f = facts(world);
  const panel = createPanel(
    {
      morph: () => run('morph'),
      hold: () => run('hold'),
      resume: () => deps.resume(),
    },
    f,
  );
  deps.setGuideExtra(guideNote(f));
  console.info('Blockers prototype active (local development only).');

  let lastSel = -1;
  let lastTracker = -1;
  let lastMsg = -1;
  let lastPaused: boolean | null = null;
  let lastAt = 0;
  let dirty = true;

  function refresh(): void {
    panel.update(core.view());
    lastSel = c.selection.version;
    lastTracker = core.tracker.version;
    lastMsg = core.messageVersion;
    lastPaused = deps.paused();
    lastAt = performance.now();
    dirty = false;
  }

  function run(action: PrototypeAction): void {
    core.run(action);
    dirty = true;
    refresh();
  }

  refresh();
  // Read-only diagnostics for automated browser checks (development only).
  (window as unknown as Record<string, unknown>).__blockersPrototype = {
    get audit() {
      return { ...core.holdAudit };
    },
    get view() {
      return core.view();
    },
    roles(): { blockers: number; morphing: number; holding: number; racersHolding: number } {
      const w = world;
      let racersHolding = 0;
      for (let i = 0; i < w.capacity; i++) {
        if (w.orders.order[i] === ORDER_HOLD && w.roles.role[i] !== ROLE_BLOCKER) racersHolding++;
      }
      return {
        blockers: w.roles.blockers[c.team],
        morphing: w.roles.morphingCount[c.team],
        holding: w.orders.holding[c.team],
        racersHolding,
      };
    },
  };

  return {
    onKey(e) {
      if (e.code !== 'KeyB' && e.code !== 'KeyH') return false;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const allowed = plainShortcutAllowed({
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
      if (!allowed || deps.settingsOpen() || deps.resultVisible()) {
        // Swallow auto-repeat so holding B / H never repeats an order.
        if (e.repeat) e.preventDefault();
        return e.repeat;
      }
      e.preventDefault();
      run(e.code === 'KeyB' ? 'morph' : 'hold');
      return true;
    },
    run,
    afterStep(applied) {
      core.afterStep(applied);
    },
    sync(alpha, bottomInset) {
      layer.sync(world, c.selection, alpha, deps.displayScale(), c.camera.scale);
      panel.setBottom(bottomInset + 8);
      const now = performance.now();
      if (
        dirty ||
        c.selection.version !== lastSel ||
        core.tracker.version !== lastTracker ||
        core.messageVersion !== lastMsg ||
        deps.paused() !== lastPaused ||
        now - lastAt >= PROTOTYPE_HUD.refreshMs
      ) {
        refresh();
      }
    },
    noteResume(command) {
      core.noteResume(command);
      dirty = true;
    },
    noteQueue() {
      core.noteQueue();
      dirty = true;
    },
    setWorld(next) {
      world = next;
      core.setWorld(next);
      layer.setWorld(next);
      // Keep the overlay under the (re-added) selection rings.
      deps.overlay.addChildAt(layer.container, 0);
      dirty = true;
    },
    reset() {
      core.reset();
      dirty = true;
    },
    destroy() {
      deps.setGuideExtra(null);
      layer.destroy();
      panel.destroy();
    },
  };
}
