/**
 * Checkpoint B.1: strict variant activation, isolation of the opt-in
 * simulation extension, the normal-match Resume fix, and player wording.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockersFlag, prototypeFlag, withBlockersParam } from '../../../../src/dev/blockers/flag';
import {
  aimingText,
  B1_TEXT,
  morphRecordText,
  noReadyText,
  targetReasonText,
} from '../../../../src/dev/blockers/b1/b1-wording';
import { TARGET_EGG, TARGET_OUTSIDE, TARGET_TISSUE } from '../../../../src/sim/ext/freeze-field';
import type { MorphRecord } from '../../../../src/dev/blockers/order-tracker';

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? sourceFiles(p) : p.endsWith('.ts') ? [p] : [];
  });

describe('B.1 strict variant flag', () => {
  it('blockers=1 → legacy, blockers=2 → b1, only in match mode, exactly once', () => {
    expect(prototypeFlag('?mode=match&blockers=1', 'match').variant).toBe('legacy');
    expect(prototypeFlag('?mode=match&blockers=2', 'match').variant).toBe('b1');
    for (const bad of ['3', 'true', '', '02', ' 2', '2 ']) {
      const f = prototypeFlag(`?mode=match&blockers=${encodeURIComponent(bad)}`, 'match');
      expect(f.variant, bad).toBeNull();
      expect(f.reason).toMatch(/blockers=1|blockers=2/);
    }
    expect(prototypeFlag('?mode=match&blockers=2&blockers=2', 'match').variant).toBeNull();
    expect(prototypeFlag('?blockers=2', 'sim').variant).toBeNull();
    expect(prototypeFlag('?mode=match', 'match')).toEqual({ variant: null, reason: null });
  });

  it('the legacy flag keeps its semantics: blockers=2 never activates the legacy prototype', () => {
    expect(blockersFlag('?mode=match&blockers=1', 'match').active).toBe(true);
    expect(blockersFlag('?mode=match&blockers=2', 'match').active).toBe(false);
  });

  it('syncUrl keeps the active variant value', () => {
    expect(withBlockersParam('?mode=match&preset=squad', '2')).toBe(
      '?mode=match&preset=squad&blockers=2',
    );
    expect(withBlockersParam('?mode=match')).toBe('?mode=match&blockers=1');
    expect(withBlockersParam('', '2')).toBe('?blockers=2');
  });
});

describe('B.1 isolation', () => {
  it('only the B.1 prototype (and tests) import the simulation extension', () => {
    const importers = [...sourceFiles('src')].filter((f) =>
      /from '[^']*sim\/ext\//.test(readFileSync(f, 'utf8').replace(/\\/g, '/')),
    );
    for (const f of importers) {
      expect(f.replace(/\\/g, '/'), f).toMatch(/^src\/(dev\/blockers\/b1\/|sim\/ext\/)/);
    }
    expect(readFileSync('src/sim/index.ts', 'utf8')).not.toMatch(/ext\//);
    const stepSrc = readFileSync('src/sim/step.ts', 'utf8');
    expect(stepSrc).not.toMatch(/from '\.\/ext/);
    // main.ts reaches B.1 only through the opt-in dynamic import (type-only otherwise).
    const main = readFileSync('src/main.ts', 'utf8');
    for (const m of main.matchAll(/^import (.*) from '(\.\/dev\/[^']*)';$/gm)) {
      expect(m[1].startsWith('type '), m[0]).toBe(true);
    }
    expect(main).not.toMatch(/sim\/ext/);
  });

  it('normal-match Resume: controller.resume() never sits inside an optional call', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).not.toMatch(/\?\.noteResume\(\s*controller\.resume\(\)/);
    expect(main).toMatch(
      /const resumeCmd = controller\.resume\(\);\s*proto\?\.noteResume\(resumeCmd\);/,
    );
  });

  it('the step extension is a third optional argument, absent in normal matches', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/step\(world, applied, b1\?\.stepExtension\)/);
    expect(main).toMatch(/let b1: B1Prototype \| null = null;/);
  });
});

describe('B.1 wording', () => {
  it('the EXHAUSTED message is exact', () => {
    expect(B1_TEXT.exhausted).toBe(
      'No Ready Blockers remaining. Press Esc to return to Racer controls.',
    );
  });

  it('target reasons say nothing is spent', () => {
    expect(targetReasonText(TARGET_EGG, 365)).toMatch(/365.*Nothing spent/);
    expect(targetReasonText(TARGET_TISSUE, 365)).toMatch(/open water.*Nothing spent/);
    expect(targetReasonText(TARGET_OUTSIDE, 365)).toMatch(/Outside.*Nothing spent/);
  });

  it('Morph timing is approximate (no maximum duration claimed, C5)', () => {
    expect(noReadyText(2, 1)).toMatch(/about 1 s when not crowded/);
    expect(aimingText(2, 7)).toMatch(/one Blocker per click/);
    const rec = {
      kind: 'morph',
      command: { seq: 4 },
      phase: 'confirmed',
      confirmed: { requested: 10, accepted: 3, capacity: 7, keepOut: 0, already: 0 },
      attributed: true,
      pending: 0,
      completed: 2,
      rolledBack: 1,
    } as unknown as MorphRecord;
    const t = morphRecordText(rec, false, 30);
    expect(t).toMatch(/3 of 10 started transforming/);
    expect(t).toMatch(/7 rejected: Blocker limit \(30%/);
    expect(t).toMatch(/2 Ready/);
    expect(t).toMatch(/capacity returned/);
    expect(t).not.toMatch(/within|at most|maximum/i);
  });
});
