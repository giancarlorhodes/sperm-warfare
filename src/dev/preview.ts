/**
 * Development-only visual preview (served at /dev/preview.html by `npm run dev`;
 * not part of the production build). Shows, at large scale:
 * - cyan and amber swimmers from a high-resolution atlas (same drawing code);
 * - swimmers circling left and right (turn curl), and a desynchronised row;
 * - the real game atlas (seams and padding) and game-resolution swimmers at
 *   shrinking sizes (mip behaviour);
 * - the egg.
 *
 * `?freeze=<seconds>` renders a still at that animation time (for screenshots).
 */
import { Application, Container, Sprite, Text, Texture } from 'pixi.js';
import { ARENA } from '../config/arena';
import { RENDER, RENDER_QUALITY } from '../config/render';
import { frameIndex } from '../render/atlas-layout';
import { createEggLayer } from '../render/egg-layer';
import {
  createSwimState,
  curlIndex,
  phaseIndex,
  seedSwimState,
  stepSwim,
  type SwimState,
} from '../render/swim-anim';
import { capMipLevels, createSwimmerAtlas, type SwimmerAtlas } from '../render/swimmer-atlas';
import { buildArena } from '../sim';

interface Swimmer {
  sprite: Sprite;
  atlas: SwimmerAtlas;
  team: number;
  i: number;
  /** Returns [x, y, headingAngle, angularVelocity rad/s] at time t. */
  path: (t: number) => [number, number, number, number];
}

async function main(): Promise<void> {
  const root = document.getElementById('preview');
  if (!root) return;
  const app = new Application();
  await app.init({ preference: 'webgl', background: 0x02050a, resizeTo: root, antialias: true });
  root.appendChild(app.canvas);
  const freezeParam = new URLSearchParams(location.search).get('freeze');
  const freeze = freezeParam === null ? null : Number(freezeParam);

  const quality = RENDER_QUALITY[RENDER.quality];
  const big = createSwimmerAtlas({ quality, cellScale: 4 });
  const game = createSwimmerAtlas({ quality });
  capMipLevels(app.renderer, big.source, 4);
  const capped = capMipLevels(app.renderer, game.source, RENDER.atlas.maxMipLevel);

  const stage = new Container();
  app.stage.addChild(stage);
  const label = (text: string, x: number, y: number) => {
    const t = new Text({
      text,
      style: { fill: 0x7fd6e8, fontSize: 13, fontFamily: 'Consolas, monospace' },
    });
    t.position.set(x, y);
    stage.addChild(t);
  };

  const anim: SwimState = createSwimState(64);
  seedSwimState(anim, 20261221, RENDER.swim);
  const swimmers: Swimmer[] = [];
  let next = 0;
  const add = (atlas: SwimmerAtlas, team: number, lengthPx: number, path: Swimmer['path']) => {
    const s = new Sprite(atlas.frames[0]);
    s.anchor.set(
      atlas.geometry.headCx / atlas.layout.cellWidth,
      atlas.geometry.cy / atlas.layout.cellHeight,
    );
    s.scale.set(lengthPx / atlas.geometry.length);
    stage.addChild(s);
    swimmers.push({ sprite: s, atlas, team, i: next++, path });
  };

  label(
    'Phase 1B.3 swimmer preview (dev only) — high-res atlas, same drawing code as the game',
    20,
    12,
  );
  label('cyan / amber, straight swimming', 20, 40);
  add(big, 0, 380, () => [440, 120, 0, 0]);
  add(big, 1, 380, () => [440, 230, 0, 0]);

  label('turning: left / right circles (tail trails the turn)', 520, 40);
  for (const [team, cx, dir] of [
    [0, 640, 1],
    [1, 880, -1],
  ] as const) {
    const r = 85;
    const w = 0.9 * dir;
    add(big, team, 150, (t) => {
      const a = w * t;
      return [cx + Math.cos(a) * r, 175 + Math.sin(a) * r, a + (dir * Math.PI) / 2, w];
    });
  }

  label('desynchronised beats (8 units, per-unit phase and frequency)', 1010, 40);
  for (let k = 0; k < 8; k++) {
    add(big, k % 2, 130, () => [1130 + (k % 2) * 200, 75 + Math.floor(k / 2) * 52, 0, 0]);
  }

  label(
    `game atlas ${game.layout.width}x${game.layout.height} px (shown at 0.6x; gutters ${RENDER.atlas.gutter} px; mip cap ${capped ? RENDER.atlas.maxMipLevel : 'unsupported'})`,
    20,
    330,
  );
  const sheet = new Sprite(new Texture({ source: game.source }));
  sheet.position.set(20, 352);
  sheet.scale.set(0.6);
  stage.addChild(sheet);

  label('game-resolution swimmers at 64 / 40 / 24 / 16 / 12 / 8 px (mipmaps)', 680, 330);
  [64, 40, 24, 16, 12, 8].forEach((px, k) => {
    add(game, k % 2, px, () => [760 + k * 95, 380, 0, 0]);
    add(game, (k + 1) % 2, px, () => [760 + k * 95, 430, Math.PI * 0.25, 0]);
  });

  label('egg (membrane radius fixed; corona breathes)', 1010, 480);
  const egg = createEggLayer(buildArena(ARENA), quality);
  egg.container.position.set(1250, 690);
  egg.container.scale.set(0.7);
  stage.addChild(egg.container);

  let t = freeze ?? 0;
  const frameAt = (sw: Swimmer, time: number, dt: number) => {
    const [x, y, a, w] = sw.path(time);
    sw.sprite.position.set(x, y);
    sw.sprite.rotation = a;
    // Turn per simulation tick -> curl target, as in the game.
    const turn = Math.max(-1, Math.min(1, w / 30 / RENDER.swim.fullCurlTurn));
    stepSwim(anim, sw.i, dt, 1, turn, RENDER.swim);
    const l = sw.atlas.layout;
    sw.sprite.texture =
      sw.atlas.frames[
        frameIndex(
          l,
          sw.team,
          curlIndex(anim.curl[sw.i], l.curls),
          phaseIndex(anim.phase[sw.i], l.phases),
        )
      ];
  };
  if (freeze !== null) {
    // Deterministic still: advance in fixed steps up to the frozen time.
    for (let s = 0; s < freeze; s += 1 / 60) for (const sw of swimmers) frameAt(sw, s, 1 / 60);
    egg.update(freeze);
  }
  app.ticker.add((tk) => {
    if (freeze !== null) return;
    const dt = Math.min(tk.deltaMS, 100) / 1000;
    t += dt;
    for (const sw of swimmers) frameAt(sw, t, dt);
    egg.update(t);
  });
}

void main();
