/**
 * Blockers prototype overlay (render only; reads the world and selection).
 *
 * One ParticleContainer, one baked canvas atlas (4 shapes, created once).
 * Three preallocated particle pools per unit (body, anchor, bracket) are
 * reused; hidden particles are parked off-screen. Nothing is allocated per
 * frame and no texture is created after construction. The whole pass is
 * skipped while the world has no specialist bodies and nothing is shown.
 *
 * Everything is in world units under the camera-scaled world container, at
 * the simulation radius x the preset display scale (the swimmer sprites'
 * render-only inflation), so a Blocker reads at twice a Racer's size and the
 * overlay follows the same interpolated positions as the swarm.
 */
import { Particle, ParticleContainer, Rectangle, Texture } from 'pixi.js';
import { BLOCKER_VISUALS } from '../../config/blockers-prototype';
import { SELECT_ACCENT } from '../../config/input';
import { RENDER } from '../../config/render';
import { morphTicks, type World } from '../../sim';
import type { Selection } from '../../input/selection';
import { ringRadiusPx, ringTier } from '../../render/selection-style';
import {
  cueRadiiPx,
  BODY_GROWING,
  BODY_NONE,
  bodyKind,
  bracketAlpha,
  drawRadius,
  growthAlpha,
  holdFraction,
  isHeld,
  lighten,
  morphFraction,
} from './role-style';

const HIDDEN = -1e5;
const SHAPES = 4;
const S_DISC = 0;
const S_RING = 1;
const S_ANCHOR = 2;
const S_BRACKET = 3;

/** Shape radius inside its texture cell (px). */
function shapeRadius(px: number): number {
  return px / 2 - 10;
}

function bakeAtlas(px: number): { source: Texture; frames: Texture[] } {
  const c = document.createElement('canvas');
  c.width = px * SHAPES;
  c.height = px;
  const g = c.getContext('2d')!;
  const R = shapeRadius(px);
  const at = (k: number): [number, number] => [k * px + px / 2, px / 2];
  // Shapes are drawn in white / greys and tinted per particle (team colours).
  // Blocker: solid hexagon (an angular, sturdy silhouette unlike the round
  // swimmer heads), thick dark rim, inner hexagon notch.
  {
    const [x, y] = at(S_DISC);
    const hex = (rad: number): void => {
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 6;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
    };
    // Thin dark outline OUTSIDE the bright plate keeps the full silhouette
    // readable on dark water; the dark band and core sit inside it.
    g.lineJoin = 'round';
    g.fillStyle = '#101010';
    hex(R);
    g.fill();
    g.fillStyle = '#ffffff';
    hex(R * 0.86);
    g.fill();
    g.lineWidth = R * 0.13;
    g.strokeStyle = '#2a2a2a';
    hex(R * 0.5);
    g.stroke();
  }
  // Growth ring: thin, open (4 gaps), dark outline for contrast.
  {
    const [x, y] = at(S_RING);
    for (const [style, width] of [
      ['rgba(0,0,0,0.55)', R * 0.3],
      ['#ffffff', R * 0.16],
    ] as const) {
      g.strokeStyle = style;
      g.lineWidth = width;
      for (let q = 0; q < 4; q++) {
        const a0 = (q * Math.PI) / 2 + 0.22;
        g.beginPath();
        g.arc(x, y, R - R * 0.15, a0, a0 + Math.PI / 2 - 0.44);
        g.stroke();
      }
    }
  }
  // Anchor: thin full ring with 4 outward notches (a "pinned" marker).
  {
    const [x, y] = at(S_ANCHOR);
    const rr = R * 0.82;
    for (const [style, width] of [
      ['rgba(0,0,0,0.6)', R * 0.14],
      ['#ffffff', R * 0.07],
    ] as const) {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      g.arc(x, y, rr, 0, Math.PI * 2);
      g.stroke();
      for (let q = 0; q < 4; q++) {
        const dx = Math.cos((q * Math.PI) / 2 + Math.PI / 4);
        const dy = Math.sin((q * Math.PI) / 2 + Math.PI / 4);
        g.beginPath();
        g.moveTo(x + dx * rr, y + dy * rr);
        g.lineTo(x + dx * R, y + dy * R);
        g.stroke();
      }
    }
  }
  // Brackets: four corner brackets around the unit.
  {
    const [x, y] = at(S_BRACKET);
    const h = R * 0.92;
    const L = R * 0.45;
    for (const [style, width] of [
      ['rgba(0,0,0,0.65)', R * 0.16],
      ['#ffffff', R * 0.08],
    ] as const) {
      g.strokeStyle = style;
      g.lineWidth = width;
      g.beginPath();
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        g.moveTo(x + sx * h, y + sy * (h - L));
        g.lineTo(x + sx * h, y + sy * h);
        g.lineTo(x + sx * (h - L), y + sy * h);
      }
      g.stroke();
    }
  }
  const source = Texture.from(c);
  const frames: Texture[] = [];
  for (let k = 0; k < SHAPES; k++) {
    frames.push(new Texture({ source: source.source, frame: new Rectangle(k * px, 0, px, px) }));
  }
  return { source, frames };
}

export interface RoleLayer {
  readonly container: ParticleContainer;
  /** `cameraScale`: CSS px per world unit (for the minimum on-screen size). */
  sync(
    world: World,
    selection: Selection,
    alpha: number,
    displayScale: number,
    cameraScale: number,
  ): void;
  /** Rebind to a new world (population change): hides everything, regrows the pools. */
  setWorld(world: World): void;
  destroy(): void;
}

export function createRoleLayer(world: World): RoleLayer {
  const V = BLOCKER_VISUALS;
  const { source, frames } = bakeAtlas(V.texturePx);
  const R = shapeRadius(V.texturePx);
  const container = new ParticleContainer({
    texture: frames[S_DISC],
    dynamicProperties: { position: true, vertex: true, color: true, rotation: false, uvs: true },
  });
  let body: Particle[] = [];
  let anchor: Particle[] = [];
  let bracket: Particle[] = [];
  /** Per unit: body kind shown, anchor shown, bracket shown. */
  let shownBody = new Uint8Array(0);
  let shownAnchor = new Uint8Array(0);
  let shownBracket = new Uint8Array(0);
  let anyShown = false;

  const make = (frame: Texture): Particle => {
    const p = new Particle({ texture: frame, anchorX: 0.5, anchorY: 0.5, x: HIDDEN, y: HIDDEN });
    container.addParticle(p);
    return p;
  };
  const build = (capacity: number): void => {
    container.particleChildren.length = 0;
    container.update();
    body = [];
    anchor = [];
    bracket = [];
    for (let i = 0; i < capacity; i++) {
      body.push(make(frames[S_DISC]));
      anchor.push(make(frames[S_ANCHOR]));
      bracket.push(make(frames[S_BRACKET]));
    }
    shownBody = new Uint8Array(capacity);
    shownAnchor = new Uint8Array(capacity);
    shownBracket = new Uint8Array(capacity);
    anyShown = false;
  };
  build(world.capacity);

  const hide = (p: Particle): void => {
    p.x = HIDDEN;
    p.y = HIDDEN;
  };
  const setScale = (p: Particle, s: number): void => {
    if (p.scaleX !== s) {
      p.scaleX = s;
      p.scaleY = s;
    }
  };

  return {
    container,
    sync(w, selection, alpha, displayScale, cameraScale) {
      const r = w.roles;
      if (r.bodies === 0 && !anyShown) return;
      const n = Math.min(body.length, w.capacity);
      const mt = morphTicks(w);
      const holdTicks = Math.max(
        1,
        Math.round(w.config.roles.hold.seconds * w.config.sim.tickRate),
      );
      const colors = RENDER.teamColors;
      const scale = Math.max(1e-6, cameraScale);
      const minWorld = V.minBodyPx / scale;
      const ringPx = ringRadiusPx(ringTier(selection.count), displayScale);
      const bAlpha = bracketAlpha(selection.count);
      let any = false;
      for (let i = 0; i < n; i++) {
        const kind = bodyKind(w, i);
        const held = kind !== BODY_NONE && isHeld(w, i);
        const sel = kind !== BODY_NONE && selection.mask[i] === 1;
        if (kind === BODY_NONE) {
          if (shownBody[i] !== BODY_NONE) {
            hide(body[i]);
            shownBody[i] = BODY_NONE;
          }
          if (shownAnchor[i]) {
            hide(anchor[i]);
            shownAnchor[i] = 0;
          }
          if (shownBracket[i]) {
            hide(bracket[i]);
            shownBracket[i] = 0;
          }
          continue;
        }
        any = true;
        const x = w.prevX[i] + (w.posX[i] - w.prevX[i]) * alpha;
        const y = w.prevY[i] + (w.posY[i] - w.prevY[i]) * alpha;
        const rad = drawRadius(r.radius[i], displayScale, minWorld);
        const team = w.team[i] === 1 ? 1 : 0;
        const p = body[i];
        if (shownBody[i] !== kind) {
          p.texture = frames[kind === BODY_GROWING ? S_RING : S_DISC];
          p.tint = kind === BODY_GROWING ? lighten(colors[team], V.growthLighten) : colors[team];
          shownBody[i] = kind;
        }
        p.x = x;
        p.y = y;
        setScale(p, rad / R);
        const a =
          kind === BODY_GROWING ? growthAlpha(morphFraction(r.morphProgress[i], mt)) : V.bodyAlpha;
        if (p.alpha !== a) p.alpha = a;
        const frac = held ? holdFraction(w.orders.holdUntil[i], w.tick, holdTicks) : 0;
        const cue = cueRadiiPx(rad * scale, sel ? ringPx : 0, held, frac);
        // Anchor at the Hold station (where the Blocker is pinned).
        const ap = anchor[i];
        if (held) {
          if (!shownAnchor[i]) {
            ap.tint = V.anchorTint;
            ap.alpha = V.anchorAlpha;
            shownAnchor[i] = 1;
          }
          ap.x = w.orders.slotX[i];
          ap.y = w.orders.slotY[i];
          setScale(ap, cue.anchor / scale / R);
        } else if (shownAnchor[i]) {
          hide(ap);
          shownAnchor[i] = 0;
        }
        const bp = bracket[i];
        if (sel) {
          if (!shownBracket[i]) {
            bp.tint = SELECT_ACCENT;
            shownBracket[i] = 1;
          }
          if (bp.alpha !== bAlpha) bp.alpha = bAlpha;
          bp.x = x;
          bp.y = y;
          setScale(bp, cue.bracket / scale / R);
        } else if (shownBracket[i]) {
          hide(bp);
          shownBracket[i] = 0;
        }
      }
      anyShown = any;
    },
    setWorld(w) {
      build(w.capacity);
    },
    destroy() {
      container.destroy({ children: true });
      for (const f of frames) f.destroy(false);
      source.destroy(true);
    },
  };
}
