/**
 * Human Playtest 04 (Blockers prototype) offline form: pure logic only.
 * Same grade scale, filename and timestamp rules as Quick-Retest.html;
 * mechanical correctness (1-8) and usefulness (9-10) are scored separately.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Avg {
  avg: number | null;
  letter: string;
  graded: number;
}
interface Logic {
  summary(g: string[]): { mechanics: Avg & { ungraded: number; na: number }; usefulness: Avg };
  fileName(meta: Record<string, string>, date: Date, draft: boolean): string;
  localStamp(date: Date, offsetMinutes: number): string;
}

const html = readFileSync('tests_user_acceptance/Playtest-04-Blockers.html', 'utf8');
const src = /<script id="playtest04-logic">([\s\S]*?)<\/script>/.exec(html)![1];
const L = new Function(`${src}; return Playtest04Logic;`)() as Logic;

describe('Playtest 04 form', () => {
  it('has the ten A-F categories in order and the walkthrough URLs', () => {
    const labels = [...html.matchAll(/<label for="g(\d)">\d+\. ([^<]+)<\/label>/g)].map(
      (m) => m[2],
    );
    expect(labels).toEqual([
      'Selection',
      'Transformation clarity',
      'Identifying Blockers',
      'Hold',
      'Move / reposition',
      'Resume',
      'Feedback / HUD',
      'Responsiveness',
      'Defensive impact',
      'Fun',
    ]);
    expect(html).toContain('http://localhost:5173/?mode=match&amp;preset=squad&amp;blockers=1');
    expect(html).toContain('http://localhost:5173/?mode=match&amp;preset=tactical&amp;blockers=1');
    expect(html).toContain('id="playAgain"');
  });

  it('keeps mechanics and usefulness separate; ungraded and N/A never count', () => {
    const g = ['A', 'A', 'B', 'B', '', 'NA', 'C', 'A', 'F', 'D'];
    const s = L.summary(g);
    expect(s.mechanics.graded).toBe(6);
    expect(s.mechanics.ungraded).toBe(1);
    expect(s.mechanics.na).toBe(1);
    expect(s.mechanics.avg).toBeCloseTo((4 + 4 + 3 + 3 + 2 + 4) / 6);
    expect(s.usefulness.avg).toBe(0.5);
    expect(s.usefulness.letter).toBe('F'); // exact .50 tie goes down
    expect(L.summary(Array(10).fill('')).mechanics.avg).toBeNull();
  });

  it('exports timestamped filenames with milliseconds and the local time of day', () => {
    const d = new Date(Date.UTC(2026, 11, 31, 20, 5, 9, 42));
    expect(
      L.fileName(
        { checkpoint: '1C.1A.3-B', playtest: '04A', build: '2a49e23', population: '100' },
        d,
        false,
      ),
    ).toBe('2026-12-31T20-05-09-042Z_1C.1A.3-B_04A_2a49e23_100.html');
    expect(
      L.fileName({ checkpoint: '', playtest: '04A', build: 'x', population: '10' }, d, true),
    ).toBe('2026-12-31T20-05-09-042Z_unknown_04A_x_10_DRAFT.html');
    expect(L.localStamp(d, -360)).toBe('2026-12-31 14:05:09.042 UTC-06:00');
  });
});
