/**
 * Rendering settings. Tunable visual values live here, not in src/render.
 *
 * Nothing in this file is read by the simulation: quality levels, visual
 * scale and animation timing can never change simulation outcomes.
 */

export type RenderQualityName = 'high' | 'low';

/** Per-quality rendering detail. Gameplay and simulation are identical at every level. */
export interface RenderQuality {
  /** Flagellum wave phases in the atlas (animation smoothness). */
  readonly phases: number;
  /** Turn-curl variants in the atlas (odd; the middle one is straight). */
  readonly curls: number;
  /** Bake a soft glow around each swimmer frame. */
  readonly swimmerGlow: boolean;
  /** Ambient motes: far layer (below the swarm) and near layer (above it). */
  readonly ambientFar: number;
  readonly ambientNear: number;
  /** Egg cytoplasm granules. */
  readonly eggGranules: number;
  /** Obstacle tissue cells per lobe. */
  readonly tissueCells: number;
  /** Slow cross-fading inner tissue layer (subtle internal motion). */
  readonly tissueMotion: boolean;
}

export const RENDER_QUALITY: Readonly<Record<RenderQualityName, RenderQuality>> = {
  high: {
    phases: 16,
    curls: 5,
    swimmerGlow: true,
    ambientFar: 260,
    ambientNear: 110,
    eggGranules: 260,
    tissueCells: 150,
    tissueMotion: true,
  },
  low: {
    phases: 8,
    curls: 3,
    swimmerGlow: false,
    ambientFar: 90,
    ambientNear: 0,
    eggGranules: 90,
    tissueCells: 70,
    tissueMotion: false,
  },
};

/** Team palette (CSS colours, drawn into the swimmer atlas). Index = team id. */
export interface SwimmerPalette {
  /** Main body colour; also used for lane guides and HUD accents. */
  readonly body: string;
  /** Bright leading cap and highlights. */
  readonly highlight: string;
  /** Deeper internal shading. */
  readonly shade: string;
  /** Soft luminous edge and glow. */
  readonly edge: string;
  /** Flagellum colour. */
  readonly tail: string;
}

export const RENDER = {
  /** Default quality. HIGH is intended at 1,000 per side (to be confirmed on hardware). */
  quality: 'high' as RenderQualityName,

  /** Cap on devicePixelRatio. HiDPI fill-rate is the first GPU bottleneck for glowing swarms. */
  maxResolution: 1.5,
  /** Deep microscopic background (outside the arena). */
  clearColor: 0x02050a,
  /** Fraction of the area between the HUD bars that the arena occupies when fitted. */
  arenaFitMargin: 0.97,
  arenaBorderColor: 0x123446,
  arenaBorderAlpha: 0.45,

  /**
   * Extra sprite scale per playable preset (rendering only: collision radii,
   * victory and box selection use the unchanged simulation sizes; the click
   * tolerance grows with the drawn head, see INPUT.pick). Smaller armies are
   * drawn larger so individual swimmers are easy to follow. Internal
   * reference / benchmark populations are drawn at 1.
   */
  presetDisplayScale: { squad: 2, tactical: 1.5, skirmish: 1.35, battle: 1.15 },

  /** Team colours as numbers (lane guides, UI). Must match swimmer.palette[team].body. */
  teamColors: [0x39e6ff, 0xffc65a],

  swimmer: {
    /**
     * Visual size multiplier relative to the physical body length. Rendering
     * only: collision radii are unchanged.
     */
    visualScale: 1.35,
    palette: [
      {
        body: '#39e6ff',
        highlight: '#d2fdff',
        shade: '#0b4f8f',
        edge: '#7ff0ff',
        tail: '#5cd6f2',
      },
      {
        body: '#ffc65a',
        highlight: '#fff1c4',
        shade: '#a4490c',
        edge: '#ffd98a',
        tail: '#f2bd62',
      },
    ] as readonly SwimmerPalette[],
    /** Proportions as fractions of the swimmer's total visual length. */
    headLength: 0.22,
    headWidth: 0.15,
    midpieceLength: 0.09,
    midpieceWidth: 0.042,
    /** Flagellum width at its base / tip (fraction of length). */
    tailBaseWidth: 0.035,
    tailTipWidth: 0.006,
    /** Normal alpha blending keeps dense crowds from washing out to white. */
    blendMode: 'normal' as 'normal' | 'add',
    alpha: 1,
  },

  /** Traveling-wave flagellum model (fractions of the tail length). */
  flagellum: {
    /** Lateral amplitude at the tail tip. */
    amplitude: 0.11,
    /** Fraction of the tip amplitude already present at the tail base side of the envelope. */
    envelopeBase: 0.3,
    /** Number of wavelengths along the tail. */
    wavelengths: 1.15,
    /** Bend of the whole tail at full curl (tip offset). */
    curlBend: 0.16,
    /** Polyline segments per tail. */
    segments: 24,
  },

  /** Swimmer atlas layout: one power-of-two texture, uniform cells with transparent gutters. */
  atlas: {
    /** Cell size in pixels (power of two). */
    cellWidth: 64,
    cellHeight: 32,
    /** Transparent padding inside each cell edge (>= 4 px), so mip levels don't bleed between frames. */
    gutter: 4,
    /** Highest mip level sampled (cell 16x8 px, gutter still 1 px). WebGL2 only; see swimmer-atlas.ts. */
    maxMipLevel: 2,
  },

  /** Per-unit swimming animation (render-side state only). */
  swim: {
    /** Mean tail beat frequency at full speed (beats per second). Kept under phases*fps/16 to avoid aliasing. */
    beatHz: 2.4,
    /** +/- relative per-unit variation of the beat frequency. */
    beatVariation: 0.25,
    /** Fraction of the beat rate kept when stationary. */
    idleBeat: 0.4,
    /** Turn rate (radians per tick) that maps to full curl. */
    fullCurlTurn: 0.08,
    /** Smoothing time constant for curl changes (seconds). */
    curlSmoothing: 0.18,
    /** Largest animation time step per frame (seconds), e.g. after a hidden tab. */
    maxStep: 0.1,
  },

  obstacle: {
    /** Bake resolution of the tissue texture (pixels per world unit). */
    pixelsPerUnit: 0.6,
    /** Crease fillet radius: equal to the racer radius, so it only fills space no body can occupy. */
    filletRadius: 5,
    /**
     * Colour ramp by true depth inside the outline (world units from the
     * collision boundary): bright membrane edge -> dark core.
     */
    layers: [
      [0, '#2d7f8f'],
      [4, '#1b5868'],
      [11, '#13404f'],
      [24, '#0f3343'],
      [44, '#0c2a39'],
      [75, '#0a2330'],
      [120, '#081d29'],
    ] as readonly (readonly [number, string])[],
    /** Faint glow just outside the boundary (world units); low alpha, not a solid edge. */
    glowWidth: 22,
    glowColor: '#3caabe',
    glowAlpha: 0.16,
    cellColor: 'rgba(90, 170, 185, 0.08)',
    cellRim: 'rgba(120, 205, 215, 0.07)',
    cellNucleus: 'rgba(30, 90, 105, 0.45)',
    /** Seconds per cycle of the inner tissue cross-fade (HIGH only). */
    motionPeriod: 9,
  },

  egg: {
    /** Bake resolution of egg textures (pixels per world unit). */
    pixelsPerUnit: 1.6,
    coronaColor: 'rgba(255, 196, 214, 0.20)',
    coronaScale: 2.4,
    zonaColor: 'rgba(255, 222, 234, 0.30)',
    zonaInner: 'rgba(255, 238, 244, 0.08)',
    membraneColor: 'rgba(255, 225, 235, 0.85)',
    cytoplasmInner: 'rgba(255, 246, 236, 0.96)',
    cytoplasmOuter: 'rgba(236, 186, 200, 0.92)',
    granuleColor: 'rgba(196, 140, 150, 0.40)',
    granuleLight: 'rgba(255, 252, 245, 0.45)',
    nucleusColor: 'rgba(214, 150, 172, 0.32)',
    nucleolusColor: 'rgba(180, 115, 140, 0.30)',
    /** Follicle-like cells scattered just outside the membrane. */
    coronaCells: 26,
    coronaCellColor: 'rgba(240, 190, 205, 0.16)',
    /** Breathing: corona alpha/scale oscillation (restrained and slow). */
    breathPeriod: 6.5,
    breathAlpha: 0.18,
    breathScale: 0.025,
    /** Granule layer rotation (radians per second). */
    granuleSpin: 0.012,
  },

  background: {
    /** Bake resolution (pixels per world unit). */
    pixelsPerUnit: 0.25,
    inner: '#081a2b',
    outer: '#03080f',
    mottles: 70,
    mottleColor: 'rgba(40, 110, 140, 0.05)',
    rings: 26,
    ringColor: 'rgba(80, 150, 170, 0.045)',
  },

  ambient: {
    farColor: 0x4a7d8c,
    farAlpha: 0.35,
    farSize: 4,
    farSpeed: 6,
    nearColor: 0x8fb5bf,
    nearAlpha: 0.22,
    nearSize: 9,
    nearSpeed: 14,
    /** Sideways sway amplitude (world units) and period range (seconds). */
    sway: 18,
    swayPeriodMin: 6,
    swayPeriodMax: 14,
  },

  /** Overflow absorption (Phase 1B.4): absorbed racers drift into the egg and fade out. */
  absorb: {
    /** Fade duration in simulated seconds (frozen while paused, scaled by playback speed). */
    fadeSeconds: 1.2,
    /** Fraction of the distance to the egg centre travelled during the fade. */
    pull: 0.6,
  },

  debug: {
    /** Navigation lane guides. Off by default; a development aid only. */
    showLanes: false,
    laneAlpha: 0.45,
  },
} as const;
