import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import {
  checkSimImport,
  extractImportSpecifiers,
  isSimFile,
} from '../../tools/import-boundaries.js';

const ROOT = process.cwd();
const simFile = (rel: string) => path.join(ROOT, 'src', 'sim', rel);

describe('checkSimImport', () => {
  it.each([
    ['world.ts', './rng'],
    ['world.ts', './roles/racer'],
    ['world.ts', '../config/arena'],
    ['roles/racer.ts', '../../config/balance'],
    ['roles/racer.ts', '../world'],
    ['world.ts', '/src/config/arena'],
    ['world.ts', './rng.ts'],
  ])('allows %s -> %s', (from, spec) => {
    expect(checkSimImport(simFile(from), spec, ROOT)).toBeNull();
  });

  it.each([
    ['world.ts', '../main'], // the case Codex found passing lint
    ['world.ts', '../render/renderer'],
    ['world.ts', '../ui/hud'],
    ['world.ts', '../input/selection'],
    ['world.ts', '../ai/opponent'],
    ['world.ts', '../loop/clock'],
    ['roles/racer.ts', '../../main'],
    ['roles/racer.ts', '../../render/renderer'],
    ['world.ts', '../../src/render/x'],
    ['world.ts', '../config/../main'], // normalises outside the allowed dirs
    ['world.ts', '../../tests/x'],
    ['world.ts', '../../tools/import-boundaries.js'],
    ['world.ts', '../sim-evil/x'], // sibling whose name starts with "sim"
    ['world.ts', '../config-evil/x'],
    ['world.ts', '/src/main'],
    ['world.ts', 'pixi.js'],
    ['world.ts', '@pixi/core'],
    ['world.ts', 'node:fs'],
  ])('rejects %s -> %s', (from, spec) => {
    expect(checkSimImport(simFile(from), spec, ROOT)).toMatch(/src\/sim/);
  });
});

describe('isSimFile', () => {
  it('recognises nested sim files and rejects lookalike siblings', () => {
    expect(isSimFile(simFile('rng.ts'), ROOT)).toBe(true);
    expect(isSimFile(simFile('roles/deep/x.ts'), ROOT)).toBe(true);
    expect(isSimFile(path.join(ROOT, 'src', 'sim-evil', 'x.ts'), ROOT)).toBe(false);
    expect(isSimFile(path.join(ROOT, 'src', 'main.ts'), ROOT)).toBe(false);
  });
});

describe('extractImportSpecifiers', () => {
  it('finds every import form', () => {
    const src = [
      "import a from './a';",
      "import { b, c } from './bc';",
      "import * as ns from './ns';",
      "import type { T } from './types';",
      "import './side-effect';",
      "export * from './reexport-all';",
      "export { d } from './reexport-named';",
      "const lazy = import('./dynamic');",
      'import {',
      '  e,',
      '  f,',
      "} from './multiline';",
    ].join('\n');
    expect(extractImportSpecifiers(src).sort()).toEqual(
      [
        './a',
        './bc',
        './ns',
        './types',
        './side-effect',
        './reexport-all',
        './reexport-named',
        './dynamic',
        './multiline',
      ].sort(),
    );
  });

  it('ignores comments and non-import strings', () => {
    const src = [
      "// import '../main';",
      "/* import x from '../render/x'; */",
      "export const url = 'https://example.com'; // trailing comment",
      "const s = 'not an import';",
    ].join('\n');
    expect(extractImportSpecifiers(src)).toEqual([]);
  });
});

describe('ESLint sim-import-boundary rule (integration)', () => {
  const eslint = new ESLint({ cwd: ROOT });
  const lint = async (code: string, rel = 'probe.ts') => {
    const [result] = await eslint.lintText(code, { filePath: simFile(rel) });
    return result.messages.filter((m) => m.ruleId === 'local/sim-import-boundary');
  };

  it('reports prohibited imports, including the reviewed ../main case', async () => {
    expect(await lint("import '../main';\n")).toHaveLength(1);
    expect(await lint("export * from '../render/renderer';\n")).toHaveLength(1);
    expect(await lint("export const m = import('../ui/hud');\n")).toHaveLength(1);
    expect(await lint("import '../../main';\n", 'roles/probe.ts')).toHaveLength(1);
  });

  it('reports dynamic imports that cannot be resolved statically', async () => {
    expect(await lint('export const m = (p: string) => import(p);\n')).toHaveLength(1);
  });

  it('allows imports from src/sim and src/config', async () => {
    const code =
      "import { ARENA } from '../config/arena';\nimport { createRng } from './rng';\nexport { ARENA, createRng };\n";
    expect(await lint(code)).toEqual([]);
    expect(await lint("export * from '../../config/arena';\n", 'roles/probe.ts')).toEqual([]);
  });

  it('does not apply to files outside src/sim', async () => {
    const [result] = await eslint.lintText("import './render/renderer';\n", {
      filePath: path.join(ROOT, 'src', 'main.ts'),
    });
    expect(result.messages.filter((m) => m.ruleId === 'local/sim-import-boundary')).toEqual([]);
  });
});
