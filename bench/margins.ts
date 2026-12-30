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
 *
 * Phase 1C.1A.3 (Blockers): G4 rear-guard plug, its sacrifice control and G6
 * over-conversion at Squad and Tactical, for both values of
 * ROLES.blocker.obstructsFriendly (decision D1). Reports the result, the
 * post-result contact margin and Amber's first channel exit (y < 690)
 * against the corner-cut control. Pass criteria: plan section 10.
 */
import { buildMatchConfig, MATCH_RULES, ROLES, type MatchConfig } from '../src/config';
import { RENDER } from '../src/config/render';
import { MatchController } from '../src/app/match-controller';
import { Camera } from '../src/render/camera';
import { createMatch, RESULT_NONE, step, type World } from '../src/sim';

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

// ---------------------------------------------------------------- Blockers (1C.1A.3)
type Hook = (c: MatchController, cam: Camera, w: World) => void;
function channelLead(w: World, lo: number, hi: number): number {
  let y = Infinity;
  for (let i = lo; i < hi; i++) {
    if (w.state[i] === 0 && Math.abs(w.posX[i] - 2000) < 72 && w.posY[i] < 1995) {
      y = Math.min(y, w.posY[i]);
    }
  }
  return y;
}
/** Cyan units between Cyan's channel leader (+20) and Amber's channel leader. */
function plugBox(w: World): [number, number] {
  const b = channelLead(w, 0, w.perTeam);
  const r = channelLead(w, w.perTeam, w.capacity);
  return [b + 20, Math.min(r + 4, 2000)];
}
/** G4: when Cyan's channel leader passes trigY, convert + Hold the Cyan units behind it. */
function rearGuard(trigY: number): () => Hook {
  return () => {
    let done = false;
    return (c, cam, w) => {
      if (done || channelLead(w, 0, w.perTeam) > trigY) return;
      done = true;
      const [y0, y1] = plugBox(w);
      c.box(...at(cam, 1925, y0), ...at(cam, 2075, y1), false);
      c.morph();
      c.hold();
    };
  };
}
/** Sacrifice control: the same number of Cyan units, converted at the same tick, in empty water. */
function sacrifice(trigY: number): () => Hook {
  return () => {
    let done = false;
    return (c, _cam, w) => {
      if (done || channelLead(w, 0, w.perTeam) > trigY) return;
      done = true;
      const [y0, y1] = plugBox(w);
      let n = 0;
      for (let i = 0; i < w.perTeam; i++) {
        if (
          w.state[i] === 0 &&
          Math.abs(w.posX[i] - 2000) < 75 &&
          w.posY[i] >= y0 &&
          w.posY[i] <= y1
        )
          n++;
      }
      if (n === 0) return;
      // Ctrl+A then Morph converts the n units farthest from the egg (the trailing flank).
      const cap = w.roles.blockers[0] + w.roles.morphingCount[0];
      c.selectAll();
      const all = c.selection.snapshot();
      const far = Array.from(all)
        .sort((a, b) => {
          const da = (w.posX[a] - w.arena.eggX) ** 2 + (w.posY[a] - w.arena.eggY) ** 2;
          const db = (w.posX[b] - w.arena.eggX) ** 2 + (w.posY[b] - w.arena.eggY) ** 2;
          return db - da;
        })
        .slice(0, n + cap);
      c.clearSelection();
      for (const i of far) c.selection.add(i);
      c.morph();
    };
  };
}
const CORNER: Hook = (c, cam) => {
  c.box(...at(cam, 1300, 2000), ...at(cam, 1720, 2360), false);
  c.move(...at(cam, 2000, 1500));
};
const G6: Hook = (c, cam) => {
  c.selectAll();
  c.morph();
  c.move(...at(cam, 2000, 2050));
};
const BLOCKER_SCRIPTS: Record<string, [Hook | null, (() => Hook) | null]> = {
  'G1 untouched': [null, null],
  'G2 corner cut (control)': [CORNER, null],
  'G4 corner + rear-guard @1500': [CORNER, rearGuard(1500)],
  'G4 corner + rear-guard @1100': [CORNER, rearGuard(1100)],
  'G4 sacrifice control @1500': [CORNER, sacrifice(1500)],
  'G5 untouched + plug @1500': [null, rearGuard(1500)],
  'G6 30% at t0 to own mouth': [G6, null],
};

function playBlockers(config: MatchConfig, seed: number, start: Hook | null, each: Hook | null) {
  const w = createMatch(config, seed);
  const cam = new Camera(w.arena.width, w.arena.height, RENDER.arenaFitMargin);
  cam.setViewport(1600, 900);
  cam.setInsets(70, 70);
  const c = new MatchController(w, cam);
  start?.(c, cam, w);
  let amberExit = -1;
  while (w.match.result === RESULT_NONE && w.tick < 3000) {
    each?.(c, cam, w);
    step(w, c.commandsForStep());
    if (amberExit < 0 && channelLead(w, w.perTeam, w.capacity) < 690) amberExit = w.tick;
  }
  const result = w.match.result;
  const first = [0, 1].map((t) => (w.match.contacts[t] > 0 ? w.tick : -1));
  while ((first[0] < 0 || first[1] < 0 || amberExit < 0) && w.tick < 3000) {
    w.match.result = RESULT_NONE; // analysis only, after the result was recorded
    step(w);
    for (const t of [0, 1]) if (first[t] < 0 && w.match.contacts[t] > 0) first[t] = w.tick;
    if (amberExit < 0 && channelLead(w, w.perTeam, w.capacity) < 690) amberExit = w.tick;
  }
  return {
    result,
    margin: first[1] - first[0],
    amberExit,
    converted: w.roles.morphAccepted[0],
    maxBlocked: w.roles.maxBlockedTicks,
  };
}

for (const preset of ['squad', 'tactical'] as const) {
  for (const obstructsFriendly of [true, false]) {
    const roles = { ...ROLES, blocker: { ...ROLES.blocker, obstructsFriendly } };
    const cfg = buildMatchConfig(preset, 'scaled', { rules: MATCH_RULES, roles });
    console.log(`\n${preset}, obstructsFriendly ${obstructsFriendly}`);
    const control = SEEDS.map((s) => playBlockers(cfg, s, CORNER, null));
    for (const [name, [start, each]] of Object.entries(BLOCKER_SCRIPTS)) {
      const rows = SEEDS.map((s, k) => {
        const r = playBlockers(cfg, s, start, each?.() ?? null);
        const delay = r.amberExit - control[k].amberExit;
        return `${NAMES[r.result][0]} ${r.margin >= 0 ? '+' : ''}${r.margin} x${delay >= 0 ? '+' : ''}${delay} b${r.converted} p${r.maxBlocked}`;
      });
      console.log(`  ${name.padEnd(30)} ${rows.join(' | ')}`);
    }
  }
}
console.log(
  '\nLegend per seed: result (C Cyan / A Amber / d draw), contact margin (Amber - Cyan ticks),' +
    ' x = Amber channel-exit delay vs the corner-cut control, b = Cyan units converted, p = longest blocked-without-progress time of any Racer (ticks).',
);
