/**
 * Playtest archive integrity (Phase 1C.1A.2): index.html's static links work on a
 * clean clone, and local-only submissions stay optional.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = 'tests_user_acceptance';
const index = readFileSync(`${dir}/index.html`, 'utf8');
const tracked = new Set(
  execFileSync('git', ['ls-files', dir], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map((p) => p.slice(dir.length + 1)),
);

describe('playtest archive index', () => {
  it('every static link is relative and points to a tracked file', () => {
    const links = [...index.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThanOrEqual(4);
    for (const l of links) {
      expect(l).not.toMatch(/^[a-z]+:|^\/|\.\./i);
      expect(tracked, l).toContain(decodeURI(l));
    }
  });

  it('local submissions load only through the optional local-reviews.js script', () => {
    const scripts = [...index.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    expect(scripts).toEqual(['local-reviews.js']);
    expect(tracked.has('local-reviews.js')).toBe(false);
    expect(index).toContain('No local submissions on this computer.');
    // Local rows are rendered as text, never parsed as HTML.
    expect(index).not.toMatch(/innerHTML/);
  });

  it('local-reviews.js is git-ignored', () => {
    const out = execFileSync('git', ['check-ignore', `${dir}/local-reviews.js`], {
      encoding: 'utf8',
    });
    expect(out.trim()).toBe(`${dir}/local-reviews.js`);
  });

  it('the public Playtest 01 row keeps its recorded results', () => {
    const row = /<tr>\s*<td>01<\/td>([\s\S]*?)<\/tr>/.exec(index)![1];
    for (const v of [
      '26 Dec 2026',
      '62d684a',
      'not recorded',
      '1.43 D',
      '0.33 / 4',
      'Fix and retest A',
    ])
      expect(row).toContain(v);
  });
});
