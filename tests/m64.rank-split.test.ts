import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E5 — the rank split (decision 7, plan §2.5) and the refresh's board
 * fields, against the Firestore emulator on its own project,
 * `demo-m64-rank-split`: direct vs further down vs total, suspended members
 * still counted (M6.3 Q1a), and `teamStats`'s `displayName`, `listed`,
 * `boardRankId`, `specialAdmin`, `bandId`, `boardBandId`.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-rank-split', { me_token: 'me', a_token: 'a' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { countDirect, countTeams, refreshRanks } from '../lib/ranks/refresh-server';
import { fyOf } from '../lib/fy';
import { DEFAULT_SETTINGS } from '../lib/admin-pool/config';
import { GET as MeRankGET } from '../app/api/me/rank/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const COLLECTIONS = ['users', 'memberActivity', 'moneySettings', 'teamStats', 'rankUnlocks', 'rankRewards', 'rankRefresh', 'sellerYearTotals'];
const FY = fyOf(Date.now());

const STEPS = [
  { id: 'one', name: 'Starter', minMembers: 1, reward: { type: 'gift', description: 'Badge' } },
  { id: 'three', name: 'Builder', minMembers: 3, reward: { type: 'wallet', amountPaise: 30000 } },
];

const user = (uid: string, sponsorId: string | null, extra: Record<string, unknown> = {}): Entry => [
  'users',
  uid,
  { roles: ['client'], status: 'active', sponsorId, name: `${uid} Person`, ...extra },
];
const active = (uid: string): Entry => ['memberActivity', uid, { firstOrderId: `o_${uid}` }];

/**
 * me ← a (active), me ← b (no delivered order yet), a ← c (active, suspended),
 * c ← d (active). me: 1 direct (a), 2 further down (c, d), 3 in all.
 * me is an Admin + client with ₹20,000 of own sales this FY: band 2.
 */
const BASE: Entry[] = [
  user('me', null, { roles: ['admin', 'client'], name: 'Meera Kumari Rao' }),
  user('a', 'me', { name: 'Arjun' }),
  user('b', 'me', { name: '' }),
  user('c', 'a', { status: 'suspended' }),
  user('d', 'c'),
  active('a'),
  active('c'),
  active('d'),
  ['moneySettings', 'ranks', { steps: STEPS }],
  ['moneySettings', 'adminPool', { ...DEFAULT_SETTINGS }],
  ['sellerYearTotals', `${FY}_me`, { fy: FY, sellerId: 'me', deliveredSalesPaise: 2_000_000, deliveredOrders: 1 }],
];

const stat = async (uid: string) => (await db.collection('teamStats').doc(uid).get()).data();

beforeEach(async () => {
  await reseed(db, COLLECTIONS, BASE);
});

describe('countDirect (pure)', () => {
  it('counts active members exactly one level down; a missing sponsor is a root, a self-sponsor counts for nobody', () => {
    const users = new Map<string, string | null>([
      ['r', null],
      ['x', 'r'],
      ['y', 'r'],
      ['z', 'x'],
      ['lost', 'missing'],
      ['self', 'self'],
    ]);
    const act = new Set(['x', 'y', 'z', 'lost', 'self']);
    expect(Object.fromEntries(countDirect(users, act))).toEqual({ r: 2, x: 1, y: 0, z: 0, lost: 0, self: 0 });
    // The total stays countTeams's: r has x, y and z below.
    expect(countTeams(new Map([...users].filter(([u]) => u !== 'self')), act).get('r')).toBe(3);
  });

  it('only active members count', () => {
    const users = new Map<string, string | null>([
      ['r', null],
      ['x', 'r'],
      ['y', 'r'],
    ]);
    expect(countDirect(users, new Set(['y'])).get('r')).toBe(1);
    expect(countDirect(users, new Set()).get('r')).toBe(0);
  });
});

describe('the refresh writes the split and the board fields', () => {
  it('direct, total, and a suspended member still counted (Q1a)', async () => {
    await refreshRanks();
    expect(await stat('me')).toMatchObject({ activeMembers: 3, directActiveMembers: 1 });
    // c is suspended but still counts for a, one level down.
    expect(await stat('a')).toMatchObject({ activeMembers: 2, directActiveMembers: 1 });
    expect(await stat('c')).toMatchObject({ activeMembers: 1, directActiveMembers: 1 });
    expect(await stat('d')).toMatchObject({ activeMembers: 0, directActiveMembers: 0 });
  });

  it('names, listing and board ids: a suspended member is not listed and on no board', async () => {
    await refreshRanks();
    expect(await stat('me')).toMatchObject({
      displayName: 'Meera R.',
      listed: true,
      rankId: 'three',
      boardRankId: 'three',
      specialAdmin: true,
      bandId: 'band2',
      boardBandId: 'band2',
      chainSalesPaise: 2_000_000,
      fy: FY,
    });
    expect(await stat('a')).toMatchObject({ displayName: 'Arjun', listed: true, rankId: 'one', boardRankId: 'one', specialAdmin: false, bandId: null, boardBandId: null });
    expect(await stat('b')).toMatchObject({ displayName: 'Member', listed: true, rankId: null, boardRankId: null });
    expect(await stat('c')).toMatchObject({ displayName: 'c P.', listed: false, rankId: 'one', boardRankId: null, boardBandId: null });
  });

  it('a second run rewrites nothing; a name change is written at the next run', async () => {
    await refreshRanks();
    expect(await refreshRanks()).toMatchObject({ running: false, changedStats: 0 });
    await db.doc('users/a').update({ name: 'Arjun Mehta' });
    expect(await refreshRanks()).toMatchObject({ changedStats: 1 });
    expect(await stat('a')).toMatchObject({ displayName: 'Arjun M.' });
  });
});

describe('GET /api/me/rank: the split', () => {
  it('direct, further down and the total', async () => {
    const res = await MeRankGET(new Request('http://localhost/api/me/rank', { headers: { Authorization: 'Bearer me_token' } }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body).toMatchObject({ activeMembers: 3, directActiveMembers: 1, chainActiveMembers: 2 });
  });

  it('each caller gets only their own split', async () => {
    await refreshRanks();
    const d = await MeRankGET(new Request('http://localhost/api/me/rank', { headers: { Authorization: 'Bearer a_token' } }));
    expect((await d.json()) as Body).toMatchObject({ activeMembers: 2, directActiveMembers: 1, chainActiveMembers: 1 });
  });

  it('stored figures from before E5 (no directActiveMembers) read as 0 direct, the total further down', async () => {
    await reseed(db, COLLECTIONS, [
      ...BASE,
      ['rankRefresh', 'state', { lastRunAt: new Date(), leaseUntil: null }],
      ['teamStats', 'me', { activeMembers: 3, rankId: 'three', rankName: 'Builder' }],
    ]);
    const res = await MeRankGET(new Request('http://localhost/api/me/rank', { headers: { Authorization: 'Bearer me_token' } }));
    expect((await res.json()) as Body).toMatchObject({ activeMembers: 3, directActiveMembers: 0, chainActiveMembers: 3 });
  });
});
