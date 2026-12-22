/**
 * Static battlefield: background, organic obstacle lobes and optional lane guides.
 * Built once per arena. The obstacle is drawn from the SAME circles the
 * simulation collides with, so what you see is exactly what blocks movement.
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import { RENDER } from '../config/render';
import { hash32, type Arena } from '../sim';
import { radialTexture } from './textures';

export function createArenaLayer(arena: Arena): Container {
  const layer = new Container();
  layer.addChild(createBackground(arena), createObstacles(arena));
  if (RENDER.debug.showLanes) layer.addChild(createLaneGuides(arena));
  return layer;
}

function createBackground(arena: Arena): Container {
  const bg = new Container();
  const fill = new Graphics()
    .rect(0, 0, arena.width, arena.height)
    .fill({ color: RENDER.arenaFillColor })
    .stroke({ width: 6, color: RENDER.arenaBorderColor, alpha: RENDER.arenaBorderAlpha });
  const glow = new Sprite(
    radialTexture(512, [
      [0, RENDER.vignetteColor],
      [1, 'rgba(0, 0, 0, 0)'],
    ]),
  );
  glow.anchor.set(0.5);
  glow.position.set(arena.width / 2, arena.height / 2);
  glow.width = arena.width * 1.4;
  glow.height = arena.height * 1.4;
  bg.addChild(fill, glow);
  return bg;
}

function createObstacles(arena: Arena): Graphics {
  const o = RENDER.obstacle;
  const g = new Graphics();
  const n = arena.obstacleX.length;
  // 1. Rim (membrane) for the whole union, 2. body fill on top: the rim only
  //    shows around the union's outline, never at internal overlaps.
  for (let i = 0; i < n; i++) {
    g.circle(arena.obstacleX[i], arena.obstacleY[i], arena.obstacleR[i] + o.rimWidth);
  }
  g.fill({ color: o.rimColor });
  for (let i = 0; i < n; i++) g.circle(arena.obstacleX[i], arena.obstacleY[i], arena.obstacleR[i]);
  g.fill({ color: o.fillColor });

  // Deterministic "cell" dots inside the left lobe, mirrored to the right lobe.
  const [start, end] = arena.lobes[0];
  for (let k = 0; k < o.cellDots; k++) {
    const c = start + (hash32(k * 3 + 1) % (end - start));
    const u = hash32(k * 3 + 2) / 4294967296;
    const v = hash32(k * 3 + 3) / 4294967296;
    // Point inside circle c (square-root for uniform area), kept well inside.
    const rad = arena.obstacleR[c] * 0.8 * Math.sqrt(u);
    const ang = v * Math.PI * 2;
    const x = arena.obstacleX[c] + Math.cos(ang) * rad;
    const y = arena.obstacleY[c] + Math.sin(ang) * rad;
    const size = 6 + (hash32(k * 7 + 5) % 14);
    g.circle(x, y, size);
    g.circle(arena.width - x, y, size);
  }
  g.fill({ color: o.cellDotColor, alpha: o.cellDotAlpha });
  return g;
}

function createLaneGuides(arena: Arena): Graphics {
  const g = new Graphics();
  arena.lanes.forEach((lanes, team) => {
    for (const lane of lanes) {
      const s = arena.spawn[team];
      g.moveTo((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2);
      for (const wp of lane) g.lineTo(wp.x, wp.y);
      g.stroke({ width: 4, color: RENDER.teamColors[team], alpha: RENDER.debug.laneAlpha });
      for (const wp of lane) {
        if (wp.halfWidth > 0) g.circle(wp.x, wp.y, wp.halfWidth);
      }
      g.stroke({ width: 2, color: RENDER.teamColors[team], alpha: RENDER.debug.laneAlpha * 0.5 });
    }
  });
  return g;
}
