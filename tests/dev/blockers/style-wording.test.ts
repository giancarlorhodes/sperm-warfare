/**
 * Checkpoint B: visual state mapping and player wording (pure functions).
 * Durations and limits are checked against the live configuration.
 */
import { describe, expect, it } from 'vitest';
import { buildMatchConfig, MATCH_RULES, ROLES } from '../../../src/config';
import { RENDER } from '../../../src/config/render';
import { BLOCKER_VISUALS } from '../../../src/config/blockers-prototype';
import {
  anchorGapPx,
  cueRadiiPx,
  BODY_BLOCKER,
  BODY_GROWING,
  BODY_NONE,
  bodyKind,
  bracketAlpha,
  drawRadius,
  growthAlpha,
  holdFraction,
  lighten,
  morphFraction,
} from '../../../src/dev/blockers/role-style';
import { cardItems } from '../../../src/dev/blockers/panel';
import {
  holdNothingText,
  moveText,
  resumeText,
  secondsText,
  skippedText,
} from '../../../src/dev/blockers/wording';
import type { HoldFilter } from '../../../src/dev/blockers/player-hold';
import { createMatch } from '../../../src/sim';

const filter = (over: Partial<HoldFilter>): HoldFilter => ({
  ids: new Int32Array(0),
  selected: 0,
  racers: 0,
  transforming: 0,
  morphQueued: 0,
  holding: 0,
  holdQueued: 0,
  cooldown: 0,
  inactive: 0,
  holdLeftTicks: -1,
  cooldownLeftTicks: -1,
  ...over,
});

describe('Checkpoint B: role visual states', () => {
  it('Racers get no overlay; morphing and completed Blockers do', () => {
    const w = createMatch(buildMatchConfig('squad', 'scaled', { rules: MATCH_RULES }), 1);
    expect(bodyKind(w, 0)).toBe(BODY_NONE);
    w.roles.morphing[0] = 1; // local fixture copy only (never a live match)
    expect(bodyKind(w, 0)).toBe(BODY_GROWING);
    w.roles.morphing[0] = 0;
    w.roles.role[0] = 1;
    w.roles.body[0] = 1;
    expect(bodyKind(w, 0)).toBe(BODY_BLOCKER);
    w.alive[0] = 0;
    expect(bodyKind(w, 0)).toBe(BODY_NONE);
  });

  it('growth, hold and size mappings are bounded and monotonic', () => {
    expect(morphFraction(0, 30)).toBe(0);
    expect(morphFraction(15, 30)).toBe(0.5);
    expect(morphFraction(40, 30)).toBe(1);
    expect(growthAlpha(0)).toBeCloseTo(BLOCKER_VISUALS.growthAlphaBase);
    expect(growthAlpha(1)).toBeLessThanOrEqual(1);
    expect(holdFraction(150, 0, 150)).toBe(1);
    expect(holdFraction(150, 150, 150)).toBe(0);
    expect(anchorGapPx(1)).toBe(BLOCKER_VISUALS.anchorGapMaxPx);
    expect(anchorGapPx(0)).toBe(BLOCKER_VISUALS.anchorGapMinPx);
    // Nested cues stay outside each other: body < selection ring < anchor < brackets.
    const c = cueRadiiPx(8, 14, true, 0.5);
    expect(c.anchor).toBeGreaterThan(14);
    expect(c.bracket).toBeGreaterThan(c.anchor);
    expect(cueRadiiPx(8, 0, false, 0).bracket).toBeGreaterThan(8);
    expect(BLOCKER_VISUALS.bodyScale).toBe(RENDER.swimmer.visualScale);
    expect(bracketAlpha(10)).toBe(1);
    expect(bracketAlpha(100)).toBeLessThan(1);
    expect(bracketAlpha(1000)).toBeLessThan(bracketAlpha(100));
    // A completed Blocker draws at twice a Racer's size (physical ratio kept).
    const rR = 5;
    const rB = rR * ROLES.blocker.radiusScale;
    for (const s of Object.values(RENDER.presetDisplayScale)) {
      expect(drawRadius(rB, s) / drawRadius(rR, s)).toBe(ROLES.blocker.radiusScale);
    }
  });

  it('team tints come from both palettes; lighten stays in range', () => {
    for (const c of RENDER.teamColors) {
      const l = lighten(c, 0.45);
      for (const sh of [16, 8, 0])
        expect((l >> sh) & 0xff).toBeGreaterThanOrEqual((c >> sh) & 0xff);
      expect(l).toBeLessThanOrEqual(0xffffff);
    }
    expect(lighten(0x000000, 1)).toBe(0xffffff);
    expect(lighten(0x39e6ff, 0)).toBe(0x39e6ff);
  });
});

describe('Checkpoint B: wording', () => {
  it('first-use facts match the configuration (1 s Morph, 5 s Hold, 5 s cooldown, 30%)', () => {
    expect(ROLES.blocker.morphSeconds).toBe(1);
    expect(ROLES.hold.seconds).toBe(5);
    expect(ROLES.hold.cooldownSeconds).toBe(5);
    expect(ROLES.blocker.capFraction).toBe(0.3);
    const items = cardItems({
      morphSeconds: ROLES.blocker.morphSeconds,
      holdSeconds: ROLES.hold.seconds,
      cooldownSeconds: ROLES.hold.cooldownSeconds,
      capPercent: 30,
      minRacers: ROLES.blocker.minRacers,
      speedPercent: Math.round(ROLES.blocker.speedScale * 100),
    }).join(' ');
    expect(items).toMatch(/Only Racers can win/);
    expect(items).toMatch(/costs you a Racer/);
    expect(items).toMatch(/about 1 s/);
    expect(items).toMatch(/for 5 s/);
    expect(items).toMatch(/rest for 5 s/);
    expect(items).toMatch(/30%/);
    expect(items).toMatch(/not proven to help/);
    expect(items).not.toMatch(/slow(s|ed)? (down )?(enemies|Amber|opponents)/i);
  });

  it('H too early, already holding, cooldown', () => {
    expect(holdNothingText(filter({ racers: 8, transforming: 6 }), 30, 5)).toBe(
      'Nothing to Hold. Skipped: 8 Racers, 6 still transforming. Hold works only on finished Blockers — wait for the solid disc.',
    );
    expect(holdNothingText(filter({ morphQueued: 4 }), 30, 5)).toMatch(/press Space/);
    expect(skippedText(filter({ holding: 2, holdLeftTicks: 72 }), 30)).toBe(
      '2 already holding (2.4 s left)',
    );
    expect(skippedText(filter({ cooldown: 3, cooldownLeftTicks: 93 }), 30)).toBe(
      '3 recharging (ready in 3.1 s)',
    );
    expect(secondsText(-5, 30)).toBe('0.0 s');
  });

  it('Resume and Move explain what happens to Blockers', () => {
    expect(resumeText(4, false)).toMatch(/Blockers stay Blockers/);
    expect(moveText(6, 2, true, 5)).toBe(
      'Move queued for 6. 2 holding Blockers were released (Hold recharges for 5 s).',
    );
    expect(moveText(6, 0, false, 5)).toBe('Moving 6.');
  });
});
