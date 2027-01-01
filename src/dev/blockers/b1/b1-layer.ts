/**
 * B.1 battlefield overlay (development only; render-only, reads state).
 *
 * One Graphics in world units (the overlay container carries the camera
 * transform), redrawn per frame only while something is shown. Shapes carry
 * the meaning, colour is secondary:
 * - Ready Blocker (legacy hexagon underneath): bright ring with 4 ticks, slow
 *   pulse; group members get corner brackets, the NEXT one a filled triangle.
 * - Targeting preview: translucent cyan disc + rim at TRUE scale (radius 100
 *   world units, never inflated), dots where the field reaches through tissue;
 *   invalid: red rim + diagonal cross.
 * - Queued deploy: dashed circle. Deploy: 0.3 s expanding pulse.
 * - Active field: team dashed perimeter + outer countdown arc (field lifetime).
 * - Frozen Racer: 6-spoke snowflake + ice outline shrinking with ITS freeze.
 * - Thaw / expiry: short fades. Spent units are hidden by the swarm layer.
 * Animation uses render time only (never the simulation).
 */
import { Container, Graphics } from 'pixi.js';
import { BLOCKER_VISUALS } from '../../../config/blockers-prototype';
import { B1_VISUALS, FREEZE_FIELD } from '../../../config/blockers-b1';
import { RENDER } from '../../../config/render';
import { isClear, type World } from '../../../sim';
import { TARGET_OK, type FieldView } from '../../../sim/ext/freeze-field';
import type { B1Core } from './b1-core';

export interface B1Layer {
  readonly container: Container;
  /** `nowS`: render time in seconds (animation only). */
  sync(core: B1Core, displayScale: number, cameraScale: number, nowS: number): void;
  setWorld(world: World): void;
  destroy(): void;
}

const TAU = Math.PI * 2;
const V = B1_VISUALS;

export function createB1Layer(world: World): B1Layer {
  const container = new Container();
  const g = new Graphics();
  container.addChild(g);
  let frozenShown = new Uint8Array(world.capacity);
  let thawAt = new Float64Array(world.capacity).fill(-1);
  /** Per field slot: 0 unseen, 1 active, 2 expired (seen). */
  let slotSeen = new Uint8Array(0);
  let pulseAt = new Float64Array(0);
  let expiredAt = new Float64Array(0);
  const fv: FieldView = {
    active: false,
    unit: -1,
    team: 0,
    x: 0,
    y: 0,
    start: 0,
    end: 0,
    captures: 0,
  };
  let drew = false;

  const growSlots = (n: number): void => {
    if (n <= slotSeen.length) return;
    const size = Math.max(n, slotSeen.length * 2, 8);
    const s = new Uint8Array(size);
    s.set(slotSeen);
    const p = new Float64Array(size).fill(-1);
    p.set(pulseAt);
    const e = new Float64Array(size).fill(-1);
    e.set(expiredAt);
    slotSeen = s;
    pulseAt = p;
    expiredAt = e;
  };

  const dashedCircle = (x: number, y: number, r: number, dashes: number): void => {
    const step = TAU / dashes;
    for (let k = 0; k < dashes; k++) {
      const a0 = k * step;
      const a1 = a0 + step * 0.55;
      g.moveTo(x + r * Math.cos(a0), y + r * Math.sin(a0));
      g.arc(x, y, r, a0, a1);
    }
  };

  const snowflake = (x: number, y: number, s: number): void => {
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI) / 3 + Math.PI / 2;
      const dx = Math.cos(a) * s;
      const dy = Math.sin(a) * s;
      g.moveTo(x - dx, y - dy);
      g.lineTo(x + dx, y + dy);
    }
  };

  return {
    container,
    sync(core, displayScale, cameraScale, nowS) {
      const w = core.currentWorld;
      const sys = core.sys;
      const px = 1 / cameraScale; // one CSS px in world units
      const tick = w.tick;
      const targeting = core.targeting;
      const R = FREEZE_FIELD.radius;
      const lifetime = sys.ticks.lifetime;
      const freeze = sys.ticks.freeze;
      g.clear();
      let any = false;

      // --- Fields (both teams), pulses and expiry fades.
      growSlots(sys.fieldCount);
      for (let k = 0; k < sys.fieldCount; k++) {
        sys.fieldView(k, fv);
        const color = RENDER.teamColors[fv.team] ?? 0xffffff;
        if (slotSeen[k] === 0) {
          slotSeen[k] = 1;
          pulseAt[k] = nowS;
        }
        if (fv.active) {
          any = true;
          g.circle(fv.x, fv.y, R).fill({ color, alpha: V.fieldFillAlpha });
          dashedCircle(fv.x, fv.y, R, V.fieldDashes);
          g.stroke({ width: V.fieldRimPx * px, color, alpha: 0.95 });
          const frac = Math.max(0, Math.min(1, (fv.end - tick) / lifetime));
          const ar = R + (V.fieldArcGapPx + V.fieldArcPx) * px;
          g.moveTo(fv.x, fv.y - ar);
          g.arc(fv.x, fv.y, ar, -Math.PI / 2, -Math.PI / 2 + frac * TAU);
          g.stroke({ width: V.fieldArcPx * px, color: 0xffffff, alpha: 0.9 });
          const t = (nowS - pulseAt[k]) / V.pulseSeconds;
          if (t >= 0 && t < 1) {
            g.circle(fv.x, fv.y, R * t).stroke({
              width: 3 * px,
              color: V.previewFill,
              alpha: 1 - t,
            });
          }
        } else if (slotSeen[k] === 1) {
          slotSeen[k] = 2;
          expiredAt[k] = nowS;
        }
        if (slotSeen[k] === 2) {
          const t = (nowS - expiredAt[k]) / V.fadeSeconds;
          if (t >= 0 && t < 1) {
            any = true;
            dashedCircle(fv.x, fv.y, R, V.fieldDashes);
            g.stroke({ width: V.fieldRimPx * px, color, alpha: 0.8 * (1 - t) });
          }
        }
      }

      // --- Queued deploys (committed, waiting for Space).
      for (const d of core.queue.pending) {
        any = true;
        dashedCircle(d.x, d.y, R, V.fieldDashes);
        g.stroke({ width: V.fieldRimPx * px, color: V.previewFill, alpha: V.queuedAlpha });
        g.circle(d.x, d.y, 4 * px).fill({ color: V.previewFill, alpha: V.queuedAlpha });
      }

      // --- Ready markers, group brackets and the NEXT triangle.
      const pulse =
        V.readyPulseMin +
        (1 - V.readyPulseMin) * (0.5 + 0.5 * Math.cos(nowS * TAU * V.readyPulseHz));
      const next =
        targeting.mode === 'aiming' ? targeting.next(w.capacity, (i) => core.usable(i)) : -1;
      for (let i = 0; i < w.capacity; i++) {
        if (!core.usable(i)) continue;
        any = true;
        const body = Math.max(
          w.roles.radius[i] * displayScale * BLOCKER_VISUALS.bodyScale,
          BLOCKER_VISUALS.minBodyPx * px,
        );
        const rr = body * V.readyRingScale;
        const x = w.posX[i];
        const y = w.posY[i];
        g.circle(x, y, rr).stroke({ width: 2 * px, color: 0xffffff, alpha: pulse });
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + Math.PI / 4;
          g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
          g.lineTo(x + Math.cos(a) * (rr + 5 * px), y + Math.sin(a) * (rr + 5 * px));
        }
        g.stroke({ width: 2 * px, color: 0xffffff, alpha: pulse });
        if (targeting.has(i)) {
          const b = rr + 7 * px;
          const l = 5 * px;
          for (const [sx, sy] of [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ] as const) {
            g.moveTo(x + sx * b, y + sy * (b - l));
            g.lineTo(x + sx * b, y + sy * b);
            g.lineTo(x + sx * (b - l), y + sy * b);
          }
          g.stroke({ width: 2 * px, color: 0x4dff88, alpha: 1 });
        }
        if (i === next) {
          const ty = y - rr - 12 * px;
          g.poly([x - 6 * px, ty - 8 * px, x + 6 * px, ty - 8 * px, x, ty]).fill({
            color: 0x4dff88,
            alpha: 1,
          });
        }
      }

      // --- Frozen Racers (any team): snowflake + shrinking outline; thaw fade.
      if (frozenShown.length !== w.capacity) {
        frozenShown = new Uint8Array(w.capacity);
        thawAt = new Float64Array(w.capacity).fill(-1);
      }
      const racerBody = Math.max(
        w.config.racer.radius * displayScale * BLOCKER_VISUALS.bodyScale,
        3 * px,
      );
      const ice = Math.max(racerBody * V.iceScale, V.iceMinPx * px);
      for (let i = 0; i < w.capacity; i++) {
        const left = sys.frozenLeft(i, tick);
        const x = w.posX[i];
        const y = w.posY[i];
        if (left > 0) {
          any = true;
          frozenShown[i] = 1;
          snowflake(x, y, ice);
          g.stroke({ width: 2 * px, color: V.iceColor, alpha: 1 });
          const r = racerBody + 3 * px + (ice - racerBody) * (left / freeze);
          g.circle(x, y, r).stroke({ width: 1.5 * px, color: V.iceColor, alpha: 0.9 });
        } else if (frozenShown[i] === 1) {
          frozenShown[i] = 0;
          thawAt[i] = nowS;
        }
        if (thawAt[i] >= 0) {
          const t = (nowS - thawAt[i]) / V.fadeSeconds;
          if (t >= 1) thawAt[i] = -1;
          else {
            any = true;
            snowflake(x, y, ice * (1 + t));
            g.stroke({ width: 2 * px, color: V.iceColor, alpha: 1 - t });
          }
        }
      }

      // --- Targeting preview at the cursor (true field scale).
      if (targeting.mode === 'aiming' && Number.isFinite(core.hoverX)) {
        any = true;
        const x = core.hoverX;
        const y = core.hoverY;
        if (core.hoverReason === TARGET_OK) {
          g.circle(x, y, R).fill({ color: V.previewFill, alpha: V.previewFillAlpha });
          g.circle(x, y, R).stroke({
            width: V.previewRimPx * px,
            color: V.previewFill,
            alpha: V.previewRimAlpha,
          });
          // The field reaches through tissue (D4): dot the parts over tissue.
          // (PixiJS v8: a bare fill() re-fills the previous path, so only fill
          // when at least one dot was added.)
          const n = 9;
          let dots = 0;
          for (let a = -n; a <= n; a++) {
            for (let b = -n; b <= n; b++) {
              const sx = x + (a / n) * R;
              const sy = y + (b / n) * R;
              if ((sx - x) ** 2 + (sy - y) ** 2 > R * R) continue;
              if (!isClear(w.arena, sx, sy, 0.001)) {
                g.circle(sx, sy, 1.5 * px);
                dots++;
              }
            }
          }
          if (dots > 0) g.fill({ color: V.previewFill, alpha: 0.7 });
        } else {
          g.circle(x, y, R).stroke({ width: V.previewRimPx * px, color: V.invalidColor, alpha: 1 });
          const d = R * 0.5;
          g.moveTo(x - d, y - d);
          g.lineTo(x + d, y + d);
          g.moveTo(x + d, y - d);
          g.lineTo(x - d, y + d);
          g.stroke({ width: 3 * px, color: V.invalidColor, alpha: 1 });
        }
      }
      drew = any;
      container.visible = drew;
    },
    setWorld(next) {
      frozenShown = new Uint8Array(next.capacity);
      thawAt = new Float64Array(next.capacity).fill(-1);
      slotSeen = new Uint8Array(0);
      pulseAt = new Float64Array(0);
      expiredAt = new Float64Array(0);
      g.clear();
    },
    destroy() {
      g.destroy();
      container.destroy();
    },
  };
}
