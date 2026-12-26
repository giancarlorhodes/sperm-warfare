import { describe, expect, it } from 'vitest';
import { PointerGesture } from '../../src/input/pointer';

describe('pointer gestures', () => {
  it('a press that barely moves is a click at the press point', () => {
    const g = new PointerGesture(5);
    g.down(0, 100, 100, false);
    g.move(103, 102);
    expect(g.up(0, 103, 102)).toEqual({ type: 'click', x: 100, y: 100, shift: false });
  });

  it('moving past the threshold becomes a drag box (live while dragging)', () => {
    const g = new PointerGesture(5);
    g.down(0, 100, 100, true);
    g.move(160, 140);
    expect(g.boxActive).toBe(true);
    expect(g.box).toEqual({ x0: 100, y0: 100, x1: 160, y1: 140 });
    expect(g.up(0, 170, 150)).toEqual({
      type: 'box',
      x0: 100,
      y0: 100,
      x1: 170,
      y1: 150,
      shift: true,
    });
    expect(g.active).toBe(false);
  });

  it('right button issues an order at the release point', () => {
    const g = new PointerGesture(5);
    g.down(2, 10, 10, false);
    expect(g.up(2, 12, 11)).toEqual({ type: 'order', x: 12, y: 11 });
  });

  it('cancel aborts with no gesture; other buttons and mismatched releases are ignored', () => {
    const g = new PointerGesture(5);
    g.down(0, 0, 0, false);
    g.move(50, 50);
    g.cancel();
    expect(g.up(0, 50, 50)).toBeNull();
    expect(g.down(1, 0, 0, false)).toBe(false); // middle button (camera, Checkpoint B)
    g.down(0, 0, 0, false);
    expect(g.up(2, 0, 0)).toBeNull();
    expect(g.down(2, 0, 0, false)).toBe(false); // already active
  });
});
