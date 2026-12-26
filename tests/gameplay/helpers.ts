/**
 * Gameplay test helpers: drive a player match ONLY through the production
 * input pipeline (MatchController: screen px -> camera -> selection -> command
 * queue -> step). Nothing here writes simulation state directly, except the
 * explicitly labelled headless margin analysis, which runs after the result
 * is already decided and never influences it.
 */
import { buildMatchConfig, MATCH_RULES } from '../../src/config';
import { RENDER } from '../../src/config/render';
import { MatchController } from '../../src/app/match-controller';
import { Camera } from '../../src/render/camera';
import { createMatch, RESULT_NONE, step, type World } from '../../src/sim';

/** The reference viewport used to document screen coordinates: 1600 x 900 CSS px, HUD insets 70 / 70. */
export function referenceCamera(): Camera {
  const cam = new Camera(4000, 2400, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  return cam;
}

export const matchConfig = (perTeam?: number) =>
  buildMatchConfig(
    'small',
    'scaled',
    perTeam ? { rules: MATCH_RULES, perTeam } : { rules: MATCH_RULES },
  );

export interface PlayResult {
  readonly world: World;
  readonly controller: MatchController;
  readonly result: number;
  readonly resultTick: number;
  readonly selected: number;
}

/** Plays a match: `script` issues commands at tick 0 (paused), then the match runs to a result. */
export function play(
  seed: number,
  script?: (c: MatchController, cam: Camera) => void,
  maxTicks = 3000,
): PlayResult {
  const world = createMatch(matchConfig(), seed);
  const cam = referenceCamera();
  const c = new MatchController(world, cam);
  script?.(c, cam);
  const selected = c.selection.count;
  while (world.match.result === RESULT_NONE && world.tick < maxTicks) {
    step(world, c.commandsForStep());
  }
  return {
    world,
    controller: c,
    result: world.match.result,
    resultTick: world.match.resultTick,
    selected,
  };
}

/**
 * Headless analysis only (never shown in the game): after the result, keep
 * stepping to observe the other team's first contact tick, to report margins.
 */
export function firstContacts(r: PlayResult, maxTicks = 3000): [number, number] {
  const w = r.world;
  const first: [number, number] = [
    w.match.contacts[0] > 0 ? w.tick : -1,
    w.match.contacts[1] > 0 ? w.tick : -1,
  ];
  while ((first[0] < 0 || first[1] < 0) && w.tick < maxTicks) {
    w.match.result = RESULT_NONE;
    step(w);
    for (const t of [0, 1] as const) if (first[t] < 0 && w.match.contacts[t] > 0) first[t] = w.tick;
  }
  return first;
}

/** Drag a box between two WORLD points, converted to screen px with the reference camera. */
export function dragWorldBox(
  c: MatchController,
  cam: Camera,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  shift = false,
): void {
  c.box(
    cam.worldToScreenX(x0),
    cam.worldToScreenY(y0),
    cam.worldToScreenX(x1),
    cam.worldToScreenY(y1),
    shift,
  );
}

/** Right-click at a WORLD point. */
export function rightClickWorld(c: MatchController, cam: Camera, x: number, y: number) {
  return c.move(cam.worldToScreenX(x), cam.worldToScreenY(y));
}
