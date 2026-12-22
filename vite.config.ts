import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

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
  },
}));
