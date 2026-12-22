/** Rendering settings. Tunable visual values live here, not in src/render. */
export const RENDER = {
  /** Cap on devicePixelRatio. HiDPI fill-rate is the first GPU bottleneck for glowing swarms. */
  maxResolution: 1.5,
  /** Deep microscopic background (outside the arena). */
  background: 0x03060c,
  /** Fraction of the viewport the arena occupies when fitted. */
  arenaFitMargin: 0.92,
  arenaBorderColor: 0x123446,
  arenaBorderAlpha: 0.55,
  arenaFillColor: 0x050c17,
  vignetteColor: 'rgba(20, 70, 90, 0.35)',

  /** Team colours (index = team id: 0 Blue/cyan, 1 Red/amber). */
  teamColors: [0x39e6ff, 0xffb347],

  obstacle: {
    /** Outer membrane rim thickness (world units) drawn around each circle. */
    rimWidth: 16,
    rimColor: 0x1d5b6b,
    /** Opaque, pre-blended "translucent" fill: no alpha seams where circles overlap. */
    fillColor: 0x0b2230,
    /** Faint internal cell-like dots for an organic texture. */
    cellDots: 70,
    cellDotColor: 0x2a6d7d,
    cellDotAlpha: 0.35,
  },

  egg: {
    coronaColor: 'rgba(255, 196, 214, 0.28)',
    coronaScale: 2.6,
    membraneColor: 0xf3c9d6,
    membraneAlpha: 0.75,
    membraneWidth: 7,
    cytoplasmInner: 'rgba(255, 248, 236, 1)',
    cytoplasmOuter: 'rgba(240, 196, 205, 0.9)',
    nucleusColor: 0xe6a9bd,
    nucleusAlpha: 0.35,
  },

  swarm: {
    /** Texture pixels per world unit for the placeholder swimmer (mipmapped when downscaled). */
    texturePixelsPerUnit: 4,
    blendMode: 'add',
    alpha: 0.9,
  },

  debug: {
    /** Navigation lane guides. Off by default; a development aid only. */
    showLanes: false,
    laneAlpha: 0.45,
  },
} as const;
