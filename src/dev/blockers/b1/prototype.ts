/**
 * B.1 prototype: Teleporting Blockers and Freeze Fields
 * (Phase 1C.1A.3, Checkpoint B.1).
 *
 * Loaded by main.ts ONLY through a dynamic import guarded by
 * the development or Pages opt-in and a strict ?mode=match&blockers=2.
 *
 * Player commands: Morph/Resume through the MatchController command path;
 * deploys through DeployQueue into the opt-in simulation extension
 * (src/sim/ext/freeze-field.ts) passed to step(). Never writes world state.
 */
import type { Container } from 'pixi.js';
import type { Command, World } from '../../../sim';
import type { StepExtension } from '../../../sim/step';
import { eggExclusion } from '../../../sim/ext/freeze-field';
import { plainShortcutAllowed } from '../../../app/keys';
import type { MatchController } from '../../../app/match-controller';
import { B1_VISUALS, FREEZE_FIELD } from '../../../config/blockers-b1';
import { createRoleLayer } from '../role-layer';
import { B1Core } from './b1-core';
import { createB1Layer } from './b1-layer';
import { b1GuideNote, createB1Panel } from './b1-panel';

export interface B1Deps {
  readonly controller: MatchController;
  readonly overlay: Container;
  paused(): boolean;
  briefing(): boolean;
  displayScale(): number;
  resume(): void;
  settingsOpen(): boolean;
  resultVisible(): boolean;
  setGuideExtra(node: HTMLElement | null): void;
}

export interface B1Prototype {
  readonly stepExtension: StepExtension;
  /** B / Q / H / Esc (targeting only) / Ctrl+A (exits targeting, not consumed). */
  onKey(e: KeyboardEvent): boolean;
  /** Before the battlefield input sees the press; true = consumed. */
  onPointerDown(e: PointerEvent, sx: number, sy: number): boolean;
  onPointerMove(sx: number, sy: number): void;
  onPointerLeave(): void;
  beforeStep(): void;
  afterStep(applied: readonly Command[]): void;
  sync(alpha: number, bottomInset: number): void;
  noteResume(command: Command | null): void;
  noteQueue(): void;
  /** Top-bar / result "Swimming": Racers only (frozen included). */
  racerCount(world: World, team: number): number;
  setWorld(world: World): void;
  reset(): void;
  destroy(): void;
}

export function createB1Prototype(deps: B1Deps): B1Prototype {
  const c = deps.controller;
  const core = new B1Core({
    controller: c,
    paused: () => deps.paused() || deps.briefing(),
    displayScale: deps.displayScale,
  });
  let world = c.world;
  const roleLayer = createRoleLayer(world);
  const layer = createB1Layer(world);
  const mount = (): void => {
    deps.overlay.addChildAt(layer.container, 0);
    deps.overlay.addChildAt(roleLayer.container, 0);
  };
  mount();
  const panel = createB1Panel({
    morph: () => act(() => core.morph()),
    selectReady: () => act(() => core.selectReady()),
    cancel: () => act(() => core.cancel()),
    resume: () => deps.resume(),
  });
  const guide = (): void =>
    deps.setGuideExtra(
      b1GuideNote({
        radius: FREEZE_FIELD.radius,
        lifetimeSeconds: FREEZE_FIELD.lifetimeSeconds,
        freezeSeconds: FREEZE_FIELD.freezeSeconds,
        escapeSeconds: FREEZE_FIELD.escapeSeconds,
        exclusion: eggExclusion(world),
        capPercent: Math.round(world.config.roles.blocker.capFraction * 100),
      }),
    );
  guide();
  console.info('Blockers B.1 prototype active (local development only).');

  let dirty = true;
  let lastAt = 0;
  let lastKey = '';
  const refresh = (): void => {
    panel.update(core.view());
    lastAt = performance.now();
    dirty = false;
  };
  const act = (fn: () => unknown): void => {
    fn();
    dirty = true;
    refresh();
  };
  refresh();

  // Read-only diagnostics for automated browser checks (development only).
  (window as unknown as Record<string, unknown>).__blockersB1 = {
    get view() {
      return core.view();
    },
    get mode() {
      return core.targeting.mode;
    },
    get deployLog() {
      return core.queue.log.slice();
    },
    get fields() {
      const out = [];
      for (let k = 0; k < core.sys.fieldCount; k++) {
        const v = { active: false, unit: -1, team: 0, x: 0, y: 0, start: 0, end: 0, captures: 0 };
        core.sys.fieldView(k, v);
        out.push(v);
      }
      return out;
    },
    readyIds() {
      const ids: number[] = [];
      for (let i = 0; i < world.capacity; i++) if (core.usable(i)) ids.push(i);
      return ids;
    },
    frozenIds() {
      const ids: number[] = [];
      for (let i = 0; i < world.capacity; i++) if (core.sys.isFrozen(i, world.tick)) ids.push(i);
      return ids;
    },
    /** World → CSS px (for scripted clicks). */
    toScreen(x: number, y: number) {
      const cam = c.camera as unknown as {
        worldToScreenX?(x: number): number;
        worldToScreenY?(y: number): number;
      };
      return cam.worldToScreenX && cam.worldToScreenY
        ? { x: cam.worldToScreenX(x), y: cam.worldToScreenY(y) }
        : null;
    },
  };

  const shortcutAllowed = (e: KeyboardEvent): boolean => {
    const target = e.target instanceof HTMLElement ? e.target : null;
    return plainShortcutAllowed({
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
  };

  return {
    stepExtension: core.sys,
    onKey(e) {
      if (deps.settingsOpen() || deps.resultVisible()) return false;
      // Ctrl/Meta+A is a deliberate Racer selection: leave targeting, let it through.
      if (e.code === 'KeyA' && (e.ctrlKey || e.metaKey)) {
        core.exitForSelection();
        dirty = true;
        return false;
      }
      if (e.code === 'Escape') {
        if (core.targeting.mode === 'racers') return false;
        e.preventDefault();
        act(() => core.cancel());
        return true;
      }
      if (e.code !== 'KeyB' && e.code !== 'KeyQ' && e.code !== 'KeyH') return false;
      if (!shortcutAllowed(e)) {
        if (e.repeat) e.preventDefault();
        return e.repeat;
      }
      e.preventDefault();
      if (e.code === 'KeyB') act(() => core.morph());
      else if (e.code === 'KeyQ') act(() => core.selectReady());
      else act(() => core.hold());
      return true;
    },
    onPointerDown(e, sx, sy) {
      if (core.targeting.mode === 'racers') return false;
      let consumed = false;
      if (e.button === 2) consumed = core.rightClick(sx, sy);
      else if (e.button === 0) consumed = core.leftDown(sx, sy, e.shiftKey);
      dirty = true;
      refresh();
      return consumed;
    },
    onPointerMove(sx, sy) {
      if (core.targeting.mode === 'aiming') core.hover(sx, sy);
    },
    onPointerLeave() {
      core.hover(NaN, NaN);
    },
    beforeStep() {
      core.beforeStep();
    },
    afterStep(applied) {
      core.afterStep(applied);
    },
    sync(alpha, bottomInset) {
      const scale = deps.displayScale();
      roleLayer.sync(world, c.selection, alpha, scale, c.camera.scale);
      layer.sync(core, scale, c.camera.scale, performance.now() / 1000);
      panel.setBottom(bottomInset + 8);
      const key = `${world.tick}|${core.version}|${core.messageVersion}|${core.tracker.version}|${c.selection.version}|${deps.paused()}`;
      const now = performance.now();
      if (dirty || key !== lastKey || now - lastAt >= B1_VISUALS.refreshMs) {
        lastKey = key;
        refresh();
      }
    },
    noteResume(command) {
      core.noteResume(command);
      dirty = true;
    },
    noteQueue() {
      dirty = true;
    },
    racerCount(_world, team) {
      return core.racerCount(team);
    },
    setWorld(next) {
      world = next;
      core.setWorld(next);
      roleLayer.setWorld(next);
      layer.setWorld(next);
      mount();
      guide();
      dirty = true;
    },
    reset() {
      core.reset();
      layer.setWorld(world);
      dirty = true;
    },
    destroy() {
      deps.setGuideExtra(null);
      roleLayer.destroy();
      layer.destroy();
      panel.destroy();
    },
  };
}
