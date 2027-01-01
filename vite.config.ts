import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { configDefaults, defineConfig } from 'vitest/config';

/** Short git hash when available (falls back before the first commit). */
function buildId(): string {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  try {
    const hash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return `${hash}-${stamp}`;
  } catch {
    return `nogit-${stamp}`;
  }
}

export default defineConfig(({ mode }) => ({
  // Relative asset paths so dist/ works from any static host or subfolder.
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  build: {
    target: 'es2022',
    // Production builds ship without source maps. `npm run build:debug`
    // (vite build --mode debug) emits them for debugging a built bundle.
    // The dev server always serves source maps regardless of this setting.
    sourcemap: mode === 'debug',
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Offline forms are local. Only run each form suite when its input exists.
    exclude: [
      ...configDefaults.exclude,
      ...Object.entries({
        archive: 'index.html',
        'playtest-04': 'Playtest-04-Blockers.html',
        'playtest-04b': 'Playtest-04B-Teleporting-Blockers.html',
        'quick-retest': 'Quick-Retest.html',
      })
        .filter(([, file]) => !existsSync('tests_user_acceptance/' + file))
        .map(([suite]) => 'tests/acceptance/' + suite + '.test.ts'),
    ],
    // Phase 1C.1A.2 added seeded full-race suites (populations.test.ts), so the
    // suite is CPU-bound across all workers and a 2-3 s test can exceed the 5 s
    // default under load. Correctness is unaffected; tests stay deterministic.
    testTimeout: 20_000,
  },
}));
