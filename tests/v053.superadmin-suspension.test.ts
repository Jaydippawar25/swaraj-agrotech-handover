import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';

/**
 * v0.5.3 fix 5 — only a superadmin reverses a superadmin's suspension
 * (decision 3a, SI-27).
 *
 * On the emulator (project `demo-v053-suspension`), through the real routes:
 * - `PATCH /api/admin/users/[uid]` writes `suspendedBy` and `suspendedByRole`
 *   on a suspension and removes both on reactivation;
 * - a plain admin reactivating a user whose `suspendedByRole` isn't "admin"
 *   (a superadmin's suspension, or an older one with none) gets 403
 *   `SUPERADMIN_SUSPENSION`; they can reactivate their own; a superadmin can
 *   reactivate any;
 * - the Users rows (the list, and the rank filter and search that fill the same
 *   table) carry `suspendedByRole`, never `suspendedBy`;
 * - `userActions` offers a plain admin Activate only on an admin's suspension.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v053-suspension', {
    super_token: 'super1',
    admin_token: 'admin1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { PATCH } from '../app/api/admin/users/[uid]/route';
import { GET as listUsers } from '../app/api/admin/users/route';
import { GET as rankRows } from '../app/api/admin/users/ranks/route';
import { GET as searchUsers } from '../app/api/admin/users/search/route';
import { userActions } from '../lib/users/users-view';

const db = mockedDb as unknown as Firestore;

beforeEach(async () => {
  await reseed(db, ['users', 'teamStats'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'admin1', { uid: 'admin1', roles: ['admin'], status: 'active', name: 'Ada Admin' }],
    ['users', 'c1', { uid: 'c1', roles: ['client'], status: 'active', name: 'Cleo One', email: 'c1@example.com', sponsorId: null }],
    // An older suspension, from before v0.5.3: no record of who made it.
    ['users', 'c2', { uid: 'c2', roles: ['client'], status: 'suspended', name: 'Cleo Two', email: 'c2@example.com', sponsorId: null }],
    ['users', 'c3', { uid: 'c3', roles: ['client'], status: 'active', name: 'Cleo Three', email: 'c3@example.com', sponsorId: null }],
    ['teamStats', 'c1', { activeMembers: 0, rankId: null, rankName: null }],
  ]);
});

const patch = (token: string, uid: string, body: unknown) =>
  PATCH(
    new Request(`http://localhost/api/admin/users/${uid}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ uid }) }
  );

const get = (handler: (r: NextRequest) => Promise<Response>, url: string, token = 'admin_token') =>
  handler(new Request(`http://localhost${url}`, { headers: { Authorization: `Bearer ${token}` } }) as unknown as NextRequest);

const userOf = async (uid: string) => (await db.collection('users').doc(uid).get()).data() ?? {};

const REFUSAL = { error: 'Only a superadmin can reactivate this account.', code: 'SUPERADMIN_SUSPENSION' };

describe('v0.5.3 fix 5 — the PATCH route', () => {
  it('a suspension records who made it, by uid and role', async () => {
    expect((await patch('super_token', 'c1', { status: 'suspended' })).status).toBe(200);
    expect(await userOf('c1')).toMatchObject({ status: 'suspended', suspendedBy: 'super1', suspendedByRole: 'superadmin' });

    expect((await patch('admin_token', 'c3', { status: 'suspended' })).status).toBe(200);
    expect(await userOf('c3')).toMatchObject({ status: 'suspended', suspendedBy: 'admin1', suspendedByRole: 'admin' });
  });

  it("a plain admin can't reactivate a superadmin's suspension (403 SUPERADMIN_SUSPENSION), writing nothing", async () => {
    await patch('super_token', 'c1', { status: 'suspended' });
    const res = await patch('admin_token', 'c1', { status: 'active' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(REFUSAL);
    expect(await userOf('c1')).toMatchObject({ status: 'suspended', suspendedByRole: 'superadmin' });
  });

  it("a plain admin can't reactivate an older suspension with no suspendedByRole", async () => {
    const res = await patch('admin_token', 'c2', { status: 'active' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(REFUSAL);
    expect((await userOf('c2')).status).toBe('suspended');
  });

  it("a plain admin re-suspending a superadmin's suspension doesn't make it theirs", async () => {
    await patch('super_token', 'c1', { status: 'suspended' });
    expect((await patch('admin_token', 'c1', { status: 'suspended' })).status).toBe(200);
    expect(await userOf('c1')).toMatchObject({ suspendedBy: 'super1', suspendedByRole: 'superadmin' });
    expect((await patch('admin_token', 'c1', { status: 'active' })).status).toBe(403);
  });

  it('a plain admin can reactivate a suspension an admin made; both fields are removed', async () => {
    await patch('admin_token', 'c3', { status: 'suspended' });
    const res = await patch('admin_token', 'c3', { status: 'active' });
    expect(res.status).toBe(200);
    const c3 = await userOf('c3');
    expect(c3.status).toBe('active');
    expect('suspendedBy' in c3).toBe(false);
    expect('suspendedByRole' in c3).toBe(false);
  });

  it('a superadmin can reactivate any suspension', async () => {
    await patch('super_token', 'c1', { status: 'suspended' });
    await patch('admin_token', 'c3', { status: 'suspended' });
    for (const uid of ['c1', 'c2', 'c3']) {
      expect((await patch('super_token', uid, { status: 'active' })).status).toBe(200);
      const user = await userOf(uid);
      expect(user.status).toBe('active');
      expect('suspendedBy' in user || 'suspendedByRole' in user).toBe(false);
    }
  });

  it("the response's updates are unchanged: no suspendedBy in them", async () => {
    const body = await (await patch('super_token', 'c1', { status: 'suspended' })).json();
    expect(Object.keys(body.updates).sort()).toEqual(['status', 'updatedAt']);
  });
});

describe('v0.5.3 fix 5 — Users rows carry suspendedByRole, never suspendedBy', () => {
  beforeEach(async () => {
    await patch('super_token', 'c1', { status: 'suspended' });
    await patch('admin_token', 'c3', { status: 'suspended' });
  });

  type Row = Record<string, unknown> & { uid: string };
  const byUid = (rows: Row[]) => Object.fromEntries(rows.map((r) => [r.uid, r]));

  it('GET /api/admin/users', async () => {
    for (const token of ['admin_token', 'super_token']) {
      const res = await get(listUsers, '/api/admin/users', token);
      expect(res.status).toBe(200);
      const rows = byUid(((await res.json()) as { users: Row[] }).users);
      expect(rows.c1.suspendedByRole).toBe('superadmin');
      expect(rows.c3.suspendedByRole).toBe('admin');
      expect(rows.c2.suspendedByRole).toBeUndefined();
      expect(Object.values(rows).some((r) => 'suspendedBy' in r)).toBe(false);
    }
  });

  it('the rank filter (GET /api/admin/users/ranks?rankId=none)', async () => {
    const res = await get(rankRows, '/api/admin/users/ranks?rankId=none');
    expect(res.status).toBe(200);
    const rows = ((await res.json()) as { users: Row[] }).users;
    expect(rows.map((r) => r.uid)).toEqual(['c1']);
    expect(rows[0].suspendedByRole).toBe('superadmin');
    expect('suspendedBy' in rows[0]).toBe(false);
  });

  it('the search (GET /api/admin/users/search)', async () => {
    const res = await get(searchUsers, '/api/admin/users/search?q=cleo');
    expect(res.status).toBe(200);
    const rows = byUid(((await res.json()) as { users: Row[] }).users);
    expect(rows.c1.suspendedByRole).toBe('superadmin');
    expect(rows.c2.suspendedByRole).toBeNull();
    expect(rows.c3.suspendedByRole).toBe('admin');
    expect(Object.values(rows).some((r) => 'suspendedBy' in r)).toBe(false);
  });
});

describe('v0.5.3 fix 5 — userActions follows the rule', () => {
  const row = (extra: Record<string, unknown>) => ({ uid: 'c1', roles: ['client'], status: 'suspended', ...extra });
  const admin = { uid: 'a1', isSuperadmin: false };
  const superadmin = { uid: 's1', isSuperadmin: true };
  const statusLabels = (actions: ReturnType<typeof userActions>) => actions.filter((a) => a.id === 'status').map((a) => a.label);

  it("a plain admin: Activate only on an admin's suspension", () => {
    expect(statusLabels(userActions(row({ suspendedByRole: 'admin' }), admin))).toEqual(['Activate']);
    expect(statusLabels(userActions(row({ suspendedByRole: 'superadmin' }), admin))).toEqual([]);
    expect(statusLabels(userActions(row({}), admin))).toEqual([]);
    expect(statusLabels(userActions(row({ suspendedByRole: null }), admin))).toEqual([]);
  });

  it('a superadmin: Activate on any suspension', () => {
    for (const extra of [{ suspendedByRole: 'admin' }, { suspendedByRole: 'superadmin' }, {}]) {
      expect(statusLabels(userActions(row(extra), superadmin))).toEqual(['Activate']);
    }
  });

  it('Suspend is unchanged for an active user', () => {
    expect(statusLabels(userActions({ uid: 'c1', roles: ['client'], status: 'active' }, admin))).toEqual(['Suspend']);
  });
});
