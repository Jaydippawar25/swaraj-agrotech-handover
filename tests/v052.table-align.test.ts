import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * v0.5.2 (A) — the shared Table's alignment classes are literal strings.
 *
 * Tailwind generates only the classes it finds written out in the source; the
 * old `@sm:text-${align}` was built at runtime, never generated, and left every
 * desktop cell right-aligned. A source scan (the Vitest environment is `node`).
 */

const SRC = fs.readFileSync(path.resolve(__dirname, '..', 'components', 'ui', 'Table.tsx'), 'utf8');

describe('components/ui/Table.tsx alignment', () => {
  it('holds the literal heading class for every alignment', () => {
    for (const cls of ['"text-left"', '"text-right"', '"text-center"']) expect(SRC).toContain(cls);
  });

  it('holds the literal desktop cell class for every alignment', () => {
    for (const cls of ['"@sm:text-left"', '"@sm:text-right"', '"@sm:text-center"']) expect(SRC).toContain(cls);
  });

  it('builds no class name from a template', () => {
    // A class fragment immediately followed by an interpolation, e.g. `text-${align}`.
    expect(SRC).not.toMatch(/[\w@:\-[\]]-\$\{/);
    expect(SRC).not.toContain('${align}');
  });

  it('centres desktop cells vertically', () => {
    expect(SRC).toContain('@sm:align-middle');
  });
});
