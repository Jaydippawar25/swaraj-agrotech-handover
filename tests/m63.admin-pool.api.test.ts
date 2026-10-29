import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.3 D6 — the Special admin pool APIs (plan B1–B4; SI-7, SI-23, SI-24,
 * SI-25), against the Firestore emulator on its own project,
 * `demo-m63-admin-pool`, with the real routes.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m63-admin-pool', {
    super_token: 'sa1',
    admin_token: 'a1',
    client_token: 'c1',
    ac1_token: 'ac1',
    ac2_token: 'ac2',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { completedMonths, DEFAULT_SETTINGS } from '../lib/admin-pool/config';
import { fyOf } from '../lib/fy';
import { GET as ConfigGET, POST as ConfigPOST } from '../app/api/admin/admin-pool-config/route';
import { GET as HistoryGET } from '../app/api/admin/admin-pool-config/history/route';
import { GET as AdminsGET } from '../app/api/admin/admin-pool/special-admins/route';
import { GET as RunsGET } from '../app/api/admin/admin-pool/runs/route';
import { DELETE as RunDELETE, GET as RunGET, POST as RunPOST } from '../app/api/admin/admin-pool/runs/[month]/route';
import { GET as MeRankGET } from '../app/api/me/rank/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const COLLECTIONS = [
  'users',
  'sellerTotals',
  'sellerYearTotals',
  'moneySettings',
  'moneySettingsLog',
  'adminPoolRuns',
  'wallets',
  'walletTransactions',
  'rankRefresh',
  'teamStats',
  'rankRewards',
  'rankUnlocks',
  'memberActivity',
];

const LAST = completedMonths(Date.now(), 1)[0];

const user = (uid: string, roles: string[], extra: Record<string, unknown> = {}): Entry => [
  'users',
  uid,
  { roles, status: 'active', name: uid.toUpperCase(), email: `${uid}@example.com`, ...extra },
];
// M6.4 E4 (pre-approved, plan §6.2): eligibility is on this financial year's
// chain sales — the year's totals and the `teamStats` the rank refresh writes
// from them. ac2 has none this year, so it is below the ₹1 threshold.
const FY = fyOf(Date.now());
const sales = (uid: string, rupees: number): Entry[] => [
  ['sellerYearTotals', `${FY}_${uid}`, { fy: FY, sellerId: uid, deliveredSalesPaise: rupees * 100, deliveredOrders: 1 }],
  ['teamStats', uid, { activeMembers: 0, rankId: null, rankName: null, fy: FY, chainSalesPaise: rupees * 100 }],
];

/** ac1 and ac4 qualify by the threshold (₹1 default); ac2 has no chain sales this year; ac3 is suspended; a1 is admin only. */
const BASE: Entry[] = [
  user('sa1', ['superadmin']),
  user('a1', ['admin']),
  user('c1', ['client']),
  user('ac1', ['admin', 'client']),
  user('ac2', ['admin', 'client']),
  user('ac3', ['admin', 'client'], { status: 'suspended' }),
  user('ac4', ['admin', 'client']),
  user('sx', ['superadmin', 'admin', 'client']),
  ...sales('ac1', 200_000),
  ...sales('ac3', 300_000),
  ...sales('ac4', 150_000),
  ...sales('sx', 900_000),
];

const auth = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));
async function read(res: Response) {
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Body };
}
const get = (handler: (r: Request) => Promise<Response>, url: string, token = 'super_token') =>
  handler(new Request(`http://localhost${url}`, { headers: auth(token) })).then(read);
const post = (handler: (r: Request) => Promise<Response>, url: string, body: unknown, token = 'super_token') =>
  handler(new Request(`http://localhost${url}`, { method: 'POST', headers: { ...auth(token), 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).then(read);
const runCall = (method: 'GET' | 'POST' | 'DELETE', month: string, body?: unknown, token = 'super_token') => {
  const req = new Request(`http://localhost/api/admin/admin-pool/runs/${month}`, {
    method,
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const ctx = { params: Promise.resolve({ month }) };
  return (method === 'GET' ? RunGET(req, ctx) : method === 'POST' ? RunPOST(req, ctx) : RunDELETE(req, ctx)).then(read);
};
const config = (body: Body, token = 'super_token') => post(ConfigPOST, '/api/admin/admin-pool-config', body, token);
const wallets = async () => (await db.collection('walletTransactions').get()).docs.map((d) => ({ id: d.id, ...d.data() }));

beforeEach(async () => {
  await reseed(db, COLLECTIONS, BASE);
});

describe('superadmin only', () => {
  it.each(['admin_token', 'client_token', 'ac1_token', ''])('%s is refused, with nothing written', async (token) => {
    const expected = token === '' ? 401 : 403;
    expect((await get(ConfigGET, '/api/admin/admin-pool-config', token)).status).toBe(expected);
    expect((await config({ action: 'add', uid: 'ac2', entryAction: 'include', reason: 'x' }, token)).status).toBe(expected);
    expect((await get(HistoryGET, '/api/admin/admin-pool-config/history', token)).status).toBe(expected);
    expect((await get(AdminsGET, '/api/admin/admin-pool/special-admins', token)).status).toBe(expected);
    expect((await get(RunsGET, '/api/admin/admin-pool/runs', token)).status).toBe(expected);
    expect((await runCall('GET', LAST, undefined, token)).status).toBe(expected);
    expect((await runCall('POST', LAST, { action: 'save', netProfitRupees: '10000', percent: '6.5' }, token)).status).toBe(expected);
    expect((await runCall('DELETE', LAST, undefined, token)).status).toBe(expected);
    expect((await db.collection('adminPoolRuns').get()).size).toBe(0);
    expect((await db.collection('moneySettings').get()).size).toBe(0);
  });
});

describe('who is a Special admin (plan B2)', () => {
  it('admin + client, active, not superadmin, at or above the threshold; the defaults apply', async () => {
    const { body } = await get(AdminsGET, '/api/admin/admin-pool/special-admins');
    const rows = body.specialAdmins as Body[];
    expect(rows.map((r) => [r.uid, r.why, r.chainSalesPaise])).toEqual([
      ['ac1', 'rule', 20_000_000],
      ['ac4', 'rule', 15_000_000],
    ]);
    expect(rows[0]).toMatchObject({ name: 'AC1', roles: ['admin', 'client'], status: 'active' });
    expect(body.excluded).toEqual([]);
    const cfg = await get(ConfigGET, '/api/admin/admin-pool-config');
    expect(cfg.body.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('a hand include admits someone below the rule; a hand exclude removes a high seller and lists them as not counted', async () => {
    expect((await config({ action: 'add', uid: 'ac2', entryAction: 'include', reason: 'Founding partner' })).status).toBe(200);
    expect((await config({ action: 'add', uid: 'ac4', entryAction: 'exclude', reason: 'Leaving' })).status).toBe(200);
    const { body } = await get(AdminsGET, '/api/admin/admin-pool/special-admins');
    expect((body.specialAdmins as Body[]).map((r) => [r.uid, r.why])).toEqual([
      ['ac1', 'rule'],
      ['ac2', 'manual'],
    ]);
    expect((body.excluded as Body[]).map((r) => [r.uid, r.reason])).toEqual([['ac4', 'Leaving']]);
  });

  it('more than 200 Special admins is 422 TOO_MANY_SPECIAL_ADMINS', async () => {
    const many: Entry[] = [];
    for (let i = 0; i < 199; i++) {
      many.push(user(`m${String(i).padStart(3, '0')}`, ['admin', 'client']));
      many.push(...sales(`m${String(i).padStart(3, '0')}`, 100_000));
    }
    await reseed(db, COLLECTIONS, [...BASE, ...many]);
    expect(await get(AdminsGET, '/api/admin/admin-pool/special-admins')).toMatchObject({ status: 422, body: { code: 'TOO_MANY_SPECIAL_ADMINS' } });
  });
});

// M6.4 E4 (pre-approved, plan §6.2): the monthly flow is retired. Saving,
// previewing, approving and discarding a month are 410 with nothing written;
// the yearly pool is tested in m64.year-pool.api.test.ts.
describe('the monthly runs are read-only (M6.4 plan §2.4.5)', () => {
  const retired = { status: 410, body: { code: 'MONTHLY_POOL_RETIRED', error: 'Monthly pool runs were replaced by the yearly pool in M6.4.' } };

  it('save, preview, approve and discard are 410 MONTHLY_POOL_RETIRED, and nothing is written', async () => {
    await config({ action: 'add', uid: 'ac2', entryAction: 'include', reason: 'Founding partner' });
    const logBefore = (await db.collection('moneySettingsLog').get()).size;
    expect(await runCall('POST', LAST, { action: 'save', netProfitRupees: '10,000', percent: '6.5' })).toMatchObject(retired);
    expect(await runCall('POST', LAST, { action: 'preview' })).toMatchObject(retired);
    expect(await runCall('POST', LAST, { action: 'approve', version: 2 })).toMatchObject(retired);
    expect(await runCall('DELETE', LAST)).toMatchObject(retired);
    expect((await db.collection('adminPoolRuns').get()).size).toBe(0);
    expect(await wallets()).toEqual([]);
    expect((await db.collection('moneySettingsLog').get()).size).toBe(logBefore);
  });

  it('a past run stays readable and listed, and is never changed or discarded', async () => {
    const run = {
      month: LAST,
      status: 'approved',
      netProfitPaise: 1_000_000,
      bp: 650,
      version: 3,
      shares: [{ uid: 'ac1', name: 'AC1', sharePaise: 21_666, why: 'rule' }],
      payTotalPaise: 21_666,
      approvedBy: 'sa1',
    };
    await db.doc(`adminPoolRuns/${LAST}`).set(run);
    expect(await runCall('GET', LAST)).toMatchObject({ status: 200, body: { run: { month: LAST, status: 'approved', payTotalPaise: 21_666 } } });
    const list = await get(RunsGET, '/api/admin/admin-pool/runs');
    expect(list.body).toMatchObject({ latestUnpaid: null, completedMonths: completedMonths(Date.now(), 12) });
    expect((list.body.runs as Body[])[0]).toMatchObject({ month: LAST, status: 'approved', approvedByName: 'SA1' });
    expect(await runCall('POST', LAST, { action: 'save', netProfitRupees: '1', percent: '6' })).toMatchObject(retired);
    expect(await runCall('DELETE', LAST)).toMatchObject(retired);
    expect((await db.doc(`adminPoolRuns/${LAST}`).get()).data()).toEqual(run);
  });
});

describe('settings and the change log (SI-25)', () => {
  it('rules are saved in basis points and logged', async () => {
    // M6.4 E4 (pre-approved, plan §6.2): the yearly rules' shape.
    expect((await config({ action: 'rules', poolPercent: '12.5', minChainSalesRupees: '1,50,000' })).status).toBe(200);
    const cfg = await get(ConfigGET, '/api/admin/admin-pool-config');
    expect(cfg.body.settings).toMatchObject({ poolBp: 1250, minChainSalesPaise: 15_000_000 });
    expect(await config({ action: 'rules', poolPercent: '0', minChainSalesRupees: '0' })).toMatchObject({ status: 400, body: { code: 'INVALID_SETTINGS' } });
  });

  it('a removal needs a reason, which goes into the log; an add records its reason too', async () => {
    await config({ action: 'add', uid: 'ac2', entryAction: 'include', reason: 'Founding partner' });
    expect(await config({ action: 'add', uid: 'ac2', entryAction: 'exclude', reason: 'Again' })).toMatchObject({ status: 409, body: { code: 'ALREADY_LISTED' } });
    expect(await config({ action: 'remove', uid: 'ac2', reason: '   ' })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    expect(await config({ action: 'remove', uid: 'ac2' })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    expect((await config({ action: 'remove', uid: 'ac2', reason: 'Stayed on the old terms' })).status).toBe(200);
    expect(await config({ action: 'remove', uid: 'ac2', reason: 'x' })).toMatchObject({ status: 404, body: { code: 'NOT_LISTED' } });

    const history = await get(HistoryGET, '/api/admin/admin-pool-config/history');
    const entries = history.body.entries as Array<Body & { names: Record<string, string> }>;
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ reason: 'Stayed on the old terms', byName: 'SA1' });
    expect(entries[0].names).toEqual({ ac2: 'AC2' });
    expect(entries[1]).toMatchObject({ reason: 'Founding partner' });
    const log = await db.collection('moneySettingsLog').get();
    expect(log.docs.every((d) => d.data().setting === 'adminPool' && d.data().byUid === 'sa1')).toBe(true);
  });

  it('an unknown user cannot be added', async () => {
    expect(await config({ action: 'add', uid: 'nobody', entryAction: 'include', reason: 'x' })).toMatchObject({ status: 404, body: { code: 'USER_NOT_FOUND' } });
  });
});

describe('GET /api/me/rank — the Special admin flag', () => {
  // M6.4 E4 (pre-approved): the flag follows this year's chain sales in teamStats.
  it('true for a qualifying admin + client, false for one below the threshold', async () => {
    const yes = await get(MeRankGET, '/api/me/rank', 'ac1_token');
    expect(yes).toMatchObject({ status: 200, body: { specialAdmin: true } });
    const no = await get(MeRankGET, '/api/me/rank', 'ac2_token');
    expect(no).toMatchObject({ status: 200, body: { specialAdmin: false } });
    await config({ action: 'add', uid: 'ac2', entryAction: 'include', reason: 'Founding partner' });
    expect(await get(MeRankGET, '/api/me/rank', 'ac2_token')).toMatchObject({ body: { specialAdmin: true } });
  });
});
