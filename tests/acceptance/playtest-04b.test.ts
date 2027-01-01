/**
 * Human Playtest 04B (B.1 teleporting Blockers) offline form: structure and
 * pure logic. Same grade scale, tie rule, filename and timestamp rules as the
 * 04A form; mechanics (1-14) and strategic usefulness (15-17) stay separate.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Avg {
  avg: number | null;
  letter: string;
  graded: number;
  ungraded: number;
  na: number;
}
interface Logic {
  MECHANICS: number;
  TOTAL: number;
  summary(g: string[]): { mechanics: Avg; usefulness: Avg };
  fileName(meta: Record<string, string>, date: Date, draft: boolean): string;
  localStamp(date: Date, offsetMinutes: number): string;
  missingMetadata(meta: Record<string, string>): string[];
}

const html = readFileSync('tests_user_acceptance/Playtest-04B-Teleporting-Blockers.html', 'utf8');
const src = /<script id="playtest04b-logic">([\s\S]*?)<\/script>/.exec(html)![1];
const L = new Function(`${src}; return Playtest04BLogic;`)() as Logic;

describe('Playtest 04B form', () => {
  it('has the 17 graded items in order, grouped 14 + 3', () => {
    const labels = [...html.matchAll(/<label for="g(\d+)">(\d+)\. ([^<]+)<\/label>/g)];
    expect(labels.map((m) => m[3].trim())).toEqual([
      'Racer selection',
      'Transformation clarity',
      'Identifying Ready Blockers',
      'Racer movement',
      'Racer Resume (A)',
      'HUD / feedback',
      'Responsiveness',
      'Q / Select Ready',
      'Targeting preview',
      'Placement accuracy',
      'Freeze clarity',
      'Multi-capture',
      'Thaw',
      'Field expiration',
      'Defensive impact',
      'Fun',
      'Fairness',
    ]);
    expect(labels.map((m) => Number(m[1]))).toEqual([...Array(17).keys()]);
    expect(L.MECHANICS).toBe(14);
    expect(L.TOTAL).toBe(17);
    expect(html).not.toMatch(/<label for="g\d+">\d+\. Hold/);
  });

  it('nothing graded is preselected; grade selects start empty', () => {
    for (const m of html.matchAll(/<select id="g\d+" data-grade="\d+">([\s\S]*?)<\/select>/g)) {
      expect(m[1].trim()).toBe('');
    }
    // No question, checklist or outcome answer is preselected either.
    const selects = [...html.matchAll(/<select id="(\w+)"[^>]*>([\s\S]*?)<\/select>/g)];
    const preset = selects.filter((m) => /selected/.test(m[2])).map((m) => m[1]);
    expect(preset.sort()).toEqual(['mode', 'population', 'sourceState', 'speed']);
  });

  it('has the three new questions with Yes/No/Unsure/Not tested and comments', () => {
    for (const [id, text] of [
      ['qAccidental', 'accidentally move Racers while trying to deploy another Blocker'],
      ['qTissue', 'freezing enemy swimmers through tissue feel fair and understandable'],
      ['qEgg', 'egg exclusion zone prevent reasonable defensive placement'],
    ]) {
      expect(html).toContain(text);
      const sel = new RegExp(`<select id="${id}" data-meta="${id}">([\\s\\S]*?)</select>`).exec(
        html,
      )![1];
      expect([...sel.matchAll(/value="(\w*)"/g)].map((m) => m[1])).toEqual([
        '',
        'yes',
        'no',
        'unsure',
        'nottested',
      ]);
      expect(html).toContain(`id="${id}Note" data-note="${id}Note"`);
    }
  });

  it('has the rule checklist, outcomes, tuning and the walkthrough URL', () => {
    for (const id of [
      'ckOneUse',
      'ckInvalidFree',
      'ckNoFriendly',
      'ckNoRepeat',
      'ckNoExtend',
      'ckSpentNoScore',
      'ckPaused',
      'ckRestart',
      'ckExhausted',
      'resultBaseline',
      'resultAbility',
      'tuneRadius',
      'tuneFreeze',
      'tuneLifetime',
      'playAgain',
      'decision',
    ]) {
      expect(html, id).toContain(`id="${id}"`);
    }
    expect(html).toContain(
      'http://localhost:5173/?mode=match&amp;preset=squad&amp;seed=20261221&amp;speed=0.5&amp;blockers=2',
    );
    expect(html).toMatch(/3 Blockers per match/);
    expect(html).toMatch(/several short rounds/);
    // Standalone: no network, telemetry or external assets.
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|https?:\/\/(?!localhost)/);
    expect(html).not.toContain('local-reviews.js');
  });

  it('keeps mechanics and usefulness separate; ungraded and N/A never count', () => {
    const g = Array(17).fill('');
    g[0] = 'A';
    g[1] = 'B';
    g[2] = 'NA';
    g[13] = 'C';
    g[14] = 'F';
    g[15] = 'D';
    g[16] = 'NA';
    const s = L.summary(g);
    expect(s.mechanics.graded).toBe(3);
    expect(s.mechanics.na).toBe(1);
    expect(s.mechanics.ungraded).toBe(10);
    expect(s.mechanics.avg).toBeCloseTo(3);
    expect(s.usefulness.graded).toBe(2);
    expect(s.usefulness.na).toBe(1);
    expect(s.usefulness.avg).toBe(0.5);
    expect(s.usefulness.letter).toBe('F'); // exact .50 tie goes down
    expect(L.summary(Array(17).fill('')).mechanics.avg).toBeNull();
    expect(L.summary(Array(17).fill('NA')).usefulness.avg).toBeNull();
  });

  it('exports unique millisecond filenames for drafts and completed reviews', () => {
    const meta = { checkpoint: '1C.1A.3-B.1', playtest: '04B', build: '2a49e23', population: '10' };
    const d = new Date(Date.UTC(2027, 0, 2, 20, 5, 9, 42));
    expect(L.fileName(meta, d, false)).toBe(
      '2027-01-02T20-05-09-042Z_1C.1A.3-B.1_04B_2a49e23_10.html',
    );
    expect(L.fileName(meta, d, true)).toBe(
      '2027-01-02T20-05-09-042Z_1C.1A.3-B.1_04B_2a49e23_10_DRAFT.html',
    );
    const d2 = new Date(d.getTime() + 1);
    expect(L.fileName(meta, d2, false)).not.toBe(L.fileName(meta, d, false));
    expect(L.fileName({ ...meta, build: '../<x>' }, d, false)).toContain('_x_');
    expect(L.fileName({}, d, false)).toBe(
      '2027-01-02T20-05-09-042Z_unknown_unknown_unknown_unknown.html',
    );
    expect(L.localStamp(d, -360)).toBe('2027-01-02 14:05:09.042 UTC-06:00');
  });

  it('missing core metadata is reported (optional fields never are)', () => {
    expect(L.missingMetadata({})).toEqual([
      'Playtest ID',
      'Build',
      'Population',
      'Playback speed',
      'Game mode',
    ]);
    expect(
      L.missingMetadata({
        playtest: '04B',
        build: 'x',
        population: 'unknown',
        speed: '0.5',
        mode: 'match',
      }),
    ).toEqual([]);
  });

  it('saved copies escape user text (values become attributes / textContent)', () => {
    expect(html).toContain("el.setAttribute('value', v)");
    expect(html).toContain('el.textContent = v');
    expect(html).not.toMatch(/innerHTML\s*=/);
  });
});
