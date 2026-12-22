import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSimImport, extractImportSpecifiers } from '../../tools/import-boundaries.js';

/**
 * Architectural smoke test: the simulation must stay headless and deterministic
 * so it can run in tests, a Node benchmark and (later) a Web Worker.
 * ESLint enforces this too (local/sim-import-boundary); this test fails loudly
 * even if lint is skipped. Both share tools/import-boundaries.js.
 */
const ROOT = process.cwd();
const SIM_DIR = join(ROOT, 'src', 'sim');

function listTs(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return listTs(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

const FORBIDDEN_API = /\b(Math\.random|Date\.now|performance\.now|window\.|document\.)/;

describe('simulation boundary', () => {
  const files = listTs(SIM_DIR);

  it('has simulation source files to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files.map((f) => [relative(ROOT, f), f]))(
    '%s imports only from src/sim and src/config',
    (_name, file) => {
      const violations = extractImportSpecifiers(readFileSync(file, 'utf8'))
        .map((spec) => checkSimImport(file, spec, ROOT))
        .filter((reason) => reason !== null);
      expect(violations).toEqual([]);
    },
  );

  it.each(files.map((f) => [relative(ROOT, f), f]))(
    '%s uses no DOM or nondeterministic APIs',
    (_name, file) => {
      // Strip comments so documentation can mention forbidden APIs.
      const code = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(code).not.toMatch(FORBIDDEN_API);
    },
  );
});
