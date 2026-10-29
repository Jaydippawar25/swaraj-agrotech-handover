import { describe, it, expect } from 'vitest';
import { firstEnabled, indexForKey, lastEnabled, nextEnabled } from '../lib/ui/menu-logic';

/** v0.5.2 — the Menu's keyboard movement (`lib/ui/menu-logic.ts`). */

const ALL = [false, false, false];
const MIDDLE_OFF = [false, true, false];
const ENDS_OFF = [true, false, false, true];
const NONE = [true, true, true];

describe('ArrowDown / ArrowUp', () => {
  it('moves one step and wraps around at either end', () => {
    expect(indexForKey('ArrowDown', ALL, 0)).toBe(1);
    expect(indexForKey('ArrowDown', ALL, 2)).toBe(0);
    expect(indexForKey('ArrowUp', ALL, 1)).toBe(0);
    expect(indexForKey('ArrowUp', ALL, 0)).toBe(2);
  });

  it('skips disabled items, including across the wrap', () => {
    expect(indexForKey('ArrowDown', MIDDLE_OFF, 0)).toBe(2);
    expect(indexForKey('ArrowUp', MIDDLE_OFF, 2)).toBe(0);
    expect(indexForKey('ArrowDown', ENDS_OFF, 2)).toBe(1);
    expect(indexForKey('ArrowUp', ENDS_OFF, 1)).toBe(2);
  });

  it('with nothing focused, goes to the first or last enabled item', () => {
    expect(nextEnabled(ENDS_OFF, -1, 1)).toBe(1);
    expect(nextEnabled(ENDS_OFF, -1, -1)).toBe(2);
  });

  it('stays on a lone enabled item', () => {
    expect(indexForKey('ArrowDown', [true, false, true], 1)).toBe(1);
    expect(indexForKey('ArrowUp', [true, false, true], 1)).toBe(1);
  });
});

describe('Home / End', () => {
  it('jump to the first and last enabled items', () => {
    expect(indexForKey('Home', ALL, 2)).toBe(0);
    expect(indexForKey('End', ALL, 0)).toBe(2);
    expect(indexForKey('Home', ENDS_OFF, 2)).toBe(1);
    expect(indexForKey('End', ENDS_OFF, 1)).toBe(2);
    expect(firstEnabled(ENDS_OFF)).toBe(1);
    expect(lastEnabled(ENDS_OFF)).toBe(2);
  });
});

describe('all items disabled, or none', () => {
  it('every movement returns -1', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
      expect(indexForKey(key, NONE, -1)).toBe(-1);
      expect(indexForKey(key, [], -1)).toBe(-1);
    }
    expect(firstEnabled(NONE)).toBe(-1);
    expect(lastEnabled(NONE)).toBe(-1);
    expect(nextEnabled(NONE, 0, 1)).toBe(-1);
  });
});

describe('other keys', () => {
  it('are left to the browser (Enter and Space activate natively)', () => {
    for (const key of ['Enter', ' ', 'Escape', 'Tab', 'a']) expect(indexForKey(key, ALL, 0)).toBeNull();
  });
});
