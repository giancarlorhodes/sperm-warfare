/**
 * Obstacle outline geometry for rendering (pure maths; no Pixi, no DOM).
 *
 * The collision shape is a union of circles. Its creases (where two circles
 * meet) are concave cusps. A fillet of radius F tangent to both circles
 * rounds a crease off. With F equal to the racer radius, the filled region is
 * exactly space that no racer body can ever occupy (a body touching both
 * circles IS the fillet circle), so the drawn edge stays truthful.
 *
 * Inward contour layers use offset circles (r - w) with fillet F + w, which
 * is the exact inward offset of the filleted outline near creases.
 */

export interface Circle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface Fillet {
  /** Centres of the two circles the fillet joins. */
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  /** Fillet circle. */
  readonly fx: number;
  readonly fy: number;
  readonly fr: number;
  /** Tangent points on circle a and circle b. */
  readonly tax: number;
  readonly tay: number;
  readonly tbx: number;
  readonly tby: number;
}

/** Circles grown (d > 0) or shrunk (d < 0) by d; circles that vanish are dropped. */
export function offsetCircles(circles: readonly Circle[], d: number): Circle[] {
  const out: Circle[] = [];
  for (const c of circles) if (c.r + d > 0) out.push({ x: c.x, y: c.y, r: c.r + d });
  return out;
}

/**
 * Fillets of radius f for every crease between two overlapping circles whose
 * fillet circle touches no other circle (creases that are open to space).
 */
export function creaseFillets(circles: readonly Circle[], f: number): Fillet[] {
  const out: Fillet[] = [];
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i];
      const b = circles[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= a.r + b.r || d <= Math.abs(a.r - b.r)) continue; // not overlapping or nested
      const ra = a.r + f;
      const rb = b.r + f;
      const p = (ra * ra - rb * rb + d * d) / (2 * d);
      const h2 = ra * ra - p * p;
      if (h2 <= 0) continue;
      const h = Math.sqrt(h2);
      const ux = dx / d;
      const uy = dy / d;
      for (const side of [1, -1]) {
        const fx = a.x + ux * p - uy * h * side;
        const fy = a.y + uy * p + ux * h * side;
        let blocked = false;
        for (let k = 0; k < circles.length && !blocked; k++) {
          if (k === i || k === j) continue;
          const c = circles[k];
          if (Math.hypot(fx - c.x, fy - c.y) < c.r + f - 1e-9) blocked = true;
        }
        if (blocked) continue;
        out.push({
          ax: a.x,
          ay: a.y,
          bx: b.x,
          by: b.y,
          fx,
          fy,
          fr: f,
          tax: a.x + ((fx - a.x) * a.r) / ra,
          tay: a.y + ((fy - a.y) * a.r) / ra,
          tbx: b.x + ((fx - b.x) * b.r) / rb,
          tby: b.y + ((fy - b.y) * b.r) / rb,
        });
      }
    }
  }
  return out;
}
