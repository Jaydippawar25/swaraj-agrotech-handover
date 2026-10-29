import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, resolve } from 'path';

/**
 * M5.1c §4.4 — every `animate-[sw-NAME_…]` has matching `@keyframes`.
 *
 * `sw-pulse` was used by two admin pages for months and animated **nothing**,
 * because no `@keyframes sw-pulse` was ever defined. Tailwind happily emits
 * `animation: sw-pulse …` for an arbitrary value, the browser finds no such
 * animation, and the element simply sits there. Nothing warns you.
 *
 * Both usages are gone, so this test guards against the name coming back rather
 * than fixing a live bug. It is deliberately a *name* check, not a rendering
 * check: it needs no DOM, and the failure it prevents is a typo.
 */

const ROOT = resolve(__dirname, '..');
const CSS_PATH = join(ROOT, 'styles', 'globals.css');
const SCAN_DIRS = ['app', 'components'];

/** Every `sw-NAME` used in a Tailwind arbitrary animation value. */
export function usedAnimationNames(source: string): string[] {
  // `animate-[sw-fade-in_220ms_ease-out]` -> "fade-in". The trailing `_` is what
  // separates the name from the duration, so it anchors the end of the name.
  const found = new Set<string>();
  for (const m of source.matchAll(/animate-\[sw-([a-zA-Z0-9-]+)_/g)) {
    found.add(m[1]);
  }
  return [...found];
}

/** Every `sw-NAME` that `@keyframes` actually defines. */
export function definedAnimationNames(css: string): string[] {
  const found = new Set<string>();
  for (const m of css.matchAll(/@keyframes\s+sw-([a-zA-Z0-9-]+)/g)) {
    found.add(m[1]);
  }
  return [...found];
}

/** Names used but never defined — the whole point of the guard. */
export function missingAnimationNames(source: string, css: string): string[] {
  const defined = new Set(definedAnimationNames(css));
  return usedAnimationNames(source).filter((n) => !defined.has(n));
}

/** Every .ts/.tsx file under the scanned directories. */
function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collectSourceFiles(full, out);
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}

const css = readFileSync(CSS_PATH, 'utf8');
const defined = definedAnimationNames(css);

const files = SCAN_DIRS.flatMap((d) => collectSourceFiles(join(ROOT, d)));

/** [relative path, name] for every usage found in the tree. */
const usages: Array<[string, string]> = files.flatMap((file) =>
  usedAnimationNames(readFileSync(file, 'utf8')).map(
    (name) => [relative(ROOT, file).replace(/\\/g, '/'), name] as [string, string]
  )
);

describe('css keyframes guard — the helper', () => {
  it('extracts used names, and ignores anything that is not an sw- animation', () => {
    const source = `
      className="animate-[sw-fade-in_220ms_ease-out]"
      className="animate-[sw-dialog-in_150ms_cubic-bezier(0.2,0.6,0.2,1)]"
      className="animate-spin"
      className="animate-[wiggle_1s]"
      const notAnAnimation = "sw-fade-in";
    `;
    expect(usedAnimationNames(source).sort()).toEqual(['dialog-in', 'fade-in']);
  });

  it('extracts defined names from the CSS', () => {
    expect(definedAnimationNames('@keyframes sw-spin { } @keyframes sw-fade-in { }').sort()).toEqual([
      'fade-in',
      'spin',
    ]);
  });

  it('reports a used-but-undefined name', () => {
    const missing = missingAnimationNames(
      'className="animate-[sw-nope_1s_linear]"',
      '@keyframes sw-spin { }'
    );
    expect(missing).toEqual(['nope']);
  });
});

describe('css keyframes guard — the repository', () => {
  it('sanity: globals.css defines the five known animations', () => {
    expect(defined.sort()).toEqual(['dialog-in', 'fade-in', 'shimmer', 'spin', 'toast-in']);
  });

  // Case 3 from the plan: if the scan silently found nothing, every other
  // assertion here would pass vacuously.
  it('sanity: the scan finds real usages in the tree', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(usages.length).toBeGreaterThan(0);
  });

  // Case 1 from the plan.
  it.each(usages)('%s uses sw-%s, which has keyframes', (_file, name) => {
    expect(defined).toContain(name);
  });

  it('no file in app/ or components/ uses an undefined animation', () => {
    const offenders = files
      .map((file) => ({
        file: relative(ROOT, file).replace(/\\/g, '/'),
        missing: missingAnimationNames(readFileSync(file, 'utf8'), css),
      }))
      .filter((r) => r.missing.length > 0);

    expect(offenders).toEqual([]);
  });

  // Case 2 from the plan: prove the guard can fail. `sw-pulse` is the real
  // historical offender, so it is the string used here.
  it('the planted sw-pulse string is reported as missing', () => {
    const planted = 'className="animate-[sw-pulse_1s_ease_infinite]"';

    expect(usedAnimationNames(planted)).toEqual(['pulse']);
    expect(missingAnimationNames(planted, css)).toEqual(['pulse']);
    expect(defined).not.toContain('pulse');
  });

  it('sw-pulse appears in no scanned file', () => {
    const offenders = files
      .filter((file) => readFileSync(file, 'utf8').includes('sw-pulse'))
      .map((file) => relative(ROOT, file).replace(/\\/g, '/'));

    expect(offenders).toEqual([]);
  });
});
