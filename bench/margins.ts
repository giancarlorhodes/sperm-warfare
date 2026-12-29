/**
 * Post-result margin analysis for the Checkpoint A gameplay scenarios
 * (analysis tool only; NOT part of the acceptance gate or `npm test`).
 *
 *   tsx bench/margins.ts
 *
 * Plays G1/G2/G3 through the production pipeline (MatchController ->
 * CommandQueue -> step) on the 8 probe seeds. After the real result, this
 * tool, and only this tool, clears `match.result` so stepping continues to
 * observe the other team's first membrane contact. That write happens after
 * the result is recorded and never influences it. The game never shows these
 * margins (the match freezes at first contact).
 */
import { buildMatchConfig, MATCH_RULES } from '../src/config';
import { RENDER } from '../src/config/render';
import { MatchController } from '../src/app/match-controller';
import { Camera } from '../src/render/camera';
import { createMatch, RESULT_NONE, step } from '../src/sim';

const SEEDS = [20261221, 1, 2, 3, 4, 5, 6, 7];
const NAMES = ['none', 'Cyan', 'Amber', 'draw'];

type Script = (c: MatchController, cam: Camera) => void;
const at = (cam: Camera, x: number, y: number): [number, number] => [
  cam.worldToScreenX(x),
  cam.worldToScreenY(y),
];
const SCRIPTS: Record<string, Script | null> = {
  'G1 untouched': null,
  'G2 box right of spawn -> (2000,1500)': (c, cam) => {
    c.box(...at(cam, 1300, 2000), ...at(cam, 1720, 2360), false);
    c.move(...at(cam, 2000, 1500));
  },
  'G3 Ctrl+A -> (330,1300)': (c, cam) => {
    c.selectAll();
    c.move(...at(cam, 330, 1300));
  },
};

const config = buildMatchConfig('reference', 'scaled', { rules: MATCH_RULES });
for (const [name, script] of Object.entries(SCRIPTS)) {
  console.log(name);
  for (const seed of SEEDS) {
    const w = createMatch(config, seed);
    const cam = new Camera(w.arena.width, w.arena.height, RENDER.arenaFitMargin);
    cam.setViewport(1600, 900);
    cam.setInsets(70, 70);
    const c = new MatchController(w, cam);
    script?.(c, cam);
    while (w.match.result === RESULT_NONE && w.tick < 3000) step(w, c.commandsForStep());
    const result = w.match.result;
    const resultTick = w.match.resultTick;
    const first = [0, 1].map((t) => (w.match.contacts[t] > 0 ? w.tick : -1));
    // Analysis only: continue past the decided result to time the other team.
    while ((first[0] < 0 || first[1] < 0) && w.tick < 3000) {
      w.match.result = RESULT_NONE;
      step(w);
      for (const t of [0, 1]) if (first[t] < 0 && w.match.contacts[t] > 0) first[t] = w.tick;
    }
    const margin = first[1] - first[0];
    console.log(
      `  seed ${String(seed).padStart(8)}  result ${NAMES[result].padEnd(5)} at ${resultTick}` +
        `  first contact Cyan ${first[0]} Amber ${first[1]}  margin ${margin > 0 ? '+' : ''}${margin} ticks`,
    );
  }
}
