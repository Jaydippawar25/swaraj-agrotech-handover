import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  INVITE_LIMIT,
  INVITE_LIMIT_HELP,
  INVITE_STATUS_LABEL,
  inviteDateLabel,
  invitePath,
  inviteShareText,
  inviteStatusOf,
  inviteWhenLabel,
  openInvitesLabel,
} from '../lib/invites/invite-logic';
import { CLIENT_NAV, mobileTabsFor, navFor } from '../lib/workspaces';

/**
 * M6.1 B6c — the pure client-invite rules (plan §5.1 R8) and source guards for
 * the R8 UI spec. Node only.
 */

const NOW = Date.parse('2026-10-02T06:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('invite rules', () => {
  it('the limit is 20', () => {
    expect(INVITE_LIMIT).toBe(20);
  });

  it('status: consumed wins; pending past expiresAt (or without one) is expired', () => {
    expect(inviteStatusOf('consumed', NOW - DAY, NOW)).toBe('consumed');
    expect(inviteStatusOf('pending', NOW + DAY, NOW)).toBe('pending');
    expect(inviteStatusOf('pending', NOW, NOW)).toBe('expired');
    expect(inviteStatusOf('pending', NOW - 1, NOW)).toBe('expired');
    expect(inviteStatusOf('pending', null, NOW)).toBe('expired');
    expect(INVITE_STATUS_LABEL).toEqual({ pending: 'Pending', consumed: 'Joined', expired: 'Expired' });
  });

  it('link path, share text, counter and the limit help text', () => {
    expect(invitePath('abc123')).toBe('/invite/abc123');
    expect(inviteShareText('https://x.test/invite/abc')).toBe('Join my team on Swaraj Agrotech: https://x.test/invite/abc');
    expect(openInvitesLabel(3)).toBe('3 of 20 open invites');
    expect(INVITE_LIMIT_HELP).toBe('You have 20 open invites. Revoke one or wait for one to be used or expire.');
  });

  it('dates read "9 Oct 2026", in IST', () => {
    expect(inviteDateLabel(Date.parse('2026-10-09T06:00:00Z'))).toBe('9 Oct 2026');
    // 19:00 UTC on 8 Oct is 00:30 IST on 9 Oct.
    expect(inviteDateLabel(Date.parse('2026-10-08T19:00:00Z'))).toBe('9 Oct 2026');
    const exp = Date.parse('2026-10-09T06:00:00Z');
    const used = Date.parse('2026-10-03T06:00:00Z');
    expect(inviteWhenLabel({ status: 'pending', expiresAt: exp, consumedAt: null })).toBe('Expires 9 Oct 2026');
    expect(inviteWhenLabel({ status: 'consumed', expiresAt: exp, consumedAt: used })).toBe('Joined 3 Oct 2026');
    expect(inviteWhenLabel({ status: 'expired', expiresAt: exp, consumedAt: null })).toBe('Expired 9 Oct 2026');
  });
});

describe('navigation', () => {
  it('"Invite members" sits in the existing Earnings group, after Reports, and is not a mobile tab', () => {
    const item = CLIENT_NAV.find((i) => i.href === '/store/invites');
    expect(item).toMatchObject({ label: 'Invite members', group: 'Earnings', exact: true });
    expect(item?.roles).toBeUndefined();
    expect(navFor('client', ['client']).map((g) => g.group)).toEqual(['', 'Shop', 'Sell', 'Earnings', 'Account']);
    expect(mobileTabsFor('client', ['client']).map((i) => i.href)).not.toContain('/store/invites');
  });
});

describe('source guards for the R8 UI', () => {
  const ROOT = path.resolve(__dirname, '..');
  const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

  it('/store/invites: header line, create button and counter, copy and share, revoke dialog, states, Load more', () => {
    const src = read('app/(workspace)/store/invites/page.tsx');
    expect(src).toContain('title="Invite members"');
    expect(src).toContain('Each invite link works once and expires after 7 days. People who join through your link join your team.');
    expect(src).toContain('Create invite link');
    expect(src).toContain('loading={creating}');
    expect(src).toContain('disabled={atLimit');
    expect(src).toContain('openInvitesLabel(');
    expect(src).toContain('INVITE_LIMIT_HELP');
    expect(src).toContain('"Copied" : "Copy link"');
    expect(src).toContain('aria-live="polite"');
    expect(src).toContain('navigator.share');
    expect(src).toContain('{canShare && (');
    expect(src).toContain('title="Revoke this invite?"');
    expect(src).toContain('description="The link will stop working."');
    expect(src).toContain('dismissible={!revoking}');
    expect(src).toContain("You haven't created any invites yet.");
    expect(src).toContain('<ErrorState');
    expect(src).toContain('<Skeleton');
    expect(src).toContain('<LoadMore');
    expect(src).toContain('INVITE_LIMIT');
    // Never who joined.
    expect(src).not.toContain('consumedBy');
  });

  it('/store/reports links to it from Team', () => {
    expect(read('app/(workspace)/store/reports/page.tsx')).toMatch(/href="\/store\/invites"[^>]*>\s*Invite members/);
  });

  it('/admin/invites: the Sponsor field on the B6 user search, its default, inline INVALID_SPONSOR', () => {
    const src = read('app/(workspace)/admin/invites/page.tsx');
    expect(src).toContain('useUserSearch(clientDialog ? sponsorQuery : "", { role: "client" })');
    expect(src).toContain('useDebounced(sponsorSearch.trim(), 300)');
    expect(src).toContain('creatorCanSponsor ? "You" : "Swaraj Agrotech (no sponsor)"');
    expect(src).toContain('<span className="text-text-secondary">Sponsor: </span>');
    expect(src).toContain('data.code === "INVALID_SPONSOR"');
    // Only a client invite sends a sponsor; admin invites keep the one-click button.
    expect(src).toContain('role === "client" && sponsor ? { role, sponsorId: sponsor.uid } : { role }');
    expect(src).toContain('role === "client" ? openClientDialog() : createInvite(role)');
  });

  it('the rules, the invite page and the sign-up flow are untouched by these routes (no client SDK writes)', () => {
    for (const f of ['app/api/me/invites/route.ts', 'app/api/me/invites/[token]/route.ts']) {
      const src = read(f);
      expect(src).not.toContain('firebase/firestore');
      expect(src).toContain('requireActiveCallerInTxn(t, uid, { roles: ["client"] })');
    }
  });
});
