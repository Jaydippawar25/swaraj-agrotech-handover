import { describe, it, expect, beforeAll, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6 — `GET /api/admin/users/[uid]/downline-count` (plan §5.1 R6, Rev 3),
 * on the emulator (project `demo-m61-downline`). The count is a server
 * `count()`, so it is right even when the downline is not on any loaded page.
 * Superadmin only.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-downline', {
    super_token: 'aa_super',
    admin_token: 'aa_admin',
    client_token: 'aa_client',
    suspended_token: 'aa_suspended',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET as DownlineGET } from '../app/api/admin/users/[uid]/downline-count/route';

const db = mockedDb as unknown as Firestore;

async function count(uid: string, token = 'super_token') {
  const res = await DownlineGET(
    new Request(`http://localhost/api/admin/users/${uid}/downline-count`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
    { params: Promise.resolve({ uid }) }
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

beforeAll(async () => {
  const entries: Array<[string, string, Record<string, unknown>]> = [
    ['users', 'aa_super', { roles: ['superadmin'], status: 'active' }],
    ['users', 'aa_admin', { roles: ['admin'], status: 'active' }],
    ['users', 'aa_client', { roles: ['client'], status: 'active' }],
    ['users', 'aa_suspended', { roles: ['superadmin'], status: 'suspended' }],
    ['users', 'sponsor_a', { roles: ['client'], status: 'active', sponsorId: null }],
    ['users', 'sponsor_b', { roles: ['client'], status: 'active', sponsorId: null }],
  ];
  // 40 unrelated users first, so the downline sits far beyond any first page.
  for (let i = 0; i < 40; i += 1) entries.push(['users', `m${String(i).padStart(2, '0')}`, { roles: ['client'], status: 'active', sponsorId: null }]);
  for (const id of ['zz1', 'zz2', 'zz3']) entries.push(['users', id, { roles: ['client'], status: 'active', sponsorId: 'sponsor_a' }]);
  entries.push(['users', 'zz4', { roles: ['client'], status: 'suspended', sponsorId: 'sponsor_a' }]); // counted whatever the status
  await reseed(db, ['users'], entries);
}, 30000);

describe('downline count', () => {
  it('counts a downline that is not on the loaded page', async () => {
    expect(await count('sponsor_a')).toEqual({ status: 200, body: { uid: 'sponsor_a', count: 4 } });
  });

  it('is 0 for a user who sponsors nobody', async () => {
    expect(await count('sponsor_b')).toEqual({ status: 200, body: { uid: 'sponsor_b', count: 0 } });
  });

  it('is superadmin only: admin, client and suspended callers get 403', async () => {
    expect((await count('sponsor_a', 'admin_token')).status).toBe(403);
    expect((await count('sponsor_a', 'client_token')).status).toBe(403);
    expect(await count('sponsor_a', 'suspended_token')).toMatchObject({ status: 403, body: { code: 'ACCOUNT_SUSPENDED' } });
    expect((await count('sponsor_a', '')).status).toBe(401);
  });

  it('a malformed uid is 400', async () => {
    expect(await count('__reserved__')).toMatchObject({ status: 400, body: { code: 'INVALID_UID' } });
  });
});
