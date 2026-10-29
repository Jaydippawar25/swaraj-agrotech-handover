import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { GET, POST } from '../app/api/admin/delivery-config/route';

/**
 * M5.2 B4 — `/api/admin/delivery-config` (plan §4.1, Rev 4). Superadmin only
 * (SI-7); `autoConfirmDays` is a whole number 0–30; the default is 7.
 */

beforeEach(() => {
  fake.reset();
  fake.tokens = { super_token: 'super1', admin_token: 'admin1', client_token: 'client1', sus_token: 'sus1' };
  fake.seed('users/super1', { roles: ['superadmin'], status: 'active' });
  fake.seed('users/admin1', { roles: ['admin'], status: 'active' });
  fake.seed('users/client1', { roles: ['client'], status: 'active' });
  fake.seed('users/sus1', { roles: ['superadmin'], status: 'suspended' });
});

const get = (token: string) =>
  GET(new Request('http://localhost/api/admin/delivery-config', { headers: { Authorization: `Bearer ${token}` } }));
const post = (token: string, body: unknown) =>
  POST(
    new Request('http://localhost/api/admin/delivery-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  );

describe('delivery-config — read', () => {
  it('returns the default 7 when settings/delivery is missing', async () => {
    const res = await get('super_token');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ autoConfirmDays: 7, isDefault: true, defaultDays: 7 });
  });

  it('returns the stored value', async () => {
    fake.seed('settings/delivery', { autoConfirmDays: 3 });
    expect(await (await get('super_token')).json()).toMatchObject({ autoConfirmDays: 3, isDefault: false });
  });

  it('reports an invalid stored value as null', async () => {
    fake.seed('settings/delivery', { autoConfirmDays: 99 });
    expect(await (await get('super_token')).json()).toMatchObject({ autoConfirmDays: null });
  });

  it.each(['admin_token', 'client_token', 'sus_token'])('%s → 403', async (token) => {
    expect((await get(token)).status).toBe(403);
  });
});

describe('delivery-config — write', () => {
  // v0.5.1 fix 4 (pre-approved): 0 is no longer saved; the minimum is 1.
  it.each([1, 7, 30])('saves %i, re-reading the caller first', async (days) => {
    const res = await post('super_token', { autoConfirmDays: days });
    expect(res.status).toBe(200);
    expect(fake.txnLog()[0]).toBe('txn-get:users/super1');
    // v0.5.3 fix 9 (pre-approved): the save is logged in the same transaction.
    expect(fake.committed).toEqual([
      { op: 'set', path: 'settings/delivery', data: { autoConfirmDays: days, updatedAt: 'TIMESTAMP', updatedBy: 'super1' } },
      {
        op: 'set',
        path: expect.stringMatching(/^moneySettingsLog\//),
        data: { setting: 'delivery', before: null, after: { autoConfirmDays: days }, byUid: 'super1', at: 'TIMESTAMP' },
      },
    ]);
  });

  it.each([0, -1, 31, 2.5, '7', null, undefined])('refuses %j with 400, before any transaction', async (days) => {
    const res = await post('super_token', { autoConfirmDays: days });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_AUTO_CONFIRM_DAYS');
    expect(fake.transactions).toBe(0);
    expect(fake.committed).toEqual([]);
  });

  it.each(['admin_token', 'client_token', 'sus_token'])('%s → 403, no write', async (token) => {
    const res = await post(token, { autoConfirmDays: 5 });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });

  it('a superadmin demoted between the pre-check and the transaction is refused (SI-7)', async () => {
    fake.beforeTxn = () => fake.seed('users/super1', { roles: ['admin'], status: 'active' });
    const res = await post('super_token', { autoConfirmDays: 5 });
    expect(res.status).toBe(403);
    expect(fake.committed).toEqual([]);
  });
});
