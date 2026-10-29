import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.3 D4 — the server side of the rank pages, against the Firestore emulator
 * on its own project, `demo-m63-ranks-reports`:
 * - the "ranks" report sections (UX §2.10): superadmin and member;
 * - the Users list's rank fields and the filter's step list (UX §2.5).
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m63-ranks-reports', {
    super_token: 'sa',
    admin_token: 'ad',
    client_token: 'c1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET as AdminReportsGET } from '../app/api/admin/reports/route';
import { GET as MeReportsGET } from '../app/api/me/reports/route';
import { GET as UsersRanksGET } from '../app/api/admin/users/ranks/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const IST = (d: string) => Timestamp.fromMillis(Date.parse(`${d}T12:00:00+05:30`));
const FROM = '2026-09-01';
const TO = '2026-09-30';

const STEPS = [
  { id: 'b', name: 'Bronze', minMembers: 2, reward: { type: 'wallet', amountPaise: 100000 } },
  { id: 's', name: 'Silver', minMembers: 5, reward: { type: 'gift', description: 'Cap' } },
];
const snap = (i: number) => ({ name: STEPS[i].name, minMembers: STEPS[i].minMembers, reward: STEPS[i].reward });

const ENTRIES: Entry[] = [
  ['users', 'sa', { roles: ['superadmin'], status: 'active', name: 'Sam' }],
  ['users', 'ad', { roles: ['admin'], status: 'active', name: 'Ada' }],
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Ravi', sponsorId: null }],
  ['users', 'c2', { roles: ['client'], status: 'active', name: 'Meera', sponsorId: 'c1' }],
  ['moneySettings', 'ranks', { steps: STEPS }],
  ['teamStats', 'c1', { activeMembers: 6, rankId: 's', rankName: 'Silver' }],
  ['teamStats', 'c2', { activeMembers: 0, rankId: null, rankName: null }],
  // c1 unlocked Bronze (credited in the period) and Silver (waiting); c2's old "Starter" was not approved.
  ['rankRewards', 'c1_b', { uid: 'c1', stepId: 'b', snapshot: snap(0), status: 'credited', unlockedAt: IST('2026-09-05'), decidedAt: IST('2026-09-06') }],
  ['rankRewards', 'c1_s', { uid: 'c1', stepId: 's', snapshot: snap(1), status: 'pending', unlockedAt: IST('2026-09-20') }],
  ['rankRewards', 'c2_x', { uid: 'c2', stepId: 'x', snapshot: { name: 'Starter', minMembers: 1, reward: { type: 'wallet', amountPaise: 5000 } }, status: 'rejected', unlockedAt: IST('2026-08-10'), decidedAt: IST('2026-09-10'), reason: 'No' }],
];

const call = async (handler: (r: Request) => Promise<Response>, url: string, token: string) => {
  const res = await handler(new Request(`http://localhost${url}`, { headers: { Authorization: `Bearer ${token}` } }));
  return { status: res.status, body: (await res.json()) as Body };
};
const section = (s: string) => `?section=${s}&from=${FROM}&to=${TO}`;

beforeEach(async () => {
  await reseed(db, ['users', 'moneySettings', 'teamStats', 'rankRewards'], ENTRIES);
});

describe('the admin "ranks" section (superadmin only, SI-14)', () => {
  it('counts unlocks and decisions in the period, what waits now, and each rank in step order', async () => {
    const { status, body } = await call(AdminReportsGET, `/api/admin/reports${section('ranks')}`, 'super_token');
    expect(status).toBe(200);
    expect(body.data).toEqual({
      unlocked: 2,
      credited: { count: 1, amountPaise: 100000 },
      handedOver: 0,
      rejected: 1,
      waitingNow: { count: 1, amountPaise: 0 },
      byRank: [
        { stepId: 'b', name: 'Bronze', unlocked: 1, creditedPaise: 100000, handedOver: 0, rejected: 0, waiting: 0 },
        { stepId: 's', name: 'Silver', unlocked: 1, creditedPaise: 0, handedOver: 0, rejected: 0, waiting: 1 },
        { stepId: 'x', name: 'Starter', unlocked: 0, creditedPaise: 0, handedOver: 0, rejected: 1, waiting: 0 },
      ],
    });
  });

  it('an admin gets 403 for it', async () => {
    expect((await call(AdminReportsGET, `/api/admin/reports${section('ranks')}`, 'admin_token')).status).toBe(403);
  });
});

describe('the member "ranks" section (the caller only)', () => {
  it('their team, rank, next step and the ranks unlocked in the period with each status', async () => {
    const { status, body } = await call(MeReportsGET, `/api/me/reports${section('ranks')}`, 'client_token');
    expect(status).toBe(200);
    expect(body.data).toEqual({
      activeMembers: 6,
      rank: { id: 's', name: 'Silver' },
      next: null,
      unlockedInPeriod: [
        { id: 'c1_s', stepId: 's', name: 'Silver', status: 'pending' },
        { id: 'c1_b', stepId: 'b', name: 'Bronze', status: 'credited' },
      ],
    });
  });
});

describe('the Users list (UX §2.5)', () => {
  it('?uids= gives each row its rank and team count; a user without teamStats gets the empty values', async () => {
    const { status, body } = await call(UsersRanksGET, '/api/admin/users/ranks?uids=c1,c2,sa,nobody', 'super_token');
    expect(status).toBe(200);
    expect(body).toEqual({
      stats: {
        c1: { activeMembers: 6, rankId: 's', rankName: 'Silver' },
        c2: { activeMembers: 0, rankId: null, rankName: null },
        sa: { activeMembers: 0, rankId: null, rankName: null },
      },
    });
  });

  it('?uids= keeps a plain admin to client accounts, and refuses a bad list', async () => {
    const { body } = await call(UsersRanksGET, '/api/admin/users/ranks?uids=c1,sa,ad', 'admin_token');
    expect(Object.keys(body.stats as Body)).toEqual(['c1']);
    const tooMany = Array.from({ length: 101 }, (_, i) => `u${i}`).join(',');
    expect((await call(UsersRanksGET, `/api/admin/users/ranks?uids=${tooMany}`, 'super_token')).status).toBe(400);
    expect((await call(UsersRanksGET, '/api/admin/users/ranks?uids=a/b', 'super_token')).status).toBe(400);
    expect((await call(UsersRanksGET, '/api/admin/users/ranks?uids=c1', 'client_token')).status).toBe(403);
  });

  it('the filter\'s step list: ids, names and sizes only — never the rewards — for admins too', async () => {
    const { status, body } = await call(UsersRanksGET, '/api/admin/users/ranks?steps=1', 'admin_token');
    expect(status).toBe(200);
    expect(body).toEqual({
      steps: [
        { id: 'b', name: 'Bronze', minMembers: 2 },
        { id: 's', name: 'Silver', minMembers: 5 },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('amountPaise');
  });
});
