import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.3 D3 — the rank reward queue, the rank settings and the Users-by-rank
 * APIs (plan A5–A7; SI-7, SI-22, SI-23, SI-25), against the Firestore emulator
 * on its own project, `demo-m63-rewards`, with the real routes.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m63-rewards', {
    super_token: 'sa1',
    admin_token: 'a1',
    client_token: 'c1',
    suspended_super_token: 'ss1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET as ListGET } from '../app/api/admin/rank-rewards/route';
import { POST as ActionPOST } from '../app/api/admin/rank-rewards/[id]/route';
import { POST as BulkPOST } from '../app/api/admin/rank-rewards/bulk/route';
import { GET as ConfigGET, POST as ConfigPOST } from '../app/api/admin/ranks-config/route';
import { GET as HistoryGET } from '../app/api/admin/ranks/history/route';
import { POST as RefreshPOST } from '../app/api/admin/ranks/refresh/route';
import { GET as UsersRanksGET } from '../app/api/admin/users/ranks/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const COLLECTIONS = [
  'users',
  'rankRewards',
  'rankUnlocks',
  'teamStats',
  'wallets',
  'walletTransactions',
  'moneySettings',
  'moneySettingsLog',
  'rankRefresh',
  'memberActivity',
];

const T = (n: number) => Timestamp.fromMillis(Date.UTC(2026, 9, 1 + n));

const USERS: Entry[] = [
  ['users', 'sa1', { roles: ['superadmin'], status: 'active', name: 'Sam Super', email: 'sam@example.com' }],
  ['users', 'ss1', { roles: ['superadmin'], status: 'suspended', name: 'Sus Super' }],
  ['users', 'a1', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
  ['users', 'ac1', { roles: ['admin', 'client'], status: 'active', name: 'Asha Both', sponsorId: null }],
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Ravi Kumar', email: 'ravi@example.com', sponsorId: 'ac1' }],
  ['users', 'c2', { roles: ['client'], status: 'suspended', name: 'Meera Shah', email: 'meera@example.com' }],
  ['users', 'c3', { roles: ['client'], status: 'active', name: 'Anil Rao', email: 'anil@example.com' }],
  ['users', 'c4', { roles: ['client'], status: 'active', name: 'Kiran Das' }],
];

const money = (name: string, minMembers: number, amountPaise: number) => ({ name, minMembers, reward: { type: 'wallet', amountPaise } });
const gift = (name: string, minMembers: number, description: string) => ({ name, minMembers, reward: { type: 'gift', description } });

const REWARDS: Entry[] = [
  ['rankRewards', 'c1_gold', { uid: 'c1', stepId: 'gold', snapshot: money('Gold', 100, 500000), status: 'pending', unlockedAt: T(3) }],
  ['rankRewards', 'c3_silver', { uid: 'c3', stepId: 'silver', snapshot: gift('Silver', 50, 'Smartwatch'), status: 'pending', unlockedAt: T(2) }],
  ['rankRewards', 'c2_gold', { uid: 'c2', stepId: 'gold', snapshot: money('Gold', 100, 500000), status: 'pending', unlockedAt: T(1) }],
  ['rankRewards', 'c3_bronze', { uid: 'c3', stepId: 'bronze', snapshot: money('Bronze', 25, 100000), status: 'credited', unlockedAt: T(0) }],
];

const auth = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));
async function read(res: Response) {
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Body };
}
const get = (handler: (r: Request) => Promise<Response>, url: string, token = 'super_token') =>
  handler(new Request(`http://localhost${url}`, { headers: auth(token) })).then(read);
const post = (handler: (r: Request) => Promise<Response>, url: string, body: unknown, token = 'super_token') =>
  handler(
    new Request(`http://localhost${url}`, {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  ).then(read);
const act = (id: string, body: Body, token = 'super_token') =>
  ActionPOST(
    new Request(`http://localhost/api/admin/rank-rewards/${id}`, {
      method: 'POST',
      headers: { ...auth(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  ).then(read);

const doc = async (path: string) => (await db.doc(path).get()).data();

beforeEach(async () => {
  await reseed(db, COLLECTIONS, [...USERS, ...REWARDS]);
});

describe('superadmin only', () => {
  it.each(['admin_token', 'client_token', 'suspended_super_token', ''])('%s is refused everywhere, with no writes', async (token) => {
    const expected = token === '' ? 401 : 403;
    expect((await get(ListGET, '/api/admin/rank-rewards', token)).status).toBe(expected);
    expect((await act('c1_gold', { action: 'approve' }, token)).status).toBe(expected);
    expect((await post(BulkPOST, '/api/admin/rank-rewards/bulk', { action: 'approve', ids: ['c1_gold'] }, token)).status).toBe(expected);
    expect((await get(ConfigGET, '/api/admin/ranks-config', token)).status).toBe(expected);
    expect((await post(ConfigPOST, '/api/admin/ranks-config', { steps: [] }, token)).status).toBe(expected);
    expect((await get(HistoryGET, '/api/admin/ranks/history', token)).status).toBe(expected);
    expect((await post(RefreshPOST, '/api/admin/ranks/refresh', {}, token)).status).toBe(expected);
    expect(await doc('rankRewards/c1_gold')).toMatchObject({ status: 'pending' });
    expect((await db.collection('walletTransactions').get()).size).toBe(0);
    expect((await db.collection('moneySettings').get()).size).toBe(0);
  });
});

describe('approve (money)', () => {
  it('credits the wallet exactly once, labelled with the rank name; a second approve is 409', async () => {
    const first = await act('c1_gold', { action: 'approve' });
    expect(first).toMatchObject({ status: 200, body: { ok: true, walletTransactionId: 'wallet_txn_rank_c1_gold' } });

    expect(await doc('walletTransactions/wallet_txn_rank_c1_gold')).toMatchObject({
      id: 'wallet_txn_rank_c1_gold',
      userId: 'c1',
      type: 'rank_reward',
      amountPaise: 500000,
      referenceId: 'c1_gold',
      label: 'Gold',
    });
    expect((await doc('wallets/c1'))?.balancePaise).toBe(500000);
    expect(await doc('rankRewards/c1_gold')).toMatchObject({ status: 'credited', decidedBy: 'sa1', walletTransactionId: 'wallet_txn_rank_c1_gold' });

    const second = await act('c1_gold', { action: 'approve' });
    expect(second).toMatchObject({ status: 409, body: { code: 'NOT_PENDING' } });
    expect((await doc('wallets/c1'))?.balancePaise).toBe(500000);
    expect((await db.collection('walletTransactions').get()).size).toBe(1);
  });

  it('a gift cannot be approved (400 WRONG_TYPE); an unknown reward is 404', async () => {
    expect(await act('c3_silver', { action: 'approve' })).toMatchObject({ status: 400, body: { code: 'WRONG_TYPE' } });
    expect(await act('nope_x', { action: 'approve' })).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    expect(await act('c1_gold', { action: 'pay' })).toMatchObject({ status: 400, body: { code: 'INVALID_ACTION' } });
  });

  it('a suspended member is refused (409 MEMBER_SUSPENDED) and nothing is paid', async () => {
    expect(await act('c2_gold', { action: 'approve' })).toMatchObject({ status: 409, body: { code: 'MEMBER_SUSPENDED' } });
    expect(await doc('rankRewards/c2_gold')).toMatchObject({ status: 'pending' });
    expect(await doc('wallets/c2')).toBeUndefined();
  });
});

describe('hand over (gift) and reject', () => {
  it('marks a gift handed over, with its note', async () => {
    expect(await act('c3_silver', { action: 'handover', note: '  Given at the Pune meeting. ' })).toMatchObject({ status: 200 });
    expect(await doc('rankRewards/c3_silver')).toMatchObject({ status: 'handed_over', note: 'Given at the Pune meeting.', decidedBy: 'sa1' });
    expect((await db.collection('walletTransactions').get()).size).toBe(0);
  });

  it('a note over 200 characters is refused; money cannot be handed over', async () => {
    expect(await act('c3_silver', { action: 'handover', note: 'x'.repeat(201) })).toMatchObject({ status: 400, body: { code: 'INVALID_NOTE' } });
    expect(await act('c1_gold', { action: 'handover' })).toMatchObject({ status: 400, body: { code: 'WRONG_TYPE' } });
  });

  it('reject needs a reason, and works for a suspended member while approve is refused', async () => {
    expect(await act('c2_gold', { action: 'reject' })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    expect(await act('c2_gold', { action: 'reject', reason: '   ' })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    expect(await act('c2_gold', { action: 'reject', reason: 'x'.repeat(201) })).toMatchObject({ status: 400 });
    expect(await act('c2_gold', { action: 'approve' })).toMatchObject({ status: 409, body: { code: 'MEMBER_SUSPENDED' } });

    expect(await act('c2_gold', { action: 'reject', reason: 'Duplicate accounts in the team.' })).toMatchObject({ status: 200 });
    expect(await doc('rankRewards/c2_gold')).toMatchObject({ status: 'rejected', reason: 'Duplicate accounts in the team.', decidedBy: 'sa1' });
    expect(await act('c2_gold', { action: 'reject', reason: 'Again' })).toMatchObject({ status: 409, body: { code: 'NOT_PENDING' } });
  });
});

describe('bulk', () => {
  it('runs each item on its own and reports ok, suspended, already handled and wrong type', async () => {
    const { status, body } = await post(BulkPOST, '/api/admin/rank-rewards/bulk', {
      action: 'approve',
      ids: ['c1_gold', 'c2_gold', 'c3_bronze', 'c3_silver'],
    });
    expect(status).toBe(200);
    expect(body).toEqual({
      results: [
        { id: 'c1_gold', ok: true },
        { id: 'c2_gold', ok: false, code: 'MEMBER_SUSPENDED' },
        { id: 'c3_bronze', ok: false, code: 'NOT_PENDING' },
        { id: 'c3_silver', ok: false, code: 'WRONG_TYPE' },
      ],
      succeeded: 1,
      failed: 3,
    });
    expect((await doc('wallets/c1'))?.balancePaise).toBe(500000);
  });

  it('bulk hand-over shares one note', async () => {
    const { body } = await post(BulkPOST, '/api/admin/rank-rewards/bulk', { action: 'handover', ids: ['c3_silver'], note: 'Courier' });
    expect(body).toMatchObject({ succeeded: 1, failed: 0 });
    expect(await doc('rankRewards/c3_silver')).toMatchObject({ status: 'handed_over', note: 'Courier' });
  });

  it.each([
    ['no ids', { action: 'approve', ids: [] }, 'INVALID_IDS'],
    ['duplicate ids', { action: 'approve', ids: ['c1_gold', 'c1_gold'] }, 'INVALID_IDS'],
    ['101 ids', { action: 'approve', ids: Array.from({ length: 101 }, (_, i) => `x_${i}`) }, 'INVALID_IDS'],
    ['a slash in an id', { action: 'approve', ids: ['a/b'] }, 'INVALID_IDS'],
    ['reject in bulk', { action: 'reject', ids: ['c1_gold'] }, 'INVALID_ACTION'],
  ])('refuses %s (400)', async (_name, body, code) => {
    expect(await post(BulkPOST, '/api/admin/rank-rewards/bulk', body)).toMatchObject({ status: 400, body: { code } });
  });
});

describe('the queue list', () => {
  it('newest unlocked first, with the member and the tab counts', async () => {
    const { status, body } = await get(ListGET, '/api/admin/rank-rewards');
    expect(status).toBe(200);
    const rows = body.rewards as Body[];
    expect(rows.map((r) => r.id)).toEqual(['c1_gold', 'c3_silver', 'c2_gold', 'c3_bronze']);
    expect(rows[0]).toMatchObject({
      uid: 'c1',
      status: 'pending',
      snapshot: { name: 'Gold', reward: { type: 'wallet', amountPaise: 500000 } },
      member: { name: 'Ravi Kumar', email: 'ravi@example.com', status: 'active' },
    });
    expect(rows[2]).toMatchObject({ member: { name: 'Meera Shah', status: 'suspended' } });
    expect(body.counts).toEqual({ all: 4, pending: 3, credited: 1, handed_over: 0, rejected: 0 });
    expect(body.nextCursor).toBeNull();
  });

  it('filters by status, and by type within a status', async () => {
    const pending = await get(ListGET, '/api/admin/rank-rewards?status=pending');
    expect((pending.body.rewards as Body[]).map((r) => r.id)).toEqual(['c1_gold', 'c3_silver', 'c2_gold']);
    const gifts = await get(ListGET, '/api/admin/rank-rewards?status=pending&type=gift');
    expect((gifts.body.rewards as Body[]).map((r) => r.id)).toEqual(['c3_silver']);
    expect(gifts.body.counts).toEqual({ all: 1, pending: 1, credited: 0, handed_over: 0, rejected: 0 });
  });

  it.each([
    ['?status=paid', 'INVALID_STATUS'],
    ['?status=pending&type=cash', 'INVALID_TYPE'],
    ['?type=gift', 'TYPE_NEEDS_STATUS'],
    ['?cursor=nope', 'INVALID_CURSOR'],
    ['?limit=0', 'INVALID_LIMIT'],
  ])('%s is 400 %s', async (query, code) => {
    expect(await get(ListGET, `/api/admin/rank-rewards${query}`)).toMatchObject({ status: 400, body: { code } });
  });

  it('pages 25 at a time with a cursor (I-42)', async () => {
    const many: Entry[] = Array.from({ length: 30 }, (_, i) => [
      'rankRewards',
      `c1_s${String(i).padStart(2, '0')}`,
      { uid: 'c1', stepId: `s${i}`, snapshot: money(`S${i}`, i + 1, 100), status: 'pending', unlockedAt: T(i) },
    ]);
    await reseed(db, COLLECTIONS, [...USERS, ...many]);
    const first = await get(ListGET, '/api/admin/rank-rewards?status=pending');
    expect((first.body.rewards as Body[]).length).toBe(25);
    expect((first.body.rewards as Body[])[0].id).toBe('c1_s29');
    expect(first.body.nextCursor).toBe('c1_s05');
    const second = await get(ListGET, `/api/admin/rank-rewards?status=pending&cursor=${first.body.nextCursor}`);
    expect((second.body.rewards as Body[]).map((r) => r.id)).toEqual(['c1_s04', 'c1_s03', 'c1_s02', 'c1_s01', 'c1_s00']);
    expect(second.body.nextCursor).toBeNull();
    expect(first.body.counts).toMatchObject({ all: 30, pending: 30 });
  });
});

describe('rank settings', () => {
  const BRONZE = { name: 'Bronze', minMembers: 25, reward: { type: 'wallet', amountPaise: 100000 } };

  it('saves valid steps with server ids, logs the change, and lists it in the history', async () => {
    const saved = await post(ConfigPOST, '/api/admin/ranks-config', { steps: [BRONZE] });
    expect(saved.status).toBe(200);
    const steps = saved.body.steps as Body[];
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject(BRONZE);
    expect(steps[0].id).toMatch(/^s_[0-9a-f]{12}$/);

    const got = await get(ConfigGET, '/api/admin/ranks-config');
    expect(got.body.steps).toEqual(steps);
    expect(got.body.refresh).toEqual({ running: false, lastRunAt: null, lastResult: null });

    const log = await db.collection('moneySettingsLog').get();
    expect(log.size).toBe(1);
    expect(log.docs[0].data()).toMatchObject({ setting: 'ranks', before: null, after: { steps }, byUid: 'sa1' });

    // An edit keeps the id; the history lists newest first, with the changes.
    await post(ConfigPOST, '/api/admin/ranks-config', { steps: [{ ...steps[0], minMembers: 20 }] });
    const history = await get(HistoryGET, '/api/admin/ranks/history');
    const entries = history.body.entries as Array<Body & { changes: { added: unknown[]; changed: Array<{ fields: unknown[] }> } }>;
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ byUid: 'sa1', byName: 'Sam Super' });
    expect(entries[0].changes.changed[0].fields).toEqual([{ field: 'minMembers', before: 25, after: 20 }]);
    expect(entries[1].changes.added).toHaveLength(1);
    expect(history.body.nextCursor).toBeNull();

    const paged = await get(HistoryGET, '/api/admin/ranks/history?limit=1');
    expect(paged.body.nextCursor).toBe((paged.body.entries as Body[])[0].id);
  });

  it('invalid steps are 400 INVALID_STEPS with field errors, and nothing is saved', async () => {
    const { status, body } = await post(ConfigPOST, '/api/admin/ranks-config', {
      steps: [{ name: '', minMembers: 0, reward: { type: 'wallet', amountPaise: 150 } }],
    });
    expect(status).toBe(400);
    expect(body.code).toBe('INVALID_STEPS');
    expect(body.fieldErrors).toEqual({
      '0.name': 'Add a name.',
      '0.minMembers': 'Enter a whole number of members, 1 or more.',
      '0.reward.amountPaise': 'Enter whole rupees, no paise.',
    });
    expect((await db.collection('moneySettings').get()).size).toBe(0);
  });

  it('dryRun counts the members a new or lowered step would unlock, and saves nothing', async () => {
    await reseed(db, COLLECTIONS, [
      ...USERS,
      ['moneySettings', 'ranks', { steps: [{ id: 'b', ...BRONZE }] }],
      ['teamStats', 'c1', { activeMembers: 30, rankId: 'b', rankName: 'Bronze' }],
      ['teamStats', 'c3', { activeMembers: 22, rankId: null, rankName: null }],
      ['teamStats', 'c4', { activeMembers: 10, rankId: null, rankName: null }],
      ['rankUnlocks', 'c1_b', { uid: 'c1', stepId: 'b' }],
    ]);
    const { status, body } = await post(ConfigPOST, '/api/admin/ranks-config?dryRun=1', {
      steps: [
        { id: 'b', ...BRONZE, minMembers: 20 },
        { name: 'Starter', minMembers: 10, reward: { type: 'gift', description: 'Cap' } },
      ],
    });
    expect(status).toBe(200);
    const byName = Object.fromEntries((body.newlyUnlockingByStep as Array<{ name: string; members: number }>).map((s) => [s.name, s.members]));
    expect(byName).toEqual({ Bronze: 1, Starter: 3 });
    expect((body.changes as { added: unknown[] }).added).toHaveLength(1);
    expect((await doc('moneySettings/ranks'))?.steps).toEqual([{ id: 'b', ...BRONZE }]);
    expect((await db.collection('moneySettingsLog').get()).size).toBe(0);
  });
});

describe('Update now', () => {
  it('runs the refresh; a held lease is 409 REFRESH_RUNNING', async () => {
    const ok = await post(RefreshPOST, '/api/admin/ranks/refresh', {});
    expect(ok).toMatchObject({ status: 200, body: { users: USERS.length, newUnlocks: 0 } });

    await db.doc('rankRefresh/state').set({ leaseUntil: Timestamp.fromMillis(Date.now() + 60_000), leaseId: 'x' });
    expect(await post(RefreshPOST, '/api/admin/ranks/refresh', {})).toMatchObject({ status: 409, body: { code: 'REFRESH_RUNNING' } });
  });
});

describe('Users by rank (admin and superadmin)', () => {
  beforeEach(async () => {
    await reseed(db, COLLECTIONS, [
      ...USERS,
      ['teamStats', 'c1', { activeMembers: 30, rankId: 'b', rankName: 'Bronze' }],
      ['teamStats', 'c4', { activeMembers: 26, rankId: 'b', rankName: 'Bronze' }],
      ['teamStats', 'ac1', { activeMembers: 40, rankId: 'b', rankName: 'Bronze' }],
      ['teamStats', 'c3', { activeMembers: 2, rankId: null, rankName: null }],
      ['teamStats', 'gone', { activeMembers: 50, rankId: 'b', rankName: 'Bronze' }],
    ]);
  });

  it('a superadmin sees everyone holding the rank, joined to their user rows', async () => {
    const { status, body } = await get(UsersRanksGET, '/api/admin/users/ranks?rankId=b');
    expect(status).toBe(200);
    const rows = body.users as Body[];
    expect(rows.map((r) => r.uid)).toEqual(['ac1', 'c1', 'c4']); // document-id order; "gone" has no user
    expect(rows[1]).toMatchObject({ name: 'Ravi Kumar', sponsorName: 'Asha Both', activeMembers: 30, rankId: 'b', rankName: 'Bronze' });
  });

  it('an admin sees client accounts only; "none" lists members without a rank', async () => {
    const admin = await get(UsersRanksGET, '/api/admin/users/ranks?rankId=b', 'admin_token');
    expect((admin.body.users as Body[]).map((r) => r.uid)).toEqual(['c1', 'c4']);
    const none = await get(UsersRanksGET, '/api/admin/users/ranks?rankId=none');
    expect((none.body.users as Body[]).map((r) => r.uid)).toEqual(['c3']);
  });

  it('pages by teamStats id; a client is refused; rankId is required', async () => {
    const first = await get(UsersRanksGET, '/api/admin/users/ranks?rankId=b&limit=2');
    expect((first.body.users as Body[]).map((r) => r.uid)).toEqual(['ac1', 'c1']);
    expect(first.body.nextCursor).toBe('c1');
    const second = await get(UsersRanksGET, `/api/admin/users/ranks?rankId=b&limit=2&cursor=c1`);
    expect((second.body.users as Body[]).map((r) => r.uid)).toEqual(['c4']); // "gone" skipped
    expect(second.body.nextCursor).toBeNull();
    expect((await get(UsersRanksGET, '/api/admin/users/ranks?rankId=b', 'client_token')).status).toBe(403);
    expect(await get(UsersRanksGET, '/api/admin/users/ranks')).toMatchObject({ status: 400, body: { code: 'INVALID_RANK' } });
  });
});

describe('firestore.indexes.json', () => {
  it('declares the two rank queue indexes from D0', () => {
    const indexes = JSON.parse(readFileSync(resolve(__dirname, '../firestore.indexes.json'), 'utf8')).indexes as Array<{
      collectionGroup: string;
      fields: Array<{ fieldPath: string; order: string }>;
    }>;
    const sig = (i: (typeof indexes)[number]) => `${i.collectionGroup}: ${i.fields.map((f) => `${f.fieldPath} ${f.order}`).join(', ')}`;
    const all = indexes.map(sig);
    expect(all).toContain('rankRewards: status ASCENDING, unlockedAt DESCENDING');
    expect(all).toContain('rankRewards: status ASCENDING, snapshot.reward.type ASCENDING, unlockedAt DESCENDING');
    expect(all.filter((s) => s.startsWith('rankRewards:'))).toHaveLength(2);
  });
});
