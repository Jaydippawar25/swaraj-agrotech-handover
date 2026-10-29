import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';

/**
 * M6.4 E1 — `PATCH /api/admin/users/[uid]` gives one of the two grantable role
 * sets only (plan §2.1, SI-28), on the emulator (project `demo-m64-roles-patch`).
 *
 * - Client ↔ Admin + client both ways; a legacy ["admin"] is saved as
 *   Admin + client; a set sent in another order is stored canonically.
 * - ["admin"] and ["client","admin","owner"]-style junk → 400 INVALID_ROLES;
 *   anything naming superadmin → 403 (SI-2); a superadmin target → 403.
 * - Every refusal leaves the target's document exactly as it was.
 * - The usual route checks: no token 401, a plain admin 403, a suspended
 *   superadmin 403, a malformed body 400.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-roles-patch', {
    super_token: 'super1',
    admin_token: 'admin1',
    suspended_token: 'super_suspended',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { PATCH } from '../app/api/admin/users/[uid]/route';

const adminDb = mockedDb as unknown as Firestore;

const user = (uid: string, roles: string[], extra: Record<string, unknown> = {}) =>
  ['users', uid, { uid, name: `${uid} name`, roles, status: 'active', sponsorId: null, ...extra }] as [string, string, Record<string, unknown>];

beforeEach(async () => {
  await reseed(adminDb, ['users'], [
    user('super1', ['superadmin']),
    user('super2', ['superadmin']),
    user('super_suspended', ['superadmin'], { status: 'suspended' }),
    user('admin1', ['admin', 'client']),
    user('cli', ['client']),
    user('kid', ['client'], { sponsorId: 'ac' }),
    user('ac', ['admin', 'client']),
    user('legacy', ['admin']),
    user('mixed', ['superadmin', 'client']),
  ]);
}, 30000);

const patch = (uid: string, body: unknown, token: string | null = 'super_token') =>
  PATCH(
    new Request(`http://localhost/api/admin/users/${uid}`, {
      method: 'PATCH',
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ uid }) }
  );

const data = async (uid: string) => (await adminDb.collection('users').doc(uid).get()).data()!;

/** Calls `fn`, then checks the user's document is byte-for-byte what it was. */
async function expectUnchanged(uid: string, fn: () => Promise<Response>) {
  const before = await data(uid);
  const res = await fn();
  expect(await data(uid)).toEqual(before);
  return res;
}

describe('the two grantable sets', () => {
  it('Client → Admin + client', async () => {
    const res = await patch('cli', { roles: ['admin', 'client'] });
    expect(res.status).toBe(200);
    expect((await res.json()).updates.roles).toEqual(['admin', 'client']);
    expect((await data('cli')).roles).toEqual(['admin', 'client']);
  }, 30000);

  it('Admin + client → Client (a sponsor keeps Client either way)', async () => {
    const res = await patch('ac', { roles: ['client'] });
    expect(res.status).toBe(200);
    expect((await data('ac')).roles).toEqual(['client']);
    expect((await data('kid')).sponsorId).toBe('ac');
  }, 30000);

  it('a set sent in another order is stored in the canonical order', async () => {
    const res = await patch('cli', { roles: ['client', 'admin'] });
    expect(res.status).toBe(200);
    expect((await data('cli')).roles).toEqual(['admin', 'client']);
  }, 30000);

  it('a legacy Admin-only account is saved as Admin + client (the editor\'s legacy notice)', async () => {
    const res = await patch('legacy', { roles: ['admin', 'client'] });
    expect(res.status).toBe(200);
    expect((await data('legacy')).roles).toEqual(['admin', 'client']);
  }, 30000);
});

describe('everything else is refused, and nothing is written', () => {
  it.each([
    ['Admin only', ['admin']],
    ['Admin only, duplicated', ['admin', 'admin']],
  ])('%s → 400 INVALID_ROLES "Choose Client or Admin + client."', async (_label, roles) => {
    const res = await expectUnchanged('cli', () => patch('cli', { roles }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Choose Client or Admin + client.', code: 'INVALID_ROLES' });
  }, 30000);

  it.each([
    ['an unknown role', ['client', 'owner']],
    ['an empty list', []],
    ['a string', 'admin'],
  ])('%s → 400 INVALID_ROLES', async (_label, roles) => {
    const res = await expectUnchanged('cli', () => patch('cli', { roles }));
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_ROLES');
  }, 30000);

  it.each([
    ['Superadmin', ['superadmin']],
    ['Admin and Superadmin', ['admin', 'superadmin']],
    ['all three', ['superadmin', 'admin', 'client']],
  ])('%s → 403 (SI-2)', async (_label, roles) => {
    const res = await expectUnchanged('cli', () => patch('cli', { roles }));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  }, 30000);

  it('a superadmin target\'s roles can\'t be changed in the app → 403', async () => {
    const res = await expectUnchanged('super2', () => patch('super2', { roles: ['admin', 'client'] }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "A superadmin's role can't be changed in the app.", code: 'FORBIDDEN' });
  }, 30000);

  it('nor a superadmin who also holds client (a leftover combination) → 403', async () => {
    const res = await expectUnchanged('mixed', () => patch('mixed', { roles: ['client'] }));
    expect(res.status).toBe(403);
    expect((await data('mixed')).roles).toEqual(['superadmin', 'client']);
  }, 30000);
});

describe('the route\'s usual checks', () => {
  it('no token → 401', async () => {
    const res = await expectUnchanged('cli', () => patch('cli', { roles: ['admin', 'client'] }, null));
    expect(res.status).toBe(401);
  }, 30000);

  it('a plain admin (Admin + client) can\'t change roles → 403', async () => {
    const res = await expectUnchanged('cli', () => patch('cli', { roles: ['admin', 'client'] }, 'admin_token'));
    expect(res.status).toBe(403);
  }, 30000);

  it('a suspended superadmin → 403 ACCOUNT_SUSPENDED', async () => {
    const res = await expectUnchanged('cli', () => patch('cli', { roles: ['admin', 'client'] }, 'suspended_token'));
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
  }, 30000);

  it('a malformed roles value is 400 before any transaction', async () => {
    const run = vi.spyOn(adminDb, 'runTransaction');
    try {
      const res = await expectUnchanged('cli', () => patch('cli', { roles: { admin: true } }));
      expect(res.status).toBe(400);
      expect(run).not.toHaveBeenCalled();
      const res2 = await patch('cli', { roles: ['admin'] });
      expect(res2.status).toBe(400);
      expect(run).not.toHaveBeenCalled();
    } finally {
      run.mockRestore();
    }
  }, 30000);
});
