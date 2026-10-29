import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { formatCataloguePaise } from '../lib/catalogue-price';

/**
 * M5.2 B4 — D6 (plan §4.6): paise amounts display exact rupees.
 *
 * `formatRupees` (lib/money.ts, protected) shows no decimals, so a ₹10.10 line
 * read "₹10" in the cart, at checkout and on the order page. Those three files
 * now format paise with `formatCataloguePaise`. This guard reads them as text
 * so a `formatRupees(` call cannot creep back in.
 */

const D6_FILES = [
  'app/(workspace)/cart/page.tsx',
  'app/(workspace)/checkout/page.tsx',
  'app/(workspace)/orders/[orderId]/page.tsx',
];

describe('D6 — no formatRupees in the paise display sites', () => {
  it.each(D6_FILES)('%s does not call formatRupees(', (file) => {
    const source = readFileSync(resolve(__dirname, '..', file), 'utf8');
    expect(source).not.toMatch(/formatRupees\(/);
    expect(source).toMatch(/formatCataloguePaise\(/);
  });
});

/**
 * M5.2 B6 — D6b (plan §4.2 UI): /store/commissions divided paise by 100 and
 * called toLocaleString, which drops a trailing zero ("₹10.1"). It now uses
 * formatCataloguePaise too.
 */
describe('D6b — /store/commissions formats paise exactly', () => {
  const file = 'app/(workspace)/store/commissions/page.tsx';

  it('uses formatCataloguePaise, not / 100 with toLocaleString, and not formatRupees', () => {
    const source = readFileSync(resolve(__dirname, '..', file), 'utf8');
    expect(source).not.toMatch(/\/ 100\)\.toLocaleString/);
    expect(source).not.toMatch(/formatRupees\(/);
    expect(source.match(/formatCataloguePaise\(/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('shows a reversed commission muted and struck through', () => {
    const source = readFileSync(resolve(__dirname, '..', file), 'utf8');
    expect(source).toMatch(/c\.status === 'reversed' \? 'text-text-muted line-through'/);
  });
});

describe('D6 — formatCataloguePaise shows exact rupees', () => {
  it.each([
    [1010, '₹10.10'],
    [1999, '₹19.99'],
    [100000, '₹1,000'],
  ])('%i paise → %s', (paise, text) => {
    expect(formatCataloguePaise(paise)).toBe(text);
  });
});
