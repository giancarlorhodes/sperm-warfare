/**
 * Friendly-unit selection (app layer; never stored in the simulation).
 *
 * Accuracy: selection is tested against the positions the player actually
 * SEES, the render-interpolated position prev + alpha * (cur - prev) with the
 * alpha of the last rendered frame. It deliberately does not use the spatial
 * grid, which is rebuilt before integration and so is one tick stale. A
 * linear scan over the friendly units is cheap (about 1,000 multiply-adds per
 * query) and can never be truncated, so all units are always selectable. At
 * tick 0 and while paused the displayed position is exact.
 */
import { INPUT } from '../config/input';
import { RENDER } from '../config/render';
import { STATE_SWIMMING, type World } from '../sim';

/** True if unit i may be selected by `team` (friendly, alive, still swimming). */
export function isSelectable(world: World, i: number, team: number): boolean {
  return world.team[i] === team && world.alive[i] === 1 && world.state[i] === STATE_SWIMMING;
}

/** Displayed (interpolated) head position of unit i. */
export function displayedX(world: World, i: number, alpha: number): number {
  return world.prevX[i] + (world.posX[i] - world.prevX[i]) * alpha;
}

export function displayedY(world: World, i: number, alpha: number): number {
  return world.prevY[i] + (world.posY[i] - world.prevY[i]) * alpha;
}

/**
 * Click tolerance in screen px (INPUT.pick): base + body radius + the extra
 * drawn head half-length of an enlarged preset sprite, clamped to [min, max].
 * `scale` is the camera's px per world unit.
 */
export function pickTolerancePx(
  scale: number,
  racer: { readonly radius: number; readonly length: number },
  displayScale: number,
): number {
  const headHalf = (racer.length * RENDER.swimmer.visualScale * RENDER.swimmer.headLength) / 2;
  const px =
    INPUT.pick.basePx + racer.radius * scale + Math.max(0, displayScale - 1) * headHalf * scale;
  return Math.min(INPUT.pick.maxPx, Math.max(INPUT.pick.minPx, px));
}

/**
 * Nearest selectable unit whose displayed head is within maxDist (world units)
 * of (wx, wy); ties go to the lower ID. Returns -1 if none.
 */
export function pickUnit(
  world: World,
  team: number,
  alpha: number,
  wx: number,
  wy: number,
  maxDist: number,
): number {
  let best = -1;
  let bestD2 = maxDist * maxDist;
  for (let i = 0; i < world.capacity; i++) {
    if (!isSelectable(world, i, team)) continue;
    const dx = displayedX(world, i, alpha) - wx;
    const dy = displayedY(world, i, alpha) - wy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2 || (d2 === bestD2 && best < 0)) {
      best = i;
      bestD2 = d2;
    }
  }
  return best;
}

/** Box-selection predicate: selectable, displayed head inside the world AABB (any corner order). */
export function inBox(
  world: World,
  i: number,
  team: number,
  alpha: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  if (!isSelectable(world, i, team)) return false;
  const x = displayedX(world, i, alpha);
  const y = displayedY(world, i, alpha);
  return (
    x >= Math.min(x0, x1) && x <= Math.max(x0, x1) && y >= Math.min(y0, y1) && y <= Math.max(y0, y1)
  );
}

export class Selection {
  readonly mask: Uint8Array;
  count = 0;
  /** Incremented on every change (renderers and HUD refresh on change). */
  version = 0;

  constructor(readonly capacity: number) {
    this.mask = new Uint8Array(capacity);
  }

  has(i: number): boolean {
    return this.mask[i] === 1;
  }

  add(i: number): void {
    if (this.mask[i] === 1) return;
    this.mask[i] = 1;
    this.count++;
    this.version++;
  }

  remove(i: number): void {
    if (this.mask[i] === 0) return;
    this.mask[i] = 0;
    this.count--;
    this.version++;
  }

  toggle(i: number): void {
    if (this.mask[i] === 1) this.remove(i);
    else this.add(i);
  }

  clear(): void {
    if (this.count === 0) return;
    this.mask.fill(0);
    this.count = 0;
    this.version++;
  }

  /** Selects every selectable unit whose displayed head lies in the world AABB. */
  addBox(
    world: World,
    team: number,
    alpha: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    for (let i = 0; i < world.capacity; i++) {
      if (inBox(world, i, team, alpha, x0, y0, x1, y1)) this.add(i);
    }
  }

  /**
   * How many units would be selected if this box were released now (read-only
   * preview for the live drag-box label): the box alone, or the current
   * selection plus the box when `additive` (Shift). Uses the same predicate
   * as addBox, so the preview always matches the result.
   */
  countAfterBox(
    world: World,
    team: number,
    alpha: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    additive: boolean,
  ): number {
    let n = additive ? this.count : 0;
    for (let i = 0; i < world.capacity; i++) {
      if (additive && this.mask[i] === 1) continue;
      if (inBox(world, i, team, alpha, x0, y0, x1, y1)) n++;
    }
    return n;
  }

  /** Selects all selectable units of the team (never truncated). */
  addAll(world: World, team: number): void {
    for (let i = 0; i < world.capacity; i++) if (isSelectable(world, i, team)) this.add(i);
  }

  /** Drops units that are no longer selectable (e.g. dead). */
  prune(world: World, team: number): void {
    if (this.count === 0) return;
    for (let i = 0; i < this.capacity; i++) {
      if (this.mask[i] === 1 && !isSelectable(world, i, team)) this.remove(i);
    }
  }

  /** A frozen, ascending copy of the selected IDs (commands snapshot this). */
  snapshot(): Int32Array {
    const out = new Int32Array(this.count);
    let n = 0;
    for (let i = 0; i < this.capacity && n < this.count; i++) if (this.mask[i] === 1) out[n++] = i;
    return out;
  }
}
