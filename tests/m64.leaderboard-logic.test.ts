import { describe, it, expect } from 'vitest';
import {
  MAX_PAGES,
  PAGE_SIZE,
  bandCardLines,
  boardName,
  boardProgressPct,
  clientCardLines,
  competitionPositions,
  pageOffset,
  pagePositions,
  parseBoardId,
  parsePage,
  rowFigure,
} from '../lib/ranks/leaderboard';
import { DEFAULT_BANDS } from '../lib/admin-pool/config';

/**
 * M6.4 E5 — the leaderboards' pure rules (plan §2.5, §6.1; Q8, Q9, Q12):
 * board names, competition positions, progress to the next band, paging and
 * the page's copy.
 */

describe('boardName (Q12)', () => {
  it.each([
    ['Ravi Kumar Sharma', 'Ravi S.'],
    ['Ravi', 'Ravi'],
    ['  Asha   Patil  ', 'Asha P.'],
    ['anita desai', 'anita D.'],
    ['Élodie Ünal', 'Élodie Ü.'],
    ['', 'Member'],
    ['   ', 'Member'],
    [null, 'Member'],
    [undefined, 'Member'],
    [42, 'Member'],
  ])('%j → %j', (input, expected) => {
    expect(boardName(input)).toBe(expected);
  });

  it('never carries more than the first word and one letter of the last', () => {
    expect(boardName('Ravi Kumar Sharma')).not.toContain('Kumar');
    expect(boardName('Ravi Kumar Sharma')).not.toContain('Sharma');
  });
});

describe('positions (Q8: competition ranking)', () => {
  it('ties share a position and the next one skips: 1, 2, 2, 4', () => {
    expect(competitionPositions([9, 7, 7, 5])).toEqual([1, 2, 2, 4]);
    expect(competitionPositions([3, 3, 3])).toEqual([1, 1, 1]);
    expect(competitionPositions([5, 4, 3])).toEqual([1, 2, 3]);
    expect(competitionPositions([])).toEqual([]);
  });

  it('a later page starts from the count strictly ahead of its first row', () => {
    // Board: 10, 8, 8 | 8, 6 (page size 3). Page 2's first row ties with
    // page 1's last two: 1 ahead → position 2.
    expect(pagePositions([8, 6], 3, 2)).toEqual([2, 5]);
    // A page whose first row ties with nobody before it.
    expect(pagePositions([6, 6, 1], 25, 26)).toEqual([26, 26, 28]);
  });

  it('pages are 25 rows, at most 40', () => {
    expect(PAGE_SIZE).toBe(25);
    expect(MAX_PAGES).toBe(40);
    expect(pageOffset(1)).toBe(0);
    expect(pageOffset(40)).toBe(975);
  });
});

describe('progress to the next band (Q9: from ₹0, floored, ≤ 99; top band null)', () => {
  const bands = DEFAULT_BANDS.map((b) => ({ ...b }));
  it('floors the percentage of the next band\'s minimum', () => {
    // Band 2 starts at ₹10,001 (1000100 paise): ₹5,000 is 49.99…% → 49.
    expect(boardProgressPct(500_000, 'band1', bands)).toBe(49);
    expect(boardProgressPct(0, 'band1', bands)).toBe(0);
  });
  it('is at most 99 below the next band', () => {
    expect(boardProgressPct(1_000_099, 'band1', bands)).toBe(99);
  });
  it('is null in the top band', () => {
    expect(boardProgressPct(99_999_999, 'band5', bands)).toBeNull();
  });
  it('is a whole number with no rupees in it', () => {
    const pct = boardProgressPct(2_345_678, 'band2', bands);
    expect(Number.isInteger(pct)).toBe(true);
    expect(pct).toBe(Math.floor((2_345_678 * 100) / 2_500_100));
  });
});

describe('query parsing (400 before any board read)', () => {
  it.each([
    [null, 1],
    ['1', 1],
    ['40', 40],
  ])('page %j → %j', (raw, page) => {
    expect(parsePage(raw)).toBe(page);
  });
  it.each(['0', '41', '-1', '1.5', 'abc', '', '01', '1e1', '1000'])('page %j is refused', (raw) => {
    expect(parsePage(raw)).toBeNull();
  });
  it('board ids: absent, plausible, or refused', () => {
    expect(parseBoardId(null)).toBeUndefined();
    expect(parseBoardId('step_abc')).toBe('step_abc');
    expect(parseBoardId('')).toBeNull();
    expect(parseBoardId('a/b')).toBeNull();
    expect(parseBoardId('x'.repeat(129))).toBeNull();
  });
});

describe('the page copy (UX §2.7)', () => {
  it('client card: position, ahead, what is needed next, or the top rank', () => {
    expect(
      clientCardLines({ rankId: 'two', rankName: 'Silver', position: 3, ahead: 2, activeMembers: 5, next: { name: 'Gold', toGo: 4 } })
    ).toEqual(["You're #3 in Silver", '2 ahead of you', '4 more active members to reach Gold']);
    expect(clientCardLines({ rankId: 'top', rankName: 'Gold', position: 1, ahead: 0, activeMembers: 9, next: null })).toEqual([
      "You're #1 in Gold",
      '0 ahead of you',
      "You're at the top rank.",
    ]);
  });
  it('client card with no rank: the one line to the first rank', () => {
    expect(clientCardLines({ rankId: null, rankName: null, position: null, ahead: null, activeMembers: 1, next: { name: 'Bronze', toGo: 1 } })).toEqual([
      "You don't have a rank yet. 1 more active member to reach Bronze.",
    ]);
  });
  it('Special admin card: position, ahead, the percentage or the top band; nothing off a board', () => {
    expect(
      bandCardLines({ bandId: 'band2', bandName: 'Rank 2', position: 2, ahead: 1, count: 4, nextBandName: 'Rank 3', progressPct: 63 })
    ).toEqual(["You're #2 in Rank 2", '1 ahead of you', '63% of the way to Rank 3']);
    expect(
      bandCardLines({ bandId: 'band5', bandName: 'Rank 5', position: 1, ahead: 0, count: 1, nextBandName: null, progressPct: null })
    ).toEqual(["You're #1 in Rank 5", '0 ahead of you', "You're in the top band."]);
    expect(bandCardLines({ bandId: null, bandName: null, position: null, ahead: null, count: null, nextBandName: null, progressPct: null })).toEqual([]);
  });
  it('row figures: members, or the percentage, or Top band', () => {
    expect(rowFigure({ activeMembers: 12 }, null)).toBe('12 members');
    expect(rowFigure({ activeMembers: 1 }, null)).toBe('1 member');
    expect(rowFigure({ progressPct: 40 }, 'Rank 3')).toBe('40% to Rank 3');
    expect(rowFigure({ progressPct: null }, null)).toBe('Top band');
  });
});
