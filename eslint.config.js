// @ts-check
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { checkSimImport, isSimFile } from './tools/import-boundaries.js';

/** Project root = the folder containing this config, independent of where ESLint is run. */
const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));

/**
 * Local rule: resolves every import in src/sim and allows only src/sim and src/config.
 * See tools/import-boundaries.js for the shared logic and tests/tools for regression tests.
 * @type {import('eslint').Rule.RuleModule}
 */
const simImportBoundary = {
  meta: {
    type: 'problem',
    docs: { description: 'Restrict src/sim imports to src/sim and src/config.' },
    schema: [],
    messages: {
      forbidden: '{{reason}}',
      unresolvable: 'src/sim imports must use a string literal so the boundary can be checked.',
    },
  },
  create(context) {
    const filename = context.filename;
    if (!isSimFile(filename, ROOT_DIR)) return {};

    /** @param {import('estree').Node | null | undefined} source */
    const check = (source) => {
      if (!source) return;
      if (source.type !== 'Literal' || typeof source.value !== 'string') {
        context.report({ node: source, messageId: 'unresolvable' });
        return;
      }
      const reason = checkSimImport(filename, source.value, ROOT_DIR);
      if (reason) context.report({ node: source, messageId: 'forbidden', data: { reason } });
    };

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      CallExpression: (node) => {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
          check(/** @type {import('estree').Node | undefined} */ (node.arguments[0]));
        }
      },
    };
  },
};

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    // The simulation must stay pure: deterministic, headless, worker-ready.
    files: ['src/sim/**/*.ts'],
    plugins: { local: { rules: { 'sim-import-boundary': simImportBoundary } } },
    rules: {
      'local/sim-import-boundary': 'error',
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded RNG in src/sim/rng.ts.' },
        { object: 'Date', property: 'now', message: 'Simulation time comes from ticks.' },
        { object: 'performance', property: 'now', message: 'Simulation time comes from ticks.' },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'No DOM access in src/sim.' },
        { name: 'document', message: 'No DOM access in src/sim.' },
      ],
    },
  },
  prettier,
);
