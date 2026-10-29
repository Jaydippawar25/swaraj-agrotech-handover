import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E4 — the five bands and the yearly settings (plan §2.4.1, §2.4.2;
 * decisions 5, 6; plan §7.3 Q1–Q3): the pure rules, then the saves through
 * `POST /api/admin/admin-pool-config` on the emulator (project
 * `demo-m64-bands`), each logged (SI-25) and nothing written on refusal.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-bands', { super_token: 'sa1', admin_token: 'a1', sus_token: 'sas' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import {
  DEFAULT_BANDS,
  DEFAULT_SETTINGS,
  bandFor,
  bpToShare,
  isSpecialAdmin,
  nextBand,
  progressToNext,
  shareToBp,
  storedSettings,
  validateBands,
  type Band,
} from '../lib/admin-pool/config';
import { GET as ConfigGET, POST as ConfigPOST } from '../app/api/admin/admin-pool-config/route';

const db = mockedDb as unknown as Firestore;
const bandsCopy = (): Band[] => DEFAULT_BANDS.map((b) => ({ ...b }));

describe('the defaults (decisions 5, 6; Q3)', () => {
  it('five fixed bands from ₹1, ₹10,001, ₹25,001, ₹50,001, ₹75,001 at 20% each, not yet confirmed', () => {
    expect(DEFAULT_BANDS.map((b) => [b.id, b.name, b.minChainSalesPaise, b.allocationBp])).toEqual([
      ['band1', 'Rank 1', 100, 2000],
      ['band2', 'Rank 2', 1_000_100, 2000],
      ['band3', 'Rank 3', 2_500_100, 2000],
      ['band4', 'Rank 4', 5_000_100, 2000],
      ['band5', 'Rank 5', 7_500_100, 2000],
    ]);
    expect(DEFAULT_SETTINGS).toMatchObject({ poolBp: 1000, minChainSalesPaise: 100, bandsConfirmed: false });
    expect(validateBands(bandsCopy())).toEqual({ ok: true, bands: bandsCopy() });
  });
});

describe('validateBands', () => {
  it('exactly five, with the fixed ids in order', () => {
    expect(validateBands(bandsCopy().slice(0, 4))).toEqual({ ok: false, fieldErrors: { bands: 'There must be exactly 5 bands.' } });
    expect(validateBands([...bandsCopy(), { ...DEFAULT_BANDS[0], id: 'band6' }]).ok).toBe(false);
    const swapped = bandsCopy();
    swapped[0] = { ...swapped[0], id: 'band2' };
    const r = validateBands(swapped);
    expect(!r.ok && r.fieldErrors['bands.0.id']).toBeTruthy();
  });

  it('the shares must add up to exactly 100%', () => {
    const b = bandsCopy();
    b[4] = { ...b[4], allocationBp: 1500 };
    expect(validateBands(b)).toEqual({ ok: false, fieldErrors: { 'bands.total': 'The shares add up to 95%. They must add up to exactly 100%.' } });
    b[4] = { ...b[4], allocationBp: 2001 };
    expect(validateBands(b)).toEqual({ ok: false, fieldErrors: { 'bands.total': 'The shares add up to 100.01%. They must add up to exactly 100%.' } });
    b[4] = { ...b[4], allocationBp: 20.5 as unknown as number };
    const r = validateBands(b);
    expect(!r.ok && r.fieldErrors['bands.4.allocationBp']).toBe('Enter a percentage from 0 to 100.');
  });

  it('a band may have a 0% share; the five must still total 100%', () => {
    const b = bandsCopy();
    b[0] = { ...b[0], allocationBp: 0 };
    b[4] = { ...b[4], allocationBp: 4000 };
    expect(validateBands(b).ok).toBe(true);
  });

  it('minimums in whole rupees, each above the one before', () => {
    const b = bandsCopy();
    b[2] = { ...b[2], minChainSalesPaise: 1_000_100 };
    expect(validateBands(b)).toEqual({ ok: false, fieldErrors: { 'bands.2.minChainSalesPaise': "Each band's minimum must be above the one before." } });
    const c = bandsCopy();
    c[1] = { ...c[1], minChainSalesPaise: 1_000_150 };
    expect(validateBands(c)).toEqual({ ok: false, fieldErrors: { 'bands.1.minChainSalesPaise': 'Enter whole rupees, 0 or more.' } });
    const d = bandsCopy();
    d[0] = { ...d[0], minChainSalesPaise: -100 };
    expect(validateBands(d).ok).toBe(false);
  });

  it('names: 1–40 characters, trimmed, no two alike (case-insensitive)', () => {
    const b = bandsCopy();
    b[1] = { ...b[1], name: '   ' };
    expect(validateBands(b)).toEqual({ ok: false, fieldErrors: { 'bands.1.name': 'Add a name.' } });
    b[1] = { ...b[1], name: 'rank 1' };
    expect(validateBands(b)).toEqual({ ok: false, fieldErrors: { 'bands.1.name': "Two bands can't share a name." } });
    b[1] = { ...b[1], name: 'x'.repeat(41) };
    expect(validateBands(b).ok).toBe(false);
    b[1] = { ...b[1], name: '  Silver  ' };
    const ok = validateBands(b);
    expect(ok.ok && ok.bands[1].name).toBe('Silver');
  });

  it('stored bands that are invalid fall back to the defaults', () => {
    expect(storedSettings({ bands: bandsCopy().slice(0, 3) }).bands).toEqual(bandsCopy());
  });
});

describe('the band, the next band and the progress (plan §2.4.2, Q1, Q9)', () => {
  const bands = bandsCopy();

  it('the highest band whose minimum the chain sales reach', () => {
    expect(bandFor(100, bands).id).toBe('band1');
    expect(bandFor(1_000_099, bands).id).toBe('band1');
    expect(bandFor(1_000_100, bands).id).toBe('band2');
    expect(bandFor(7_500_100, bands).id).toBe('band5');
    expect(bandFor(999_999_999, bands).id).toBe('band5');
  });

  it('Q1: below band 1\'s minimum (a hand-added Special admin) is band 1', () => {
    expect(bandFor(0, bands).id).toBe('band1');
    const settings = { ...DEFAULT_SETTINGS, manual: [{ uid: 'u', action: 'include' as const, reason: 'x', at: 'a', by: 'b' }] };
    expect(isSpecialAdmin('u', { roles: ['admin', 'client'], status: 'active' }, 0, settings)).toEqual({ eligible: true, why: 'manual' });
  });

  it('the next band and the progress from ₹0 (floor, at most 99, none in the top band)', () => {
    expect(nextBand(bands[0], bands)?.id).toBe('band2');
    expect(nextBand(bands[4], bands)).toBeNull();
    expect(progressToNext(500_050, bands[1])).toBe(50);
    expect(progressToNext(1_000_099, bands[1])).toBe(99);
    expect(progressToNext(0, bands[1])).toBe(0);
    expect(progressToNext(9_000_000, null)).toBeNull();
  });

  it('shares as text', () => {
    expect(bpToShare(2000)).toBe('20');
    expect(bpToShare(1250)).toBe('12.5');
    expect(bpToShare(1)).toBe('0.01');
    expect(shareToBp('12.5')).toEqual({ ok: true, value: 1250 });
    expect(shareToBp('0')).toEqual({ ok: true, value: 0 });
    expect(shareToBp('100.01').ok).toBe(false);
    expect(shareToBp('1.234')).toEqual({ ok: false, error: 'Use at most 2 decimal places.' });
  });
});

// ---- the saves, on the emulator ----------------------------------------------------

const COLLECTIONS = ['users', 'moneySettings', 'moneySettingsLog'];
const auth = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));
const config = async (body: unknown, token = 'super_token') => {
  const res = await ConfigPOST(new Request('http://localhost/api/admin/admin-pool-config', { method: 'POST', headers: { ...auth(token), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const formBands = (over: (b: Array<Record<string, string>>) => void = () => {}) => {
  const b = DEFAULT_BANDS.map((x) => ({ id: x.id, name: x.name, minChainSalesRupees: String(x.minChainSalesPaise / 100), sharePercent: bpToShare(x.allocationBp) }));
  over(b);
  return b;
};
const logs = async () => (await db.collection('moneySettingsLog').get()).docs.map((d) => d.data());

beforeEach(async () => {
  await reseed(db, COLLECTIONS, [
    ['users', 'sa1', { roles: ['superadmin'], status: 'active', name: 'SA1' }],
    ['users', 'sas', { roles: ['superadmin'], status: 'suspended', name: 'SAS' }],
    ['users', 'a1', { roles: ['admin', 'client'], status: 'active', name: 'A1' }],
  ]);
});

describe('saving the bands (logged; Q3 confirmed on save)', () => {
  it('the defaults are shown with bandsConfirmed false until the bands are saved', async () => {
    const res = await ConfigGET(new Request('http://localhost/api/admin/admin-pool-config', { headers: auth('super_token') }));
    expect(((await res.json()) as { settings: Record<string, unknown> }).settings).toMatchObject({ bands: bandsCopy(), bandsConfirmed: false });
  });

  it('a valid save stores the bands, confirms them, and writes one log entry with before and after', async () => {
    const r = await config({ action: 'bands', bands: formBands((b) => { b[1].name = 'Silver'; b[1].minChainSalesRupees = '12,001'; b[2].sharePercent = '25'; b[4].sharePercent = '15'; }) });
    expect(r.status).toBe(200);
    expect(r.body.settings).toMatchObject({ bandsConfirmed: true });
    const stored = (await db.doc('moneySettings/adminPool').get()).data();
    expect(stored?.bands[1]).toEqual({ id: 'band2', name: 'Silver', minChainSalesPaise: 1_200_100, allocationBp: 2000 });
    expect(stored?.bands.map((b: Band) => b.allocationBp)).toEqual([2000, 2000, 2500, 2000, 1500]);
    expect(stored).toMatchObject({ poolBp: 1000, minChainSalesPaise: 100, bandsConfirmed: true, updatedBy: 'sa1' });
    expect(Object.keys(stored ?? {}).sort()).toEqual(['bands', 'bandsConfirmed', 'manual', 'minChainSalesPaise', 'poolBp', 'updatedAt', 'updatedBy']);
    const log = await logs();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ setting: 'adminPool', before: null, byUid: 'sa1', after: { bandsConfirmed: true } });
  });

  it('refusals write nothing: a total that isn\'t 100%, minimums out of order, bad text, the wrong count', async () => {
    const total = await config({ action: 'bands', bands: formBands((b) => { b[4].sharePercent = '15'; }) });
    expect(total).toMatchObject({ status: 400, body: { code: 'INVALID_SETTINGS', fieldErrors: { 'bands.total': 'The shares add up to 95%. They must add up to exactly 100%.' } } });
    const order = await config({ action: 'bands', bands: formBands((b) => { b[3].minChainSalesRupees = '100'; }) });
    expect(order).toMatchObject({ status: 400, body: { fieldErrors: { 'bands.3.minChainSalesPaise': "Each band's minimum must be above the one before." } } });
    const text = await config({ action: 'bands', bands: formBands((b) => { b[0].minChainSalesRupees = '1.50'; b[1].sharePercent = 'abc'; }) });
    expect(text).toMatchObject({ status: 400, body: { fieldErrors: { 'bands.0.minChainSalesPaise': 'Enter whole rupees, 0 or more.', 'bands.1.allocationBp': 'Enter a percentage from 0 to 100.' } } });
    expect(await config({ action: 'bands', bands: formBands().slice(0, 4) })).toMatchObject({ status: 400 });
    expect((await db.collection('moneySettings').get()).size).toBe(0);
    expect(await logs()).toEqual([]);
  });

  it('the pool and the threshold are saved in bp and paise and logged; refused values write nothing', async () => {
    expect((await config({ action: 'rules', poolPercent: '12', minChainSalesRupees: '5,000' })).status).toBe(200);
    expect((await db.doc('moneySettings/adminPool').get()).data()).toMatchObject({ poolBp: 1200, minChainSalesPaise: 500_000, bandsConfirmed: false });
    expect(await config({ action: 'rules', poolPercent: '10.555', minChainSalesRupees: '1' })).toMatchObject({ status: 400, body: { fieldErrors: { poolBp: 'Use at most 2 decimal places.' } } });
    expect(await config({ action: 'rules', poolPercent: '10', minChainSalesRupees: '-1' })).toMatchObject({ status: 400, body: { fieldErrors: { minChainSalesPaise: 'Enter whole rupees, 0 or more.' } } });
    expect(await logs()).toHaveLength(1);
  });

  it('only an active superadmin: a plain admin 403, a suspended superadmin 403, no token 401; nothing written', async () => {
    expect((await config({ action: 'bands', bands: formBands() }, 'admin_token')).status).toBe(403);
    expect((await config({ action: 'bands', bands: formBands() }, 'sus_token')).status).toBe(403);
    expect((await config({ action: 'bands', bands: formBands() }, '')).status).toBe(401);
    expect((await db.collection('moneySettings').get()).size).toBe(0);
  });

  it('a malformed body is 400 before any write', async () => {
    const res = await ConfigPOST(new Request('http://localhost/api/admin/admin-pool-config', { method: 'POST', headers: { ...auth('super_token'), 'Content-Type': 'application/json' }, body: '{nope' }));
    expect(res.status).toBe(400);
    expect(await config({ action: 'bands', bands: 'five' })).toMatchObject({ status: 400 });
    expect((await db.collection('moneySettings').get()).size).toBe(0);
  });
});
