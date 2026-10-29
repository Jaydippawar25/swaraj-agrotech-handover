import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  isInAdminScope,
  isWellFormedCursor,
  loadedMessage,
  matchesUserSearch,
  parseLimit,
  parsePayoutStatus,
  searchQuery,
  searchSummary,
} from '../lib/lists/pagination';

/**
 * M6.1 B6 — the pure pagination rules (plan §5.1 R6) and source guards for the
 * B6 UI spec (plan R6, Rev 8). Node only.
 */

describe('limit and cursor', () => {
  it('limit: default 25, capped at 100, whole numbers only', () => {
    expect(parseLimit(null)).toEqual({ ok: true, limit: DEFAULT_LIMIT });
    expect(parseLimit('')).toEqual({ ok: true, limit: 25 });
    expect(parseLimit('10')).toEqual({ ok: true, limit: 10 });
    expect(parseLimit('500')).toEqual({ ok: true, limit: MAX_LIMIT });
    for (const bad of ['0', '-1', '2.5', 'abc', '1e2']) expect(parseLimit(bad).ok).toBe(false);
  });

  it('a cursor must look like a document id', () => {
    expect(isWellFormedCursor('o05')).toBe(true);
    expect(isWellFormedCursor('req_abc-123')).toBe(true);
    for (const bad of ['', 'a/b', '.', '..', '__name__', 'x'.repeat(1501)]) expect(isWellFormedCursor(bad)).toBe(false);
  });
});

describe('scope and search', () => {
  it('an admin manages clients who are not also admins or superadmins', () => {
    expect(isInAdminScope(['client'])).toBe(true);
    expect(isInAdminScope(['client', 'admin'])).toBe(false);
    expect(isInAdminScope(['superadmin', 'client'])).toBe(false);
    expect(isInAdminScope(['admin'])).toBe(false);
    expect(isInAdminScope(undefined)).toBe(false);
  });

  it('a search needs 2 characters after trimming', () => {
    expect(searchQuery('ra')).toBe('ra');
    expect(searchQuery('  ram  ')).toBe('ram');
    expect(searchQuery('r')).toBeNull();
    expect(searchQuery(' r ')).toBeNull();
    expect(searchQuery(null)).toBeNull();
  });

  it('matches a case-insensitive substring of the name or email, or the exact uid', () => {
    const u = { uid: 'u975', name: 'Ramesh Deep', email: 'Ramesh.Deep@Example.com' };
    expect(matchesUserSearch(u, 'ramesh')).toBe(true);
    expect(matchesUserSearch(u, 'DEEP@EXAMPLE')).toBe(true);
    expect(matchesUserSearch(u, 'u975')).toBe(true);
    expect(matchesUserSearch(u, 'u97')).toBe(false); // a partial uid is not a match
    expect(matchesUserSearch({ uid: 'x', name: null, email: undefined }, 'ra')).toBe(false);
  });

  it('payout status: none or "all" is the All tab; the four statuses; anything else is invalid', () => {
    expect(parsePayoutStatus(null)).toEqual({ ok: true, status: null });
    expect(parsePayoutStatus('all')).toEqual({ ok: true, status: null });
    expect(parsePayoutStatus('requested')).toEqual({ ok: true, status: 'requested' });
    expect(parsePayoutStatus('paid')).toEqual({ ok: false });
  });
});

describe('the B6 UI wording (plan R6 "B6 UI spec")', () => {
  it('Load more announcements and the search summary', () => {
    expect(loadedMessage(25)).toBe('25 more loaded');
    expect(searchSummary(12, false, 'ram')).toBe("12 results for 'ram'");
    expect(searchSummary(1, false, 'ram')).toBe("1 result for 'ram'");
    expect(searchSummary(50, true, 'ram')).toBe('50+ results — refine your search');
    expect(searchSummary(0, false, 'x')).toBe("No users match 'x'");
  });

  const ROOT = path.resolve(__dirname, '..');
  const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

  it('LoadMore: an outline button with a spinner, "That\'s everything", a polite live region, Retry', () => {
    const src = read('components/lists/LoadMore.tsx');
    expect(src).toContain('variant="outline"');
    expect(src).toContain('loading={loading}');
    expect(src).toContain('That&apos;s everything');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('Retry');
  });

  it('every paged admin list shows Load more and reloads page 1 after an action', () => {
    for (const page of ['orders', 'invites', 'payouts', 'users']) {
      const src = read(`app/(workspace)/admin/${page}/page.tsx`);
      expect(src, page).toContain('<LoadMore');
      expect(src, page).toContain('useCursorList');
      expect(src, page).not.toMatch(/\.filter\(\(p\) => p\.status === filter\)/); // no browser-side payout filter
    }
  });

  it('the users page: server search after 300 ms, the 2-character hint, the sponsor picker and the downline states', () => {
    const src = read('app/(workspace)/admin/users/page.tsx');
    expect(src).toContain('useDebounced(typed, 300)');
    expect(src).toContain('Type at least 2 characters');
    expect(src).toContain('{ role: "client", exclude: target?.uid }');
    expect(src).toContain('Checking downline…');
    expect(src).toContain("Couldn&apos;t check this user&apos;s downline. The server will still block the change if they sponsor anyone.");
    expect(src).toContain('No sponsor');
    expect(src).toContain('Current sponsor');
    // No filter of the loaded page by name or email.
    expect(src).not.toMatch(/users\.filter\(\s*\(u\) =>[^)]*toLowerCase\(\)\.includes/);
  });

  it('the payouts page labels each tab with its count', () => {
    const src = read('app/(workspace)/admin/payouts/page.tsx');
    expect(src).toContain('counts[f.key].toLocaleString("en-IN")');
    expect(src).toContain('useState<PayoutStatus | "all">("requested")');
  });
});
