import { describe, expect, it } from 'vitest';
import { DemoLifecycle } from '../../src/app/lifecycle';
import { PauseState } from '../../src/app/pause';
import { DEMO, MAX_SEED, nextSeed } from '../../src/config/demo';

const base = {
  autoRestart: true,
  arrivalThreshold: 0.9,
  maxSeconds: 90,
  observeSeconds: 6,
  tickRate: 30,
};

describe('demo defaults', () => {
  it('match the approved values', () => {
    expect(DEMO).toMatchObject({
      autoRestart: true,
      arrivalThreshold: 0.9,
      maxSeconds: 90,
      observeSeconds: 6,
    });
  });
});

describe('DemoLifecycle', () => {
  it('keeps running below the arrival threshold and before the time limit', () => {
    const l = new DemoLifecycle(base);
    expect(l.update(100, 1799, 2000)).toBe(false);
    expect(l.phase).toBe('running');
    expect(l.countdown(100)).toBeNull();
  });

  it('enters observation at 90% arrived and restarts after 6 simulated seconds', () => {
    const l = new DemoLifecycle(base);
    expect(l.update(1000, 1800, 2000)).toBe(false);
    expect(l.phase).toBe('observing');
    expect(l.countdown(1000)).toBe(6);
    expect(l.countdown(1090)).toBeCloseTo(3, 9);
    expect(l.update(1179, 1900, 2000)).toBe(false); // 5.97 s
    expect(l.update(1180, 1900, 2000)).toBe(true); // 6 s
  });

  it('enters observation at the 90 s time limit even if few have arrived', () => {
    const l = new DemoLifecycle(base);
    expect(l.update(90 * 30 - 1, 10, 2000)).toBe(false);
    expect(l.phase).toBe('running');
    l.update(90 * 30, 10, 2000);
    expect(l.phase).toBe('observing');
  });

  it('counts down in ticks, so pause (no ticks) stops it and speed scales it', () => {
    const l = new DemoLifecycle(base);
    l.update(500, 2000, 2000);
    // Paused: no ticks advance, so any number of frames leaves the countdown unchanged.
    for (let f = 0; f < 1000; f++) expect(l.countdown(500)).toBe(6);
    // 2x speed consumes ticks twice as fast in real time; the tick count still decides.
    expect(l.update(500 + 179, 2000, 2000)).toBe(false);
    expect(l.update(500 + 180, 2000, 2000)).toBe(true);
  });

  it('never restarts with auto-restart off; the cycle is marked complete', () => {
    const l = new DemoLifecycle({ ...base, autoRestart: false });
    l.update(1000, 1900, 2000);
    expect(l.phase).toBe('complete');
    expect(l.update(1_000_000, 2000, 2000)).toBe(false);
    expect(l.countdown(5000)).toBeNull();
  });

  it('turning auto-restart on after completion starts a fresh countdown', () => {
    const l = new DemoLifecycle({ ...base, autoRestart: false });
    l.update(1000, 1900, 2000);
    l.setAutoRestart(true, 5000);
    expect(l.phase).toBe('observing');
    expect(l.countdown(5000)).toBe(6);
    expect(l.update(5100, 1900, 2000)).toBe(false);
    expect(l.update(5180, 1900, 2000)).toBe(true);
  });

  it('turning auto-restart off during observation cancels the restart', () => {
    const l = new DemoLifecycle(base);
    l.update(1000, 1900, 2000);
    l.setAutoRestart(false, 1010);
    expect(l.phase).toBe('complete');
    expect(l.update(2000, 1900, 2000)).toBe(false);
  });

  it('reset returns to running', () => {
    const l = new DemoLifecycle(base);
    l.update(1000, 1900, 2000);
    l.reset();
    expect(l.phase).toBe('running');
    expect(l.update(1, 0, 2000)).toBe(false);
  });
});

describe('nextSeed', () => {
  it('increments and wraps safely to 0 after the maximum unsigned seed', () => {
    expect(nextSeed(41)).toBe(42);
    expect(nextSeed(MAX_SEED)).toBe(0);
    expect(nextSeed(MAX_SEED - 1)).toBe(MAX_SEED);
  });
});

describe('PauseState', () => {
  it('pauses and resumes manually', () => {
    const p = new PauseState();
    expect(p.paused).toBe(false);
    expect(p.toggleManual()).toBe(true);
    expect(p.paused).toBe(true);
    expect(p.toggleManual()).toBe(true);
    expect(p.paused).toBe(false);
  });

  it('a hidden tab pauses, and becoming visible resumes only if nothing else pauses', () => {
    const p = new PauseState();
    p.set('hidden', true);
    expect(p.paused).toBe(true);
    p.set('hidden', false);
    expect(p.paused).toBe(false);
  });

  it('becoming visible never overrides a manual pause', () => {
    const p = new PauseState();
    p.set('manual', true);
    expect(p.set('hidden', true)).toBe(false); // already paused: no state change
    p.set('hidden', false);
    expect(p.paused).toBe(true);
    expect(p.manual).toBe(true);
  });

  it('closing settings restores the previous state (paused stays paused, running resumes)', () => {
    const running = new PauseState();
    running.set('settings', true);
    expect(running.paused).toBe(true);
    running.set('settings', false);
    expect(running.paused).toBe(false);

    const paused = new PauseState();
    paused.set('manual', true);
    paused.set('settings', true);
    paused.set('settings', false);
    expect(paused.paused).toBe(true);
  });

  it('reports whether the overall state changed', () => {
    const p = new PauseState();
    expect(p.set('settings', true)).toBe(true);
    expect(p.set('manual', true)).toBe(false);
    expect(p.set('settings', false)).toBe(false);
    expect(p.set('manual', false)).toBe(true);
  });
});
