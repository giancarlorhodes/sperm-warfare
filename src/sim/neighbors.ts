/**
 * Fair, bounded neighbour sampling for SEPARATION ONLY (an approximation;
 * gameplay queries use the uncapped queryRadius).
 *
 * Why not "the first K units found"? Cells store IDs in ascending order and
 * Blue has the lower IDs, so first-K would systematically favour low IDs and
 * Blue. Instead:
 * - cells are scanned own-cell first, then the ring of 8 (mirrored left/right
 *   for Red, so mirror partners scan mirrored cells in the same order);
 * - inside each cell the scan starts at a hashed, per-tick rotated offset;
 * - scanning stops after separationCandidateCap candidates;
 * - the K nearest (separationNeighborCap) are kept, sorted by distance with
 *   ties broken by a hash of the neighbour's pair index, never by raw ID.
 * - only SWIMMING units become neighbours: orbiting racers are ignored, so
 *   the halo around the egg never obstructs incoming swimmers. Every grid
 *   entry examined (including skipped orbiters) counts towards
 *   separationCandidateCap, so the scan stays bounded however crowded the
 *   halo cells are.
 */
import { hash32 } from './hash';
import { hash3 } from './noise';
import { STATE_SWIMMING, type World } from './world';

const RING_DX = [0, -1, 0, 1, -1, 1, -1, 0, 1];
const RING_DY = [0, -1, -1, -1, 0, 0, 1, 1, 1];

/**
 * Fills world.nbIdx / nbD2 with up to separationNeighborCap neighbours of unit
 * i within separationRadius, nearest first. Returns the count. Adds to
 * world.stats.candidatesChecked.
 */
export function sampleSeparationNeighbors(world: World, i: number): number {
  const { posX, posY, perTeam, nbIdx, nbD2, nbKey, state } = world;
  // Specialist bodies are excluded (sim/contacts.ts handles them exactly);
  // they still count towards the candidate cap, like orbiters.
  const skipBodies = world.roles.bodies > 0;
  const body = world.roles.body;
  const g = world.grid;
  const { cols, rows, cellStart, cellItems } = g;
  const racer = world.config.racer;
  const k = racer.separationNeighborCap;
  const candidateCap = racer.separationCandidateCap;
  const r2 = racer.separationRadius * racer.separationRadius;

  const c = g.cellOf[i];
  if (c < 0) return 0;
  const cx = c % cols;
  const cy = (c - cx) / cols;
  const isRed = i >= perTeam;
  const pair = isRed ? i - perTeam : i;
  const xi = posX[i];
  const yi = posY[i];

  let m = 0;
  let candidates = 0;
  for (let ring = 0; ring < 9 && candidates < candidateCap; ring++) {
    const nx = cx + (isRed ? -RING_DX[ring] : RING_DX[ring]);
    const ny = cy + RING_DY[ring];
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
    const cell = ny * cols + nx;
    const start = cellStart[cell];
    const count = cellStart[cell + 1] - start;
    if (count === 0) continue;
    const offset = hash3(pair, world.tick, ring) % count;
    for (let s = 0; s < count && candidates < candidateCap; s++) {
      let idx = offset + s;
      if (idx >= count) idx -= count;
      const j = cellItems[start + idx];
      if (j === i) continue;
      candidates++;
      if (state[j] !== STATE_SWIMMING || (skipBodies && body[j] === 1)) continue;
      const dx = posX[j] - xi;
      const dy = posY[j] - yi;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const key = hash32(j >= perTeam ? j - perTeam : j);
      // Insert into the sorted K-nearest buffer (by distance, then hashed key).
      if (m === k && (d2 > nbD2[m - 1] || (d2 === nbD2[m - 1] && key >= nbKey[m - 1]))) continue;
      let p = m < k ? m++ : k - 1;
      while (p > 0 && (nbD2[p - 1] > d2 || (nbD2[p - 1] === d2 && nbKey[p - 1] > key))) {
        nbD2[p] = nbD2[p - 1];
        nbIdx[p] = nbIdx[p - 1];
        nbKey[p] = nbKey[p - 1];
        p--;
      }
      nbD2[p] = d2;
      nbIdx[p] = j;
      nbKey[p] = key;
    }
  }
  world.stats.candidatesChecked += candidates;
  return m;
}
