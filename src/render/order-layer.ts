/**
 * Move-order feedback (render only).
 *
 * - Destination markers: one per active player group, kept until the group's
 *   last member completes, is superseded or cancelled.
 * - Queued markers: commands issued while paused (not yet applied) pulse.
 * - Ping: a brief expanding ring confirms each accepted right-click; an
 *   invalid target shows a short cross.
 *
 * Checkpoint A uses direct movement, so no path line is drawn (a straight
 * line could cross tissue and mislead). Graph paths are drawn in Checkpoint B.
 * Static markers are redrawn only when orders change; only the pulse and
 * the ping animate.
 */
import { Container, Graphics } from 'pixi.js';
import { MARKERS } from '../config/input';
import {
  CMD_MOVE,
  destinationClearance,
  projectDestination,
  PROJECT_INVALID,
  type Command,
  type World,
} from '../sim';
import type { Camera } from './camera';

export interface OrderLayer {
  readonly container: Container;
  /** A right-click was accepted (ok) or rejected (invalid) at world (x, y). */
  ping(x: number, y: number, valid: boolean): void;
  /** Drops any ping or invalid cross still animating (match restart). */
  clearPing(): void;
  /** `queued`: pending Move destinations (already projected), world units. */
  sync(
    world: World,
    team: number,
    queued: readonly { x: number; y: number }[],
    camera: Camera,
    realTime: number,
  ): void;
  destroy(): void;
}

export function createOrderLayer(): OrderLayer {
  const container = new Container();
  const dest = new Graphics();
  const queuedG = new Graphics();
  const pingG = new Graphics();
  container.addChild(dest, queuedG, pingG);
  let lastKey = '';
  let lastQueued = '';
  let pingX = 0;
  let pingY = 0;
  let pingValid = true;
  let pingStart = -1;
  let pingNow = 0;

  return {
    container,
    clearPing() {
      pingStart = -1;
    },
    ping(x, y, valid) {
      pingX = x;
      pingY = y;
      pingValid = valid;
      pingStart = pingNow;
    },
    sync(world, team, queued, camera, realTime) {
      pingNow = realTime;
      const s = 1 / camera.scale;
      const r = MARKERS.destRadiusPx * s;
      const o = world.orders;
      const key = `${o.version}:${camera.scale}`;
      if (key !== lastKey) {
        lastKey = key;
        dest.clear();
        for (let g = 0; g < o.groupActive.length; g++) {
          if (o.groupActive[g] === 0 || o.groupTeam[g] !== team) continue;
          const x = o.groupX[g];
          const y = o.groupY[g];
          dest
            .circle(x, y, r)
            .stroke({ color: MARKERS.destColor, alpha: 0.9, width: 1.5 * s })
            .circle(x, y, r * 0.25)
            .fill({ color: MARKERS.destColor, alpha: 0.8 });
        }
      }
      const qKey = queued.map((q) => `${q.x},${q.y}`).join(';') + `:${camera.scale}`;
      if (qKey !== lastQueued) {
        lastQueued = qKey;
        queuedG.clear();
        for (const q of queued) {
          queuedG
            .circle(q.x, q.y, r)
            .stroke({ color: MARKERS.queuedColor, alpha: 1, width: 1.5 * s })
            .circle(q.x, q.y, r * 0.55)
            .stroke({ color: MARKERS.queuedColor, alpha: 0.6, width: 1 * s });
        }
      }
      // Queued markers pulse (they wait for the match to resume).
      const phase = (realTime % MARKERS.pulseSeconds) / MARKERS.pulseSeconds;
      queuedG.alpha = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(phase * Math.PI * 2));

      if (pingStart >= 0 || pingG.context.instructions.length > 0) pingG.clear();
      if (pingStart >= 0) {
        const t = (realTime - pingStart) / MARKERS.pingSeconds;
        if (t >= 1) pingStart = -1;
        else if (pingValid) {
          pingG
            .circle(pingX, pingY, r * (0.4 + 1.4 * t))
            .stroke({ color: MARKERS.destColor, alpha: 1 - t, width: 2 * s });
        } else {
          const c = r * 0.7;
          pingG
            .moveTo(pingX - c, pingY - c)
            .lineTo(pingX + c, pingY + c)
            .moveTo(pingX + c, pingY - c)
            .lineTo(pingX - c, pingY + c)
            .stroke({ color: MARKERS.invalidColor, alpha: 1 - t, width: 2.5 * s });
        }
      }
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}

const scratch = new Float64Array(2);

/** Projected destinations of the pending (not yet applied) Move commands. */
export function queuedMoves(world: World, pending: readonly Command[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const clearR = destinationClearance(world);
  for (const c of pending) {
    if (c.kind !== CMD_MOVE) continue;
    if (projectDestination(world.arena, clearR, c.x, c.y, scratch) === PROJECT_INVALID) continue;
    out.push({ x: scratch[0], y: scratch[1] });
  }
  return out;
}
