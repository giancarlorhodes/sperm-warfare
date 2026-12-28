/**
 * Race feedback overlay (render only; reads the world and RaceFeedback):
 *
 * - "Nearest to egg" chevrons: a small team-coloured downward chevron with a
 *   dark outline above each army's nearest swimmer (constant screen size).
 *   Chevrons are deliberately unlike rings, destination markers and the egg.
 * - Order lines: a faint dashed straight line from each active player Move
 *   group's centroid to its destination. Accurate in Checkpoint A because
 *   Move orders steer in a straight line (no path planning yet).
 * - Result highlight: a pale-gold double ring around the swimmer(s) that
 *   touched the membrane, kept while the frozen result is shown.
 *
 * Three Graphics objects in world space; the chevrons and highlight are
 * redrawn per frame (at most four small shapes), the order lines only when
 * the feedback or the scale changes.
 */
import { Container, Graphics } from 'pixi.js';
import { MARKERS } from '../config/input';
import { RENDER } from '../config/render';
import { RESULT_NONE, TEAM_COUNT, type World } from '../sim';
import type { RaceFeedback } from '../app/race-feedback';
import type { Camera } from './camera';

export interface RaceLayer {
  readonly container: Container;
  sync(
    world: World,
    feedback: RaceFeedback,
    alpha: number,
    camera: Camera,
    showNearest: boolean,
  ): void;
  destroy(): void;
}

export function createRaceLayer(): RaceLayer {
  const container = new Container();
  const lines = new Graphics();
  const chevrons = new Graphics();
  const winner = new Graphics();
  container.addChild(lines, winner, chevrons);
  let lastLines = '';

  const px = (world: World, i: number, alpha: number): number =>
    world.prevX[i] + (world.posX[i] - world.prevX[i]) * alpha;
  const py = (world: World, i: number, alpha: number): number =>
    world.prevY[i] + (world.posY[i] - world.prevY[i]) * alpha;

  return {
    container,
    sync(world, fb, alpha, camera, showNearest) {
      const s = 1 / camera.scale;

      const decided = world.match.result !== RESULT_NONE;

      // Order lines (redrawn when the feedback or the scale changes). Hidden once
      // the match is decided, so the finish reads cleanly under the result.
      const key = `${fb.version}:${world.orders.version}:${camera.scale}:${decided}`;
      if (key !== lastLines) {
        lastLines = key;
        lines.clear();
        const L = MARKERS.orderLine;
        const o = world.orders;
        for (let g = 0; g < (decided ? 0 : fb.groupCount.length); g++) {
          if (fb.groupCount[g] === 0 || o.groupActive[g] === 0) continue;
          const x0 = fb.groupX[g];
          const y0 = fb.groupY[g];
          const x1 = o.groupX[g];
          const y1 = o.groupY[g];
          const len = Math.hypot(x1 - x0, y1 - y0);
          // Stop short of the destination ring.
          const end = len - MARKERS.destRadiusPx * s;
          if (end <= 0) continue;
          const ux = (x1 - x0) / len;
          const uy = (y1 - y0) / len;
          const dash = L.dashPx * s;
          const step = (L.dashPx + L.gapPx) * s;
          for (let d = 0; d < end; d += step) {
            const e = Math.min(end, d + dash);
            lines.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * e, y0 + uy * e);
          }
        }
        lines.stroke({ color: L.color, alpha: L.alpha, width: L.widthPx * s });
      }

      // Nearest-to-egg chevrons (every frame: they follow interpolated positions).
      chevrons.clear();
      if (showNearest && !decided) {
        const N = MARKERS.nearest;
        for (let t = 0; t < TEAM_COUNT; t++) {
          const i = fb.nearest[t];
          if (i < 0) continue;
          const x = px(world, i, alpha);
          const y = py(world, i, alpha) - N.offsetPx * s;
          const w = N.sizePx * s;
          chevrons
            .poly([x - w, y - w, x + w, y - w, x, y])
            .fill({ color: RENDER.teamColors[t], alpha: N.alpha })
            .stroke({ color: N.outline, alpha: N.outlineAlpha, width: 1.5 * s });
        }
      }

      // Result highlight around the swimmer(s) that touched the membrane.
      winner.clear();
      if (decided) {
        const W = MARKERS.winner;
        for (let t = 0; t < TEAM_COUNT; t++) {
          const i = world.match.contactUnit[t];
          if (i < 0) continue;
          const x = px(world, i, 1);
          const y = py(world, i, 1);
          winner
            .circle(x, y, W.radiusPx * s)
            .stroke({ color: W.color, alpha: W.alpha, width: 2 * s })
            .circle(x, y, W.innerRadiusPx * s)
            .stroke({ color: RENDER.teamColors[t], alpha: W.alpha, width: 1.5 * s });
        }
      }
    },
    destroy() {
      container.destroy({ children: true });
    },
  };
}
