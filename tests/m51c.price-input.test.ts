import { describe, it, expect } from 'vitest';
import { parseRupeePrice } from '../lib/price-input';

/**
 * M5.1c §4.13 — the admin price field accepts at most two decimals.
 *
 * The form used `parseFloat(...)` with an `isNaN || < 0` check, so `10.555` was
 * accepted and stored as `10.555` rupees. That is not a representable amount:
 * the money boundary is paise, and it becomes 1055.5 paise downstream.
 *
 * The rule lives in a pure helper precisely so it can be tested without a DOM
 * stack. The form wiring — the inline error, the disabled Save, the
 * `aria-describedby` — is manual-only (§6.3).
 */

const ACCEPTED: Array<[string, number]> = [
  ['10', 10],
  ['10.5', 10.5],
  ['10.55', 10.55],
  [' 0 ', 0],
  ['0.01', 0.01],
];

const REJECTED_FORMAT = ['10.555', '-1', 'abc', '1e3', '10.', '.5', '1,000'];

describe('parseRupeePrice — accepted', () => {
  it.each(ACCEPTED)('accepts %o as %d', (input, rupees) => {
    const result = parseRupeePrice(input);
    expect(result.ok).toBe(true);
    expect(result).toEqual({ ok: true, rupees });
  });

  it('trims surrounding whitespace, which comes free with a paste', () => {
    expect(parseRupeePrice('  12.34  ')).toEqual({ ok: true, rupees: 12.34 });
  });

  it('accepts a large integer', () => {
    expect(parseRupeePrice('999999')).toEqual({ ok: true, rupees: 999999 });
  });
});

describe('parseRupeePrice — rejected', () => {
  it.each(REJECTED_FORMAT)('rejects %o with the format message', (input) => {
    const result = parseRupeePrice(input);
    expect(result.ok).toBe(false);
    expect(result).toEqual({ ok: false, error: 'Enter a price with at most 2 decimals.' });
  });

  it('an empty field gets its own message, not the format one', () => {
    expect(parseRupeePrice('')).toEqual({ ok: false, error: 'Enter a price.' });
  });

  it('whitespace only is treated as empty', () => {
    expect(parseRupeePrice('   ')).toEqual({ ok: false, error: 'Enter a price.' });
  });

  it.each(['10.5555', '0.001', '1.999'])('rejects extra decimals (%s)', (input) => {
    expect(parseRupeePrice(input).ok).toBe(false);
  });

  it.each(['+5', '-0', '- 1'])('rejects a signed value (%s)', (input) => {
    expect(parseRupeePrice(input).ok).toBe(false);
  });

  it.each(['1e3', '1E3', '1e-3', 'Infinity', 'NaN'])('rejects a non-decimal number form (%s)', (input) => {
    expect(parseRupeePrice(input).ok).toBe(false);
  });

  it('rejects what parseFloat would have silently truncated', () => {
    // parseFloat("10.555abc") === 10.555, and parseFloat("12abc") === 12.
    for (const input of ['10.555abc', '12abc', '10 20']) {
      expect(parseRupeePrice(input).ok).toBe(false);
    }
  });
});

describe('parseRupeePrice — the paise boundary', () => {
  it('every accepted value is a whole number of paise', () => {
    for (const [input] of ACCEPTED) {
      const result = parseRupeePrice(input);
      expect(result.ok).toBe(true);
      if (result.ok) {
        const paise = Math.round(result.rupees * 100);
        expect(Math.abs(result.rupees * 100 - paise)).toBeLessThan(1e-9);
      }
    }
  });

  it('the value it returns is a number, not a string', () => {
    const result = parseRupeePrice('7.25');
    expect(result.ok).toBe(true);
    if (result.ok) expect(typeof result.rupees).toBe('number');
  });
});
