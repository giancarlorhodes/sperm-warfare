/**
 * Quick-Retest.html pure logic (Phase 1C.1A.2). The form keeps all scoring and
 * filename logic in <script id="retest-logic">; this test evaluates only that
 * script (no DOM, no new dependency).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Summary {
  experience: { avg: number | null; letter: string; graded: number; ungraded: number; na: number };
  selection: string | null;
  tactical: { avg: number | null; letter: string; graded: number };
}
interface Logic {
  grade(v: string): number | null;
  average(v: string[]): { avg: number | null; graded: number };
  letter(avg: number | null): string;
  summary(grades: string[]): Summary;
  sanitizePart(s: unknown): string;
  utcStamp(d: Date): string;
  localStamp(d: Date, offsetMinutes: number): string;
  fileName(meta: Record<string, string>, d: Date, draft: boolean): string;
  missingMetadata(meta: Record<string, string>): string[];
}

const html = readFileSync('tests_user_acceptance/Quick-Retest.html', 'utf8');
const src = /<script id="retest-logic">([\s\S]*?)<\/script>/.exec(html)![1];
const L = new Function(`${src}\nreturn RetestLogic;`)() as Logic;
/** The page text with whitespace collapsed (Prettier wraps long lines). */
const flat = html.replace(/\s+/g, ' ');

describe('Quick-Retest scoring', () => {
  it('maps A-F to 4-0; Ungraded and N/A are not scores', () => {
    expect(['A', 'B', 'C', 'D', 'F'].map(L.grade)).toEqual([4, 3, 2, 1, 0]);
    expect(L.grade('')).toBeNull();
    expect(L.grade('NA')).toBeNull();
    expect(L.grade('toString')).toBeNull();
  });

  it('established rounding: nearest letter, exact .50 ties down', () => {
    expect(L.letter(4)).toBe('A');
    expect(L.letter(3.87)).toBe('A');
    expect(L.letter(2.57)).toBe('B');
    expect(L.letter(2.5)).toBe('C');
    expect(L.letter(2)).toBe('C');
    expect(L.letter(1.43)).toBe('D');
    expect(L.letter(0)).toBe('F');
    expect(L.letter(null)).toBe('');
  });

  it('reproduces the historical scores from their raw grades', () => {
    // Playtest 01: D C A C F F D; 02A: A A A A D D F; 02B: A A A C F F F.
    const pt01 = L.summary(['D', 'C', 'A', 'C', 'F', 'F', 'D', 'A']);
    expect(pt01.experience.avg!.toFixed(2)).toBe('1.43');
    expect(pt01.experience.letter).toBe('D');
    expect(pt01.tactical.avg!.toFixed(2)).toBe('0.33');
    const a = L.summary(['A', 'A', 'A', 'A', 'D', 'D', 'F', 'D']);
    expect(a.experience.avg!.toFixed(2)).toBe('2.57');
    expect(a.experience.letter).toBe('B');
    expect(a.selection).toBe('D');
    expect(a.tactical.avg!.toFixed(2)).toBe('0.67');
    const b = L.summary(['A', 'A', 'A', 'C', 'F', 'F', 'F', 'D']);
    expect(b.experience.avg!.toFixed(2)).toBe('2.00');
    expect(b.experience.letter).toBe('C');
    expect(b.tactical.avg).toBe(0);
    expect(b.tactical.graded).toBe(3);
  });

  it('ungraded and N/A answers are excluded, never counted as failures', () => {
    const s = L.summary(['A', '', 'NA', 'B', '', '', 'NA', '']);
    expect(s.experience.avg).toBe(3.5);
    expect(s.experience.letter).toBe('B'); // 3.50 tie goes down
    expect(s.experience.graded).toBe(2);
    expect(s.experience.ungraded).toBe(3);
    expect(s.experience.na).toBe(2);
    expect(s.selection).toBeNull();
    expect(s.tactical).toEqual({ avg: null, letter: '', graded: 0 });
    const empty = L.summary(Array(8).fill(''));
    expect(empty.experience.avg).toBeNull();
    expect(empty.experience.ungraded).toBe(7);
  });

  it('Selection is separate from the experience average; TE uses Agency, Strategy, Replay only', () => {
    const s = L.summary(['C', 'C', 'C', 'C', 'A', 'B', '', 'F']);
    expect(s.experience.avg).toBeCloseTo((2 * 4 + 4 + 3) / 6, 12);
    expect(s.selection).toBe('F');
    expect(s.tactical.avg).toBe(3.5);
    expect(s.tactical.graded).toBe(2);
  });
});

describe('Quick-Retest filenames and timestamps', () => {
  const d = new Date(Date.UTC(2026, 11, 29, 14, 36, 27, 425));
  it('UTC filename stamp with milliseconds', () => {
    expect(L.utcStamp(d)).toBe('2026-12-29T14-36-27-425Z');
  });
  it('local time with the UTC offset', () => {
    expect(L.localStamp(d, -360)).toBe('2026-12-29 08:36:27.425 UTC-06:00');
    expect(L.localStamp(d, 330)).toBe('2026-12-29 20:06:27.425 UTC+05:30');
    expect(L.localStamp(d, 0)).toBe('2026-12-29 14:36:27.425 UTC+00:00');
  });
  it('{UTC}_{checkpoint}_{playtest}_{build}_{population}[_DRAFT].html from the supplied values', () => {
    const meta = { checkpoint: '1C.1-A.3', playtest: '03A', build: 'f522d1a', population: '100' };
    expect(L.fileName(meta, d, false)).toBe(
      '2026-12-29T14-36-27-425Z_1C.1-A.3_03A_f522d1a_100.html',
    );
    expect(L.fileName(meta, d, true)).toBe(
      '2026-12-29T14-36-27-425Z_1C.1-A.3_03A_f522d1a_100_DRAFT.html',
    );
    expect(L.fileName({}, d, false)).toBe(
      '2026-12-29T14-36-27-425Z_unknown_unknown_unknown_unknown.html',
    );
  });
  it('repeated saves get unique names (millisecond stamp)', () => {
    const m = { checkpoint: 'x', playtest: 'y', build: 'z', population: '10' };
    expect(L.fileName(m, d, false)).not.toBe(L.fileName(m, new Date(d.getTime() + 1), false));
  });
  it('sanitises parts for Windows', () => {
    expect(L.sanitizePart('a/b\\c:d*e?f"g<h>i|j')).toBe('abcdefghij');
    expect(L.sanitizePart('  03 A  ')).toBe('03A');
    expect(L.sanitizePart('..x..')).toBe('x');
    expect(L.sanitizePart('CON')).toBe('_CON');
    expect(L.sanitizePart('lpt1')).toBe('_lpt1');
    expect(L.sanitizePart('é<script>')).toBe('script');
    expect(L.sanitizePart('')).toBe('unknown');
    expect(L.sanitizePart(null)).toBe('unknown');
    expect(L.sanitizePart('x'.repeat(40))).toHaveLength(24);
  });
});

describe('Quick-Retest metadata warnings', () => {
  it('lists empty core metadata; "Unknown / not recorded" counts as answered', () => {
    expect(L.missingMetadata({})).toEqual([
      'Playtest ID',
      'Build',
      'Population',
      'Playback speed',
      'Game mode',
    ]);
    expect(
      L.missingMetadata({
        playtest: '03A',
        build: ' ',
        population: 'unknown',
        speed: '0.25',
        mode: 'match',
      }),
    ).toEqual(['Build']);
  });
});

describe('Quick-Retest form structure', () => {
  it('has the brief wording, exact dropdowns and no prefilled guesses', () => {
    for (const q of [
      'Did you understand why you won or lost?',
      'Could you easily follow the action?',
      'Did the game respond when you gave orders?',
      'Did you have enough time to make decisions?',
      'Did your decisions change what happened?',
      'Did you have more than one useful way to play?',
      'Did you want to play another match?',
      'Could you clearly see the selection box and your selected swimmers?',
      'What did you enjoy?',
      'What frustrated you?',
      'What would you change next?',
      'Play a few matches. Grade your experience honestly. Leave anything you did not test ungraded.',
    ])
      expect(flat).toContain(q);
    for (const p of ['10 — Squad', '100 — Tactical', '200 — Skirmish', '500 — Battle'])
      expect(html).toContain(p);
    for (const s of ['0.25×', '0.5×', '1×', '2×']) expect(html).toContain(`>${s}<`);
    expect(html).not.toMatch(/Baseline|Tactic 1|Tactic 2/);
    expect(html).not.toMatch(/<input[^>]*\svalue=/); // nothing prefilled
    expect(html).not.toMatch(/<option[^>]*\sselected/);
  });
  it('is self-contained: no external URLs', () => {
    expect(html).not.toMatch(/(src|href)=["']?(https?:)?\/\//);
    expect(html).not.toMatch(/@import|fetch\(|XMLHttpRequest/);
  });
});
