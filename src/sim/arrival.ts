/**
 * Demonstration arrival (Phase 1B.4). Not a victory condition.
 *
 * SWIMMING -> ORBITING: a swimming racer whose centre comes within
 * arena.arrivalRadius (the OUTER edge of the zone) joins the innermost orbit
 * band that still has room for its team. Entering at the outer edge means
 * incoming swimmers never have to push through the halo.
 *
 * SWIMMING -> ABSORBED: if every band is full for its team, the racer is
 * absorbed: removed from movement and the grid (zero per-tick cost), still
 * counted as arrived. The renderer fades it into the egg.
 *
 * Fairness: each band's capacity is split evenly between the teams, so one
 * team's arrivals can never take the other's slots, and processing units in
 * ascending ID order (Blue first) cannot favour Blue.
 *
 * Orbits are kinematic (no pairwise interactions): each orbiting unit rotates
 * an anchor unit vector around the egg by a small per-tick angle (polynomial
 * cos/sin, no trig), eases its radius towards its band and wobbles slowly.
 * Swimmers ignore orbiting units for separation (see neighbors.ts), so
 * orbiters never obstruct incoming swimmers. Blue orbits clockwise on screen,
 * Red counter-clockwise (mirror images).
 *
 * Accounting per team: population = swimming + orbiting + absorbed;
 * arrived = orbiting + absorbed. Each unit arrives exactly once.
 */
import { LANE_COUNT } from '../config/arena';
import { TEAM_RED } from './arena';
import { hash32 } from './hash';
import { hashSigned, valueNoise1D } from './noise';
import { polyCos, polySin } from './poly';
import { STATE_ABSORBED, STATE_ORBITING, STATE_SWIMMING, type World } from './world';

/** Hash salts so orbit variation is independent of wander noise. */
const SALT_SPEED = 0x5bd1e995;
const SALT_RADIUS = 0x27d4eb2f;
const SALT_WOBBLE = 0x165667b1;

/** Assigns newly arrived swimmers to an orbit band or absorbs them. */
export function processArrivals(world: World): void {
  const { arena, posX, posY, state, alive, speed, stats, team } = world;
  const arrival = world.config.arrival;
  const bands = arrival.orbitBands;
  const r2 = arena.arrivalRadius * arena.arrivalRadius;
  const tickRate = world.config.sim.tickRate;
  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] !== STATE_SWIMMING) continue;
    const dx = posX[i] - arena.eggX;
    const dy = posY[i] - arena.eggY;
    const d2 = dx * dx + dy * dy;
    if (d2 > r2) continue;

    const t = team[i];
    const slot = t * LANE_COUNT + world.lane[i];
    stats.arrived[slot]++;
    stats.arrivalTickSum[slot] += world.tick;
    if (stats.firstArrivalTick[slot] < 0) stats.firstArrivalTick[slot] = world.tick;
    stats.lastArrivalTick[slot] = world.tick;
    world.arrivalTick[i] = world.tick;

    let band = -1;
    for (let b = 0; b < bands; b++) {
      if (stats.bandFill[t * bands + b] < world.bandCapacity[b]) {
        band = b;
        break;
      }
    }
    if (band < 0) {
      state[i] = STATE_ABSORBED;
      speed[i] = 0;
      stats.absorbed[t]++;
      continue;
    }

    state[i] = STATE_ORBITING;
    stats.orbiting[t]++;
    stats.bandFill[t * bands + band]++;
    world.orbitBand[i] = band;
    const d = Math.sqrt(d2);
    if (d > 1e-6) {
      world.orbitUX[i] = dx / d;
      world.orbitUY[i] = dy / d;
    } else {
      // Exactly at the centre: start straight "up" (mirror-symmetric).
      world.orbitUX[i] = 0;
      world.orbitUY[i] = -1;
    }
    world.orbitR[i] = d;
    const key = world.noiseKey[i];
    world.orbitBase[i] =
      arena.bandRadius[band] +
      arrival.radialJitter * arrival.bandSpacing * hashSigned(hash32((key ^ SALT_RADIUS) >>> 0));
    const v =
      arrival.orbitSpeed *
      (1 + arrival.speedVariation * hashSigned(hash32((key ^ SALT_SPEED) >>> 0)));
    const omega = v / arena.bandRadius[band] / tickRate;
    world.orbitOmega[i] = t === TEAM_RED ? -omega : omega;
  }
}

/** Moves every ORBITING unit one tick along its orbit (pass 2 for orbiters). */
export function updateOrbits(world: World): void {
  const { state, alive, posX, posY, headX, headY, speed, turnC, turnS, team } = world;
  const { orbitUX, orbitUY, orbitR, orbitBase, orbitOmega, arrivalTick, noiseKey } = world;
  const arrival = world.config.arrival;
  const { eggX, eggY } = world.arena;
  const tickRate = world.config.sim.tickRate;
  const wobbleAmp = arrival.wobbleAmplitude * arrival.bandSpacing;
  const wobbleT = world.tick / arrival.wobblePeriodTicks;
  for (let i = 0; i < world.capacity; i++) {
    if (alive[i] === 0 || state[i] !== STATE_ORBITING) continue;
    // Rotate the anchor by the (ramped) per-tick angle.
    const age = world.tick - arrivalTick[i] + 1;
    const ramp = age >= arrival.rampTicks ? 1 : age / arrival.rampTicks;
    const theta = orbitOmega[i] * ramp;
    const c = polyCos(theta);
    const s = polySin(theta);
    let ux = orbitUX[i] * c - orbitUY[i] * s;
    let uy = orbitUX[i] * s + orbitUY[i] * c;
    const ul = Math.sqrt(ux * ux + uy * uy);
    ux /= ul;
    uy /= ul;
    orbitUX[i] = ux;
    orbitUY[i] = uy;
    // Ease the radius towards the band, plus slow organic wobble.
    const target =
      orbitBase[i] + wobbleAmp * valueNoise1D((noiseKey[i] ^ SALT_WOBBLE) >>> 0, wobbleT);
    const r = orbitR[i] + (target - orbitR[i]) * arrival.approachRate;
    orbitR[i] = r;
    const nx = eggX + ux * r;
    const ny = eggY + uy * r;
    let mx = nx - posX[i];
    let my = ny - posY[i];
    const ml = Math.sqrt(mx * mx + my * my);
    posX[i] = nx;
    posY[i] = ny;
    speed[i] = ml * tickRate;
    if (ml < 1e-6) continue;
    mx /= ml;
    my /= ml;
    // Heading turns towards the direction of motion at the unit's turn rate.
    let hx = headX[i];
    let hy = headY[i];
    if (hx * mx + hy * my >= turnC[i]) {
      hx = mx;
      hy = my;
    } else {
      const cross = hx * my - hy * mx;
      const sign = cross > 0 ? 1 : cross < 0 ? -1 : team[i] === TEAM_RED ? -1 : 1;
      const ts = turnS[i] * sign;
      const tx = hx * turnC[i] - hy * ts;
      const ty = hx * ts + hy * turnC[i];
      hx = tx;
      hy = ty;
    }
    const hl = Math.sqrt(hx * hx + hy * hy);
    headX[i] = hx / hl;
    headY[i] = hy / hl;
  }
}

/** Total arrived units for a team (orbiting + absorbed, all lanes). */
export function arrivedCount(world: World, team: number): number {
  let n = 0;
  for (let lane = 0; lane < LANE_COUNT; lane++) n += world.stats.arrived[team * LANE_COUNT + lane];
  return n;
}

/** Units of a team still swimming (alive and not yet arrived). */
export function swimmingCount(world: World, team: number): number {
  return world.perTeam - world.stats.orbiting[team] - world.stats.absorbed[team];
}
