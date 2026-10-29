import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E4 — the yearly Special admin pool (plan §2.4.4, decision 5; SI-7,
 * SI-32), against the Firestore emulator on its own project,
 * `demo-m64-year-pool`, through the real routes.
 *
 * The fixture reproduces the worked example of plan §6.3 through the API: a
 * net profit of ₹12,34,567 at 10%, bands of 10/15/20/25/30%, and Special
 * admins 3, 0, 2, 1, 4 per band by their chain sales for the last completed
 * financial year.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-year-pool', {
    super_token: 'sa1',
    admin_token: 'a1',
    sus_token: 'sas',
    u7_token: 'u7',
    u11_token: 'u11',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { fyOf, lastCompletedFy, previousFy } from '../lib/fy';
import { DEFAULT_BANDS } from '../lib/admin-pool/config';
import { poolNotRunYear } from '../lib/admin-pool/years-server';
import { GET as YearsGET } from '../app/api/admin/admin-pool/years/route';
import { DELETE as YearDELETE, GET as YearGET, POST as YearPOST } from '../app/api/admin/admin-pool/years/[fy]/route';
import { DELETE as RunDELETE, POST as RunPOST } from '../app/api/admin/admin-pool/runs/[month]/route';
import { POST as ConfigPOST } from '../app/api/admin/admin-pool-config/route';
import { PATCH as UserPATCH } from '../app/api/admin/users/[uid]/route';
import { GET as MeRankGET } from '../app/api/me/rank/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const FY = lastCompletedFy(Date.now());
const OLDER = previousFy(FY);
const CURRENT = fyOf(Date.now());

const COLLECTIONS = [
  'users',
  'sellerYearTotals',
  'moneySettings',
  'moneySettingsLog',
  'adminPoolYears',
  'adminPoolRuns',
  'wallets',
  'walletTransactions',
  'chainSalesInputs',
  'teamStats',
  'rankRefresh',
  'rankUnlocks',
  'rankRewards',
  'memberActivity',
];

const ALLOC = [1000, 1500, 2000, 2500, 3000];
const BANDS = DEFAULT_BANDS.map((b, i) => ({ ...b, allocationBp: ALLOC[i] }));
const SETTINGS = { poolBp: 1000, minChainSalesPaise: 100, bands: BANDS, bandsConfirmed: true, manual: [] };

const user = (uid: string, roles: string[], extra: Record<string, unknown> = {}): Entry => [
  'users',
  uid,
  { roles, status: 'active', name: uid.toUpperCase(), email: `${uid}@example.com`, sponsorId: null, ...extra },
];
const sold = (uid: string, rupees: number, fy = FY): Entry => [
  'sellerYearTotals',
  `${fy}_${uid}`,
  { fy, sellerId: uid, deliveredSalesPaise: rupees * 100, deliveredOrders: 1 },
];

/**
 * Bands by chain sales for FY: u1–u3 band 1 (u1's ₹5,000 plus c1's ₹1,000
 * below it), nobody in band 2, u4–u5 band 3, u6 band 4, u7–u10 band 5. u11
 * has no sales that year; a1 is admin only; sa1 is the superadmin.
 */
const BASE: Entry[] = [
  user('sa1', ['superadmin']),
  user('sas', ['superadmin'], { status: 'suspended' }),
  user('a1', ['admin']),
  ...['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9', 'u10', 'u11'].map((u) => user(u, ['admin', 'client'])),
  user('c1', ['client'], { sponsorId: 'u1' }),
  sold('u1', 5_000),
  sold('c1', 1_000),
  sold('u2', 5_000),
  sold('u3', 5_000),
  sold('u4', 30_000),
  sold('u5', 30_000),
  sold('u6', 60_000),
  sold('u7', 80_000),
  sold('u8', 80_000),
  sold('u9', 80_000),
  sold('u10', 80_000),
  ['moneySettings', 'adminPool', SETTINGS],
];

const SHARE: Record<string, number> = {
  u1: 411_522,
  u2: 411_522,
  u3: 411_522,
  u4: 1_234_567,
  u5: 1_234_567,
  u6: 3_086_417,
  u7: 925_925,
  u8: 925_925,
  u9: 925_925,
  u10: 925_925,
};

const auth = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));
async function read(res: Response) {
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Body };
}
const yearCall = (method: 'GET' | 'POST' | 'DELETE', fy: string, body?: unknown, token = 'super_token', raw?: string) => {
  const req = new Request(`http://localhost/api/admin/admin-pool/years/${fy}`, {
    method,
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    ...(raw !== undefined ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const ctx = { params: Promise.resolve({ fy }) };
  return (method === 'GET' ? YearGET(req, ctx) : method === 'POST' ? YearPOST(req, ctx) : YearDELETE(req, ctx)).then(read);
};
const years = (token = 'super_token') => YearsGET(new Request('http://localhost/api/admin/admin-pool/years', { headers: auth(token) })).then(read);
const yearDoc = async (fy = FY) => (await db.doc(`adminPoolYears/${fy}`).get()).data();
const wallets = async () => (await db.collection('walletTransactions').get()).docs.map((d) => ({ ...d.data(), id: d.id }) as Body & { id: string });

async function previewed(netProfitRupees = '12,34,567') {
  const saved = await yearCall('POST', FY, { action: 'save', netProfitRupees });
  expect(saved.status).toBe(200);
  const p = await yearCall('POST', FY, { action: 'preview' });
  expect(p.status).toBe(200);
  return p.body.year as Body & { version: number; preview: Body };
}

beforeEach(async () => {
  await reseed(db, COLLECTIONS, BASE);
});

describe('superadmin only; malformed requests are refused before any read', () => {
  it.each(['admin_token', 'sus_token', 'u7_token', ''])('%s is refused, with nothing written', async (token) => {
    const expected = token === '' ? 401 : 403;
    expect((await years(token)).status).toBe(expected);
    expect((await yearCall('GET', FY, undefined, token)).status).toBe(expected);
    expect((await yearCall('POST', FY, { action: 'save', netProfitRupees: '1000' }, token)).status).toBe(expected);
    expect((await yearCall('POST', FY, { action: 'close', reason: 'x' }, token)).status).toBe(expected);
    expect((await yearCall('DELETE', FY, undefined, token)).status).toBe(expected);
    expect((await db.collection('adminPoolYears').get()).size).toBe(0);
  });

  it('a malformed year, a malformed body, an unknown action or version: 400, nothing written', async () => {
    for (const bad of ['FY2025-27', '2026-09', 'FY25-26']) {
      expect(await yearCall('POST', bad, { action: 'save', netProfitRupees: '1000' })).toMatchObject({ status: 400, body: { code: 'INVALID_FY' } });
    }
    expect(await yearCall('POST', FY, undefined, 'super_token', '{nope')).toMatchObject({ status: 400, body: { code: 'INVALID_REQUEST' } });
    expect(await yearCall('POST', FY, { action: 'pay' })).toMatchObject({ status: 400, body: { code: 'INVALID_REQUEST' } });
    expect(await yearCall('POST', FY, { action: 'approve', version: '2' })).toMatchObject({ status: 400, body: { code: 'INVALID_VERSION' } });
    expect(await yearCall('POST', FY, { action: 'close', reason: 5 })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    for (const profit of ['100.50', '0', '10000000001', 'abc']) {
      expect(await yearCall('POST', FY, { action: 'save', netProfitRupees: profit })).toMatchObject({ status: 400, body: { code: 'INVALID_YEAR' } });
    }
    expect((await db.collection('adminPoolYears').get()).size).toBe(0);
  });
});

describe('the year list and the completed years (Q29)', () => {
  it('every completed FY with any sellerYearTotals, newest first; the current year is not offered', async () => {
    await reseed(db, COLLECTIONS, [...BASE, sold('u1', 10, OLDER), sold('u1', 10, CURRENT)]);
    const { status, body } = await years();
    expect(status).toBe(200);
    expect(body.currentFy).toBe(CURRENT);
    expect((body.years as Body[]).map((y) => [y.fy, y.status])).toEqual([
      [FY, null],
      [OLDER, null],
    ]);
  });

  it('the current year and a future year are refused (400 FY_NOT_COMPLETED)', async () => {
    expect(await yearCall('POST', CURRENT, { action: 'save', netProfitRupees: '1000' })).toMatchObject({ status: 400, body: { code: 'FY_NOT_COMPLETED' } });
    const next = `FY${Number(CURRENT.slice(2, 6)) + 1}-${String((Number(CURRENT.slice(2, 6)) + 2) % 100).padStart(2, '0')}`;
    expect(await yearCall('POST', next, { action: 'save', netProfitRupees: '1000' })).toMatchObject({ status: 400, body: { code: 'FY_NOT_COMPLETED' } });
    expect((await db.collection('adminPoolYears').get()).size).toBe(0);
  });
});

describe('preview and approve: the worked example (plan §6.3)', () => {
  it('the preview is stored with the settings, the inputs version, every chain sales, each band and the totals', async () => {
    const year = await previewed();
    expect(year.version).toBe(2);
    const p = year.preview as Body & { recipients: Body[]; bands: Body[]; chainSalesByUid: Record<string, number> };
    expect(p).toMatchObject({
      netProfitPaise: 123_456_700,
      poolPaise: 12_345_670,
      allocationRoundingPaise: 1,
      payTotalPaise: 10_493_817,
      companyKeepsPaise: 1_851_853,
      inputsVersion: 0,
      settings: { poolBp: 1000, minChainSalesPaise: 100, bands: BANDS, manual: [] },
    });
    expect(p.bands.map((b) => [b.bandId, b.name, b.members, b.sharePaise, b.paidPaise, b.keptPaise, b.paid])).toEqual([
      ['band1', 'Rank 1', 3, 411_522, 1_234_566, 1, true],
      ['band2', 'Rank 2', 0, 0, 0, 1_851_850, false],
      ['band3', 'Rank 3', 2, 1_234_567, 2_469_134, 0, true],
      ['band4', 'Rank 4', 1, 3_086_417, 3_086_417, 0, true],
      ['band5', 'Rank 5', 4, 925_925, 3_703_700, 1, true],
    ]);
    expect(Object.fromEntries(p.recipients.map((r) => [r.uid, r.sharePaise]))).toEqual(SHARE);
    // Chain sales: u1 is their own ₹5,000 plus c1's ₹1,000 below them; every admin candidate is recorded.
    expect(p.chainSalesByUid).toMatchObject({ u1: 600_000, u2: 500_000, u7: 8_000_000, u11: 0, a1: 0 });
    expect(Object.keys(p.chainSalesByUid).sort()).toEqual(['a1', 'u1', 'u10', 'u11', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8', 'u9']);
    expect(p.recipients.find((r) => r.uid === 'u1')).toMatchObject({ bandId: 'band1', chainSalesPaise: 600_000, why: 'rule' });
    expect(await wallets()).toEqual([]);
  });

  it('approve pays each wallet exactly once with wallet_txn_adminpool_{fy}_{uid}, and locks the year', async () => {
    expect(await poolNotRunYear()).toBe(FY);
    const year = await previewed();
    const approved = await yearCall('POST', FY, { action: 'approve', version: year.version });
    expect(approved).toMatchObject({ status: 200, body: { year: { fy: FY, status: 'approved', payTotalPaise: 10_493_817, recipients: 10 } } });

    const txns = await wallets();
    expect(txns.map((t) => t.id).sort()).toEqual(Object.keys(SHARE).map((u) => `wallet_txn_adminpool_${FY}_${u}`).sort());
    const label = `FY ${FY.slice(2, 6)}–${FY.slice(7)}`;
    for (const t of txns) {
      const uid = String(t.userId);
      expect(t).toMatchObject({ type: 'admin_pool', amountPaise: SHARE[uid], referenceId: FY, label });
    }
    expect(txns.reduce((s, t) => s + Number(t.amountPaise), 0)).toBe(10_493_817);
    expect((await db.doc('wallets/u6').get()).data()?.balancePaise).toBe(3_086_417);

    const stored = await yearDoc();
    expect(stored).toMatchObject({ status: 'approved', approvedBy: 'sa1', version: year.version + 1, approved: { payTotalPaise: 10_493_817, companyKeepsPaise: 1_851_853 } });
    expect(await poolNotRunYear()).toBeNull();

    // Locked forever: a second approve, a save, a preview, a close and a discard are 409; nothing more is paid.
    for (const body of [{ action: 'approve', version: year.version + 1 }, { action: 'save', netProfitRupees: '1' }, { action: 'preview' }, { action: 'close', reason: 'Oops' }]) {
      expect(await yearCall('POST', FY, body)).toMatchObject({ status: 409, body: { code: 'ALREADY_APPROVED' } });
    }
    expect(await yearCall('DELETE', FY)).toMatchObject({ status: 409, body: { code: 'ALREADY_APPROVED' } });
    expect((await wallets()).length).toBe(10);
    expect((await db.doc('wallets/u6').get()).data()?.balancePaise).toBe(3_086_417);

    const list = await years();
    expect((list.body.years as Body[])[0]).toMatchObject({ fy: FY, status: 'approved', approvedByName: 'SA1' });
  });

  it('a stale version is 409 STALE_PREVIEW and pays nothing; saving again clears the preview', async () => {
    const year = await previewed();
    expect(await yearCall('POST', FY, { action: 'approve', version: year.version - 1 })).toMatchObject({ status: 409, body: { code: 'STALE_PREVIEW' } });
    const saved = await yearCall('POST', FY, { action: 'save', netProfitRupees: '12,34,568' });
    expect(saved.body.year).toMatchObject({ preview: null, version: year.version + 1 });
    expect(await yearCall('POST', FY, { action: 'approve', version: year.version + 1 })).toMatchObject({ status: 409, body: { code: 'STALE_PREVIEW' } });
    expect(await wallets()).toEqual([]);
  });
});

describe('approve refuses when anything moved since the preview (409 STALE_PREVIEW, nothing paid)', () => {
  const stale = async (change: () => Promise<unknown>) => {
    const year = await previewed();
    await change();
    expect(await yearCall('POST', FY, { action: 'approve', version: year.version })).toMatchObject({ status: 409, body: { code: 'STALE_PREVIEW' } });
    expect(await wallets()).toEqual([]);
    expect((await yearDoc())?.status).toBe('draft');
  };

  it('the settings changed (the pool percentage)', async () => {
    await stale(() =>
      ConfigPOST(
        new Request('http://localhost/api/admin/admin-pool-config', {
          method: 'POST',
          headers: { ...auth('super_token'), 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'rules', poolPercent: '12', minChainSalesRupees: '1' }),
        })
      )
    );
  });

  it('a sponsor changed (the inputs version, bumped by PATCH /api/admin/users/[uid])', async () => {
    await stale(async () => {
      const res = await UserPATCH(
        new NextRequest('http://localhost/api/admin/users/c1', {
          method: 'PATCH',
          headers: { ...auth('super_token'), 'Content-Type': 'application/json' },
          body: JSON.stringify({ sponsorId: 'u2' }),
        }),
        { params: Promise.resolve({ uid: 'c1' }) }
      );
      expect(res.status).toBe(200);
      expect((await db.doc('chainSalesInputs/state').get()).data()).toEqual({ version: 1 });
    });
  });

  it('a candidate lost the admin role', async () => {
    await stale(() => db.doc('users/u7').update({ roles: ['client'] }));
  });

  it('a candidate was suspended', async () => {
    await stale(() => db.doc('users/u8').update({ status: 'suspended' }));
  });

  it('a new admin candidate appeared that the preview never saw', async () => {
    await stale(() => db.doc('users/u12').set({ roles: ['admin', 'client'], status: 'active', name: 'U12' }));
  });
});

describe('refusals at preview', () => {
  it('a band whose share each would be under ₹0.01 → 400 POOL_TOO_SMALL naming the band; the draft unchanged', async () => {
    expect((await yearCall('POST', FY, { action: 'save', netProfitRupees: '1' })).status).toBe(200);
    const before = await yearDoc();
    const res = await yearCall('POST', FY, { action: 'preview' });
    expect(res).toMatchObject({ status: 400, body: { code: 'POOL_TOO_SMALL' } });
    expect(String(res.body.error)).toContain('Rank 1');
    expect(await yearDoc()).toEqual(before);
    expect(await wallets()).toEqual([]);
  });

  it('nobody qualifies → 400 NO_SPECIAL_ADMINS; approve without a preview is stale', async () => {
    await db.doc('moneySettings/adminPool').set({ ...SETTINGS, minChainSalesPaise: 100_000_000 });
    expect((await yearCall('POST', FY, { action: 'save', netProfitRupees: '10,000' })).status).toBe(200);
    expect(await yearCall('POST', FY, { action: 'preview' })).toMatchObject({ status: 400, body: { code: 'NO_SPECIAL_ADMINS' } });
    expect(await yearCall('POST', FY, { action: 'approve', version: 1 })).toMatchObject({ status: 409, body: { code: 'STALE_PREVIEW' } });
    expect(await wallets()).toEqual([]);
  });

  it('a hand-added Special admin with no sales goes into band 1 (Q1)', async () => {
    await db.doc('moneySettings/adminPool').set({ ...SETTINGS, manual: [{ uid: 'u11', action: 'include', reason: 'Founding partner', at: '2026-04-01T00:00:00.000Z', by: 'sa1' }] });
    const year = await previewed();
    const p = year.preview as Body & { recipients: Body[]; bands: Body[] };
    expect(p.recipients.find((r) => r.uid === 'u11')).toMatchObject({ bandId: 'band1', chainSalesPaise: 0, why: 'manual' });
    expect(p.bands[0]).toMatchObject({ members: 4 });
  });
});

describe('close without paying (Q5)', () => {
  it('needs a reason of 1–200 characters; nothing written when refused', async () => {
    expect(await yearCall('POST', FY, { action: 'close', reason: '   ' })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    expect(await yearCall('POST', FY, { action: 'close', reason: 'x'.repeat(201) })).toMatchObject({ status: 400, body: { code: 'INVALID_REASON' } });
    expect((await db.collection('adminPoolYears').get()).size).toBe(0);
  });

  it('locks the year with the reason, pays nothing, and stops the overview reminder', async () => {
    await previewed();
    expect(await poolNotRunYear()).toBe(FY);
    const closed = await yearCall('POST', FY, { action: 'close', reason: '  A loss this year.  ' });
    expect(closed).toMatchObject({ status: 200, body: { year: { fy: FY, status: 'closed', closedReason: 'A loss this year.' } } });
    expect(await yearDoc()).toMatchObject({ status: 'closed', closedReason: 'A loss this year.', closedBy: 'sa1', preview: null, netProfitPaise: 123_456_700 });
    expect(await wallets()).toEqual([]);
    expect(await poolNotRunYear()).toBeNull();
    for (const body of [{ action: 'approve', version: 3 }, { action: 'save', netProfitRupees: '1' }, { action: 'preview' }, { action: 'close', reason: 'Again' }]) {
      expect(await yearCall('POST', FY, body)).toMatchObject({ status: 409, body: { code: 'ALREADY_CLOSED' } });
    }
    expect(await yearCall('DELETE', FY)).toMatchObject({ status: 409, body: { code: 'ALREADY_CLOSED' } });
    expect((await years()).body.years).toEqual([expect.objectContaining({ fy: FY, status: 'closed', closedByName: 'SA1', closedReason: 'A loss this year.' })]);
  });

  it('a year with no delivered sales never shows the reminder', async () => {
    await reseed(db, COLLECTIONS, BASE.filter(([col]) => col !== 'sellerYearTotals'));
    expect(await poolNotRunYear()).toBeNull();
  });
});

describe('discard', () => {
  it('a draft is deleted; a year with no draft is 404', async () => {
    await previewed();
    expect(await yearCall('DELETE', FY)).toMatchObject({ status: 200, body: { fy: FY } });
    expect(await yearDoc()).toBeUndefined();
    expect(await yearCall('GET', FY)).toMatchObject({ status: 404 });
    expect(await yearCall('DELETE', FY)).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
  });
});

describe('the monthly runs are retired', () => {
  it('POST and DELETE on a month are 410 MONTHLY_POOL_RETIRED, nothing written', async () => {
    const month = '2026-09';
    const mk = (method: string) =>
      new Request(`http://localhost/api/admin/admin-pool/runs/${month}`, { method, headers: { ...auth('super_token'), 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify({ action: 'save', netProfitRupees: '1000', percent: '6' }) } : {}) });
    const ctx = () => ({ params: Promise.resolve({ month }) });
    expect(await read(await RunPOST(mk('POST'), ctx()))).toMatchObject({ status: 410, body: { code: 'MONTHLY_POOL_RETIRED' } });
    expect(await read(await RunDELETE(mk('DELETE'), ctx()))).toMatchObject({ status: 410, body: { code: 'MONTHLY_POOL_RETIRED' } });
    expect(await read(await RunPOST(new Request(`http://localhost/api/admin/admin-pool/runs/${month}`, { method: 'POST', headers: auth('admin_token') }), ctx()))).toMatchObject({ status: 403 });
    expect((await db.collection('adminPoolRuns').get()).size).toBe(0);
  });
});

describe('the own view (UX §2.10, Q10): GET /api/me/rank', () => {
  it('a Special admin sees their own band, chain sales in rupees, what is left to the next band and the progress', async () => {
    await reseed(db, COLLECTIONS, [...BASE, sold('u7', 20_000, CURRENT)]);
    const { status, body } = await read(await MeRankGET(new Request('http://localhost/api/me/rank', { headers: auth('u7_token') })));
    expect(status).toBe(200);
    expect(body.specialAdmin).toBe(true);
    expect(body.specialAdminStatus).toEqual({
      specialAdmin: true,
      fy: CURRENT,
      figuresCurrent: true,
      chainSalesPaise: 2_000_000,
      band: { id: 'band2', name: 'Rank 2' },
      next: { id: 'band3', name: 'Rank 3', minChainSalesPaise: 2_500_100, toGoPaise: 500_100 },
      progressPct: 79,
    });
    // The refresh wrote the current year's chain sales into teamStats.
    expect((await db.doc('teamStats/u7').get()).data()).toMatchObject({ fy: CURRENT, chainSalesPaise: 2_000_000 });
  });

  it('no chain sales this year: not a Special admin, no band', async () => {
    const { body } = await read(await MeRankGET(new Request('http://localhost/api/me/rank', { headers: auth('u11_token') })));
    expect(body.specialAdmin).toBe(false);
    expect(body.specialAdminStatus).toMatchObject({ specialAdmin: false, band: null, next: null, progressPct: null });
  });
});
