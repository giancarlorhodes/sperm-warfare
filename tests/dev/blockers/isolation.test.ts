/** Only B.1 can be opted into by a Pages build. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  blockersFlag,
  stripBlockersParam,
  withBlockersParam,
} from '../../../src/dev/blockers/flag';
import { parseUrlOptions } from '../../../src/config/url';
import { keyAction, plainShortcutAllowed, type KeyInput } from '../../../src/app/keys';

describe('Checkpoint B: strict activation flag', () => {
  it('active only with exactly one blockers=1 in match mode', () => {
    expect(blockersFlag('?mode=match&blockers=1', 'match').active).toBe(true);
    expect(blockersFlag('?blockers=1&mode=match&preset=squad', 'match').active).toBe(true);
    for (const s of [
      '?mode=match',
      '?mode=match&blockers=true',
      '?mode=match&blockers=01',
      '?mode=match&blockers=',
      '?mode=match&blockers',
      '?mode=match&blockers=1&blockers=1',
      '?mode=match&Blockers=1',
    ]) {
      expect(blockersFlag(s, 'match').active, s).toBe(false);
    }
    expect(blockersFlag('?blockers=1', 'simulation').active).toBe(false);
    expect(blockersFlag('?blockers=1', 'simulation').reason).toMatch(/mode=match/);
    expect(blockersFlag('?mode=match', 'match').reason).toBeNull();
  });

  it('URL: stripped before parsing in development, kept by syncUrl, ignored by the parser otherwise', () => {
    expect(stripBlockersParam('?mode=match&blockers=1&preset=squad')).toBe(
      '?mode=match&preset=squad',
    );
    expect(stripBlockersParam('?blockers=1')).toBe('');
    expect(stripBlockersParam('?mode=match')).toBe('?mode=match');
    expect(withBlockersParam('?mode=match&preset=squad')).toBe(
      '?mode=match&preset=squad&blockers=1',
    );
    // Production path: the parameter is an unknown key (warned, ignored); options unchanged.
    const prod = parseUrlOptions('?mode=match&preset=squad&blockers=1');
    const plain = parseUrlOptions('?mode=match&preset=squad');
    expect(prod.options).toEqual(plain.options);
    expect(prod.warnings.join(' ')).toMatch(/blockers/);
  });
});

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

describe('Checkpoint B: legacy isolation and Pages opt-in', () => {
  it('no file outside src/dev imports src/dev/blockers statically', () => {
    for (const f of sourceFiles('src')) {
      if (f.replace(/\\/g, '/').startsWith('src/dev/')) continue;
      const code = readFileSync(f, 'utf8');
      const staticImport =
        /(?:^|\n)\s*import\s+(?!type\b)[^;]*from\s+['"][^'"]*dev\/blockers[^'"]*['"]/;
      expect(staticImport.test(code), f).toBe(false);
    }
  });

  it('main.ts guards both dynamic imports and keeps legacy development-only', () => {
    const code = readFileSync('src/main.ts', 'utf8');
    const dynamics = [...code.matchAll(/import\(\s*'([^']*dev\/blockers[^']*)'\s*\)/g)];
    // Checkpoint B.1 adds exactly one more guarded import (the B.1 prototype).
    expect(dynamics.map((m) => m[1]).sort()).toEqual([
      './dev/blockers/b1/prototype',
      './dev/blockers/flag',
      './dev/blockers/prototype',
    ]);
    expect(code).toMatch(
      /if \(allowTeleport && isMatch && prototypeFlag\?\.variant === 'b1'\) \{\s*const \{ createB1Prototype \} = await import\('\.\/dev\/blockers\/b1\/prototype'\)/,
    );
    expect(code).toContain(
      "const allowTeleport = import.meta.env.DEV || import.meta.env.VITE_TELEPORT_BLOCKERS === '1'",
    );
    expect(code).toMatch(/allowTeleport \? await import\('\.\/dev\/blockers\/flag'\)/);
    expect(code).toMatch(
      /if \(import\.meta\.env\.DEV && isMatch && blockersFlag\?\.active\) \{\s*const \{ createBlockersPrototype \} = await import\('\.\/dev\/blockers\/prototype'\)/,
    );
    // The simulation never depends on the prototype.
    for (const f of sourceFiles('src/sim')) {
      expect(readFileSync(f, 'utf8').includes('dev/blockers'), f).toBe(false);
    }
  });
});

const key = (code: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  key: code.replace('Key', '').toLowerCase(),
  code,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

describe('Checkpoint B: B / H key guards', () => {
  it('plainShortcutAllowed applies the same guards as the letter shortcuts', () => {
    expect(plainShortcutAllowed(key('KeyB'))).toBe(true);
    expect(plainShortcutAllowed(key('KeyH'))).toBe(true);
    expect(plainShortcutAllowed(key('KeyB', { repeat: true }))).toBe(false);
    expect(plainShortcutAllowed(key('KeyB', { ctrlKey: true }))).toBe(false);
    expect(plainShortcutAllowed(key('KeyB', { metaKey: true }))).toBe(false);
    expect(plainShortcutAllowed(key('KeyB', { altKey: true }))).toBe(false);
    expect(plainShortcutAllowed(key('KeyB', { isComposing: true }))).toBe(false);
    expect(plainShortcutAllowed(key('KeyB', { targetTag: 'INPUT' }))).toBe(false);
    expect(plainShortcutAllowed(key('KeyB', { targetEditable: true }))).toBe(false);
    // Same verdict as keyAction for an existing letter shortcut.
    for (const extra of [{}, { repeat: true }, { ctrlKey: true }, { targetTag: 'TEXTAREA' }]) {
      expect(plainShortcutAllowed(key('KeyR', extra))).toBe(keyAction(key('KeyR', extra)) !== null);
    }
  });

  it('outside the prototype B and H still map to nothing (H stays reserved)', () => {
    expect(keyAction(key('KeyB'), 'match')).toBeNull();
    expect(keyAction(key('KeyH'), 'match')).toBeNull();
  });
});
