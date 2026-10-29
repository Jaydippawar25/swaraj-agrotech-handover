import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.3 D3 — `GET /api/me/rank` (plan A7, Q2a; UX §2.2), against the Firestore
 * emulator on its own project, `demo-m63-me-rank`.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m63-me-rank', {
    me_token: 'me',
    other_token: 'other',
    admin_token: 'adm',
    suspended_token: 'sus',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET } from '../app/api/me/rank/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const COLLECTIONS = ['users', 'memberActivity', 'moneySettings', 'teamStats', 'rankUnlocks', 'rankRewards', 'rankRefresh'];

const STEPS = [
  { id: 'two', name: 'Two', minMembers: 2, reward: { type: 'wallet', amountPaise: 20000 } },
  { id: 'four', name: 'Four', minMembers: 4, reward: { type: 'gift', description: 'Cap' } },
];

/** "me" sponsors a, b, c (all active); "other" sponsors nobody. */
const BASE: Entry[] = [
  ['users', 'me', { roles: ['client'], status: 'active', sponsorId: null, name: 'Me' }],
  ['users', 'a', { roles: ['client'], status: 'active', sponsorId: 'me' }],
  ['users', 'b', { roles: ['client'], status: 'active', sponsorId: 'a' }],
  ['users', 'c', { roles: ['client'], status: 'active', sponsorId: 'b' }],
  ['users', 'other', { roles: ['client'], status: 'active', sponsorId: null }],
  ['users', 'adm', { roles: ['admin'], status: 'active' }],
  ['users', 'sus', { roles: ['client'], status: 'suspended' }],
  ['memberActivity', 'a', { firstOrderId: 'oa' }],
  ['memberActivity', 'b', { firstOrderId: 'ob' }],
  ['memberActivity', 'c', { firstOrderId: 'oc' }],
  ['moneySettings', 'ranks', { steps: STEPS }],
];

const call = async (token = 'me_token') => {
  const res = await GET(new Request('http://localhost/api/me/rank', { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
  return { status: res.status, headers: res.headers, body: (await res.json()) as Body };
};

const recentState: Entry = ['rankRefresh', 'state', { lastRunAt: Timestamp.fromMillis(Date.now() - 60_000), leaseUntil: null }];

beforeEach(async () => {
  await reseed(db, COLLECTIONS, BASE);
});

describe('GET /api/me/rank', () => {
  it('a stale (never-run) refresh runs first; the caller gets their own count, rank, next step and rewards', async () => {
    const { status, headers, body } = await call();
    expect(status).toBe(200);
    expect(headers.get('Cache-Control')).toBe('private, no-store');
    expect(body).toMatchObject({
      activeMembers: 3,
      rank: { id: 'two', name: 'Two', minMembers: 2 },
      next: { id: 'four', name: 'Four', minMembers: 4, reward: { type: 'gift', description: 'Cap' }, toGo: 1 },
      steps: STEPS,
    });
    expect(body.refreshFailed).toBeUndefined();
    expect(typeof body.computedAt).toBe('string');
    expect((body.rewards as Body[]).map((r) => [r.id, r.status])).toEqual([['me_two', 'pending']]);
    expect((body.rewards as Body[])[0]).toMatchObject({ snapshot: { name: 'Two', minMembers: 2 } });
  });

  it('shows only the caller\'s own rewards, newest first, with the reason when not approved and never the internal note', async () => {
    await reseed(db, COLLECTIONS, [
      ...BASE,
      recentState,
      ['teamStats', 'me', { activeMembers: 3, rankId: 'two', rankName: 'Two' }],
      ['rankRewards', 'me_two', { uid: 'me', stepId: 'two', snapshot: STEPS[0], status: 'rejected', reason: 'Duplicate accounts.', unlockedAt: Timestamp.fromMillis(2000) }],
      ['rankRewards', 'me_four', { uid: 'me', stepId: 'four', snapshot: STEPS[1], status: 'handed_over', note: 'Courier', unlockedAt: Timestamp.fromMillis(3000) }],
      ['rankRewards', 'other_two', { uid: 'other', stepId: 'two', snapshot: STEPS[0], status: 'pending', unlockedAt: Timestamp.fromMillis(4000) }],
    ]);
    const { body } = await call();
    const rewards = body.rewards as Body[];
    expect(rewards.map((r) => r.id)).toEqual(['me_four', 'me_two']);
    expect(rewards[1]).toMatchObject({ status: 'rejected', reason: 'Duplicate accounts.' });
    expect(rewards[0].note).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('other_two');
  });

  it('a fresh refresh is not re-run: the stored figures are returned as they are', async () => {
    await reseed(db, COLLECTIONS, [...BASE, recentState, ['teamStats', 'me', { activeMembers: 1, rankId: null, rankName: null }]]);
    const { body } = await call();
    expect(body).toMatchObject({ activeMembers: 1, rank: null, next: { id: 'two', toGo: 1 } });
    expect((await db.collection('rankUnlocks').get()).size).toBe(0);
  });

  it('a failed refresh returns the stored figures with refreshFailed', async () => {
    await reseed(db, COLLECTIONS, [
      ...BASE,
      ['users', 'x', { roles: ['client'], status: 'active', sponsorId: 'y' }],
      ['users', 'y', { roles: ['client'], status: 'active', sponsorId: 'x' }], // a cycle: the refresh fails
      ['teamStats', 'me', { activeMembers: 2, rankId: 'two', rankName: 'Two' }],
      ['rankRefresh', 'state', { lastRunAt: Timestamp.fromMillis(Date.now() - 7 * 3600_000), leaseUntil: null }],
    ]);
    const { status, body } = await call();
    expect(status).toBe(200);
    expect(body).toMatchObject({ activeMembers: 2, rank: { id: 'two' }, refreshFailed: true });
  });

  it('no steps: no rank and no next step, and the team still counts', async () => {
    await reseed(db, COLLECTIONS, BASE.filter(([col]) => col !== 'moneySettings'));
    const { body } = await call();
    expect(body).toMatchObject({ activeMembers: 3, rank: null, next: null, steps: [], rewards: [] });
  });

  it('no team: zero members, no rank, the first step next', async () => {
    const { body } = await call('other_token');
    expect(body).toMatchObject({ activeMembers: 0, rank: null, next: { id: 'two', toGo: 2 }, rewards: [] });
  });

  it('an admin-only caller and a suspended client are refused; no token is 401', async () => {
    expect((await call('admin_token')).status).toBe(403);
    expect((await call('suspended_token')).status).toBe(403);
    expect((await call('')).status).toBe(401);
  });
});
