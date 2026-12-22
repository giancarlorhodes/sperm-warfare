import { describe, expect, it } from 'vitest';
import { RENDER } from '../../src/config/render';
import {
  createSwimState,
  curlForIndex,
  curlIndex,
  phaseIndex,
  seedSwimState,
  stepSwim,
  turnSignal,
  wrap01,
} from '../../src/render/swim-anim';

const cfg = RENDER.swim;

describe('swimming animation state', () => {
  it('seeds per-unit phase and beat deterministically from (seed, ID)', () => {
    const a = createSwimState(500);
    const b = createSwimState(500);
    const c = createSwimState(500);
    seedSwimState(a, 20261221, cfg);
    seedSwimState(b, 20261221, cfg);
    seedSwimState(c, 7, cfg);
    expect(Array.from(a.phase)).toEqual(Array.from(b.phase));
    expect(Array.from(a.beat)).toEqual(Array.from(b.beat));
    expect(Array.from(a.phase)).not.toEqual(Array.from(c.phase));
  });

  it('desynchronises units: phases spread over the cycle, beats within the variation band', () => {
    const s = createSwimState(1000);
    seedSwimState(s, 1, cfg);
    const bins = new Array(16).fill(0);
    for (let i = 0; i < 1000; i++) {
      bins[phaseIndex(s.phase[i], 16)]++;
      expect(s.beat[i]).toBeGreaterThanOrEqual(cfg.beatHz * (1 - cfg.beatVariation) - 1e-4);
      expect(s.beat[i]).toBeLessThanOrEqual(cfg.beatHz * (1 + cfg.beatVariation) + 1e-4);
    }
    for (const n of bins) expect(n).toBeGreaterThan(30); // ~62 expected per bin
    const distinct = new Set(Array.from(s.beat).map((v) => v.toFixed(3)));
    expect(distinct.size).toBeGreaterThan(500);
  });

  it('beats faster when swimming fast and never stops completely', () => {
    const s = createSwimState(2);
    s.beat[0] = s.beat[1] = 2;
    stepSwim(s, 0, 0.1, 0, 0, cfg);
    stepSwim(s, 1, 0.1, 1, 0, cfg);
    expect(s.phase[0]).toBeCloseTo(2 * cfg.idleBeat * 0.1, 6);
    expect(s.phase[1]).toBeCloseTo(0.2, 6);
  });

  it('does not advance with dt = 0 (paused / hidden tab) and clamps large steps', () => {
    const s = createSwimState(1);
    s.beat[0] = 2;
    s.phase[0] = 0.3;
    stepSwim(s, 0, 0, 1, 1, cfg);
    expect(s.phase[0]).toBeCloseTo(0.3, 6);
    expect(s.curl[0]).toBe(0);
    stepSwim(s, 0, 30, 1, 0, cfg); // e.g. returning from a long pause
    expect(s.phase[0]).toBeCloseTo(wrap01(0.3 + 2 * cfg.maxStep), 5);
  });

  it('smooths curl independently of frame rate', () => {
    const a = createSwimState(1);
    const b = createSwimState(1);
    for (let k = 0; k < 60; k++) stepSwim(a, 0, 1 / 60, 1, 1, cfg);
    for (let k = 0; k < 30; k++) stepSwim(b, 0, 1 / 30, 1, 1, cfg);
    expect(a.curl[0]).toBeCloseTo(b.curl[0], 5);
    expect(a.curl[0]).toBeGreaterThan(0.9);
    expect(a.curl[0]).toBeLessThanOrEqual(1);
  });

  it('wraps phases and maps them to valid frame indices', () => {
    expect(wrap01(1.25)).toBeCloseTo(0.25, 12);
    expect(wrap01(-0.25)).toBeCloseTo(0.75, 12);
    expect(phaseIndex(0, 16)).toBe(0);
    expect(phaseIndex(0.999999, 16)).toBe(15);
    expect(phaseIndex(1, 16)).toBe(0);
  });

  it('maps curl to variants with the straight frame in the middle', () => {
    expect(curlIndex(-1, 5)).toBe(0);
    expect(curlIndex(0, 5)).toBe(2);
    expect(curlIndex(1, 5)).toBe(4);
    expect(curlIndex(5, 5)).toBe(4);
    for (let c = 0; c < 5; c++) expect(curlIndex(curlForIndex(c, 5), 5)).toBe(c);
    expect(curlForIndex(0, 1)).toBe(0);
  });

  it('derives a signed, clamped turn signal from the heading change', () => {
    const a = 0.04;
    expect(turnSignal(1, 0, Math.cos(a), Math.sin(a), cfg.fullCurlTurn)).toBeCloseTo(
      Math.sin(a) / cfg.fullCurlTurn,
      9,
    );
    expect(turnSignal(1, 0, Math.cos(a), -Math.sin(a), cfg.fullCurlTurn)).toBeLessThan(0);
    expect(turnSignal(1, 0, 0, 1, cfg.fullCurlTurn)).toBe(1);
    expect(turnSignal(1, 0, 1, 0, cfg.fullCurlTurn)).toBe(0);
  });
});
