// @ts-check
/**
 * Simulation import boundary: the single source of truth used by both the
 * ESLint rule (eslint.config.js) and the architecture tests.
 *
 * Rule: files in src/sim/ may import only from src/sim/ and src/config/.
 * Specifiers are *resolved* to absolute paths before checking, so relative
 * paths such as '../main' or '../config/../main' cannot slip through the way
 * they can with glob-pattern rules.
 *
 * Plain ESM JavaScript (type-checked via JSDoc) so eslint.config.js can load
 * it without a TypeScript loader and without extra dependencies.
 */
import path from 'node:path';

/** Directories (relative to the project root) that simulation code may import from. */
export const SIM_ALLOWED_DIRS = ['src/sim', 'src/config'];

/**
 * True if `target` is `dir` itself or anywhere inside it. Uses path.relative,
 * so a sibling like `src/sim-evil` is NOT inside `src/sim`.
 * @param {string} target absolute path
 * @param {string} dir absolute path
 */
export function isInside(target, dir) {
  const rel = path.relative(dir, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * @param {string} file absolute file path
 * @param {string} rootDir absolute project root
 */
export function isSimFile(file, rootDir) {
  return isInside(path.resolve(file), path.resolve(rootDir, 'src/sim'));
}

/**
 * Checks one import specifier written in a simulation file.
 * @param {string} fromFile absolute path of the importing file
 * @param {string} specifier the module specifier as written
 * @param {string} rootDir absolute project root
 * @returns {string | null} null when allowed, otherwise a human-readable reason
 */
export function checkSimImport(fromFile, specifier, rootDir) {
  let target;
  if (specifier.startsWith('.')) {
    target = path.resolve(path.dirname(fromFile), specifier);
  } else if (specifier.startsWith('/')) {
    // Vite-style root-absolute import ('/src/...') resolves against the project root.
    target = path.resolve(rootDir, '.' + specifier);
  } else if (path.isAbsolute(specifier)) {
    target = path.resolve(specifier);
  } else {
    return `src/sim must not import packages ('${specifier}'); it may only import from ${SIM_ALLOWED_DIRS.join(' and ')}.`;
  }

  const allowed = SIM_ALLOWED_DIRS.some((dir) => isInside(target, path.resolve(rootDir, dir)));
  if (allowed) return null;

  const shown = path.relative(rootDir, target).split(path.sep).join('/');
  return `src/sim may only import from ${SIM_ALLOWED_DIRS.join(' and ')}; '${specifier}' resolves to '${shown}'.`;
}

/**
 * Extracts static, side-effect, re-export and literal dynamic import specifiers
 * from source text. Used by the architecture smoke test as a backstop to the
 * AST-based ESLint rule (which is the precise check).
 * @param {string} source
 * @returns {string[]}
 */
export function extractImportSpecifiers(source) {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '') // block comments
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1'); // line comments (not '://' in URLs)

  /** @type {string[]} */
  const found = [];
  // import x from 'a' | import { a, b } from 'a' | import 'a' | export * from 'a' | export { a } from 'a'
  const staticRe = /(?:^|[^\w$.])(?:import|export)\s*(?:[\w$*{}\s,]+?\s*from\s*)?['"]([^'"]+)['"]/g;
  // import('a')
  const dynamicRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const re of [staticRe, dynamicRe]) {
    for (const match of code.matchAll(re)) found.push(/** @type {string} */ (match[1]));
  }
  return found;
}
