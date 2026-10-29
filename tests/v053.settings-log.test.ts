import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, type Data } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { POST as saveCommission } from '../app/api/admin/commission-config/route';
import { POST as saveDelivery } from '../app/api/admin/delivery-config/route';

/**
 * v0.5.3 fix 9 — commission and delivery settings are stored cleanly and
 * logged (SI-25).
 *
 * - `POST /api/admin/commission-config` stores only `overallPercentage` and
 *   `distributions.length1`–`length5` (plus `updatedAt`/`updatedBy`); any other
 *   key is dropped.
 * - Every save of `settings/commission` and `settings/delivery` adds one
 *   `moneySettingsLog` entry `{ setting, before, after, byUid, at }` (the shape
 *   of `lib/money-settings-server.ts`) in the same transaction as the write.
 */

const DISTRIBUTIONS = {
  length1: [100],
  length2: [60, 40],
  length3: [50, 30, 20],
  length4: [40, 30, 20, 10],
  length5: [40, 25, 15, 12, 8],
};

beforeEach(() => {
  fake.reset();
  fake.tokens = { super_token: 'super1' };
  fake.seed('users/super1', { roles: ['superadmin'], status: 'active' });
});

const post = (handler: (r: Request) => Promise<Response>, url: string, body: unknown) =>
  handler(
    new Request(`http://localhost${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer super_token' },
      body: JSON.stringify(body),
    })
  );

const commission = (body: unknown) => post(saveCommission, '/api/admin/commission-config', body);
const delivery = (body: unknown) => post(saveDelivery, '/api/admin/delivery-config', body);

const logEntries = () =>
  [...fake.docs.entries()].filter(([path]) => path.startsWith('moneySettingsLog/')).map(([, data]) => data as Data);

describe('v0.5.3 fix 9 — commission settings keep only the validated keys', () => {
  it('unknown distribution keys and top-level keys are not stored', async () => {
    const res = await commission({
      overallPercentage: 10,
      distributions: { ...DISTRIBUTIONS, length6: [100], note: 'x', __proto__extra: { a: 1 } },
      sneaky: true,
    });
    expect(res.status).toBe(200);
    expect(fake.docs.get('settings/commission')).toEqual({
      overallPercentage: 10,
      distributions: DISTRIBUTIONS,
      updatedAt: 'TIMESTAMP',
      updatedBy: 'super1',
    });
    expect(logEntries()[0].after).toEqual({ overallPercentage: 10, distributions: DISTRIBUTIONS });
  });
});

describe('v0.5.3 fix 9 — each settings change writes one log entry, in the same transaction', () => {
  it('commission: before null, then the previous values; after the new ones', async () => {
    expect((await commission({ overallPercentage: 10, distributions: DISTRIBUTIONS })).status).toBe(200);
    expect(fake.transactions).toBe(1);
    expect(logEntries()).toEqual([
      { setting: 'commission', before: null, after: { overallPercentage: 10, distributions: DISTRIBUTIONS }, byUid: 'super1', at: 'TIMESTAMP' },
    ]);

    const next = { ...DISTRIBUTIONS, length2: [70, 30] };
    expect((await commission({ overallPercentage: 12, distributions: next })).status).toBe(200);
    expect(fake.transactions).toBe(2);
    const entries = logEntries();
    expect(entries).toHaveLength(2);
    expect(entries[1]).toEqual({
      setting: 'commission',
      before: { overallPercentage: 10, distributions: DISTRIBUTIONS },
      after: { overallPercentage: 12, distributions: next },
      byUid: 'super1',
      at: 'TIMESTAMP',
    });
    // Both writes of a save were committed by that save's transaction.
    expect(fake.committed.slice(-2).map((w) => w.path.split('/')[0])).toEqual(['settings', 'moneySettingsLog']);
  });

  it('delivery: before null, then the previous days; after the new ones', async () => {
    expect((await delivery({ autoConfirmDays: 7 })).status).toBe(200);
    expect((await delivery({ autoConfirmDays: 3 })).status).toBe(200);
    expect(fake.docs.get('settings/delivery')).toEqual({ autoConfirmDays: 3, updatedAt: 'TIMESTAMP', updatedBy: 'super1' });
    expect(logEntries()).toEqual([
      { setting: 'delivery', before: null, after: { autoConfirmDays: 7 }, byUid: 'super1', at: 'TIMESTAMP' },
      { setting: 'delivery', before: { autoConfirmDays: 7 }, after: { autoConfirmDays: 3 }, byUid: 'super1', at: 'TIMESTAMP' },
    ]);
  });

  it('a refused save writes neither the setting nor a log entry', async () => {
    expect((await commission({ overallPercentage: 10, distributions: { ...DISTRIBUTIONS, length2: [60, 30] } })).status).toBe(400);
    expect((await delivery({ autoConfirmDays: 0 })).status).toBe(400);
    expect(fake.committed).toEqual([]);
    expect(logEntries()).toEqual([]);
  });

  it('a superadmin suspended before the transaction writes neither', async () => {
    fake.beforeTxn = () => fake.seed('users/super1', { roles: ['superadmin'], status: 'suspended' });
    expect((await delivery({ autoConfirmDays: 5 })).status).toBe(403);
    expect(fake.committed).toEqual([]);
  });
});
