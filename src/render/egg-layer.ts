/**
 * The egg: the battlefield's focal point. Neutral pearl/rose so it belongs to
 * neither team. Layers: soft corona, cytoplasm gradient, nucleus, membrane ring.
 * (Phase 1B.3 adds breathing animation and granules.)
 */
import { Container, Graphics, Sprite } from 'pixi.js';
import { RENDER } from '../config/render';
import type { Arena } from '../sim';
import { radialTexture } from './textures';

export function createEggLayer(arena: Arena): Container {
  const e = RENDER.egg;
  const layer = new Container();
  layer.position.set(arena.eggX, arena.eggY);

  const corona = new Sprite(
    radialTexture(256, [
      [0, e.coronaColor],
      [0.45, e.coronaColor],
      [1, 'rgba(0, 0, 0, 0)'],
    ]),
  );
  corona.anchor.set(0.5);
  corona.width = corona.height = arena.membraneRadius * 2 * e.coronaScale;
  corona.blendMode = 'add';

  const cytoplasm = new Sprite(
    radialTexture(256, [
      [0, e.cytoplasmInner],
      [0.85, e.cytoplasmOuter],
      [1, 'rgba(240, 196, 205, 0)'],
    ]),
  );
  cytoplasm.anchor.set(0.5);
  cytoplasm.width = cytoplasm.height = arena.eggRadius * 2;

  const details = new Graphics()
    .circle(-arena.eggRadius * 0.18, -arena.eggRadius * 0.12, arena.eggRadius * 0.28)
    .fill({ color: e.nucleusColor, alpha: e.nucleusAlpha })
    .circle(0, 0, arena.membraneRadius)
    .stroke({ width: e.membraneWidth, color: e.membraneColor, alpha: e.membraneAlpha })
    .circle(0, 0, arena.membraneRadius - e.membraneWidth * 1.6)
    .stroke({ width: 2, color: e.membraneColor, alpha: e.membraneAlpha * 0.4 });

  layer.addChild(corona, cytoplasm, details);
  return layer;
}
