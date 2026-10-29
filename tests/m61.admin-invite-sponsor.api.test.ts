import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6c — `POST /api/admin/invites` with a chosen sponsor (plan §5.1 R8,
 * option C), on the emulator (project `demo-m61-invite-sponsor`). A valid
 * sponsor is accepted; a missing, non-client, suspended or malformed one is
 * 400 INVALID_SPONSOR with a reason and writes nothing; `sponsorId` on an
 * admin-role invite is 400; without `sponsorId`, the D2 rule is unchanged.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-invite-sponsor', {
    super_token: 'su',
    admin_token: 'ad',
    adminclient_token: 'ac',
    client_token: 'cl',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST } from '../app/api/admin/invites/route';

const db = mockedDb as unknown as Firestore;

async function createInvite(token: string, body: unknown) {
  const res = await POST(
    new Request('http://localhost/api/admin/invites', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as never
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function stored(body: Record<string, unknown>) {
  const token = (body.invite as { token: string }).token;
  return (await db.collection('invites').doc(token).get()).data()!;
}

const inviteCount = async () => (await db.collection('invites').get()).size;

beforeEach(async () => {
  await reseed(db, ['users', 'invites'], [
    ['users', 'su', { roles: ['superadmin'], status: 'active', name: 'Sam Super' }],
    ['users', 'ad', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
    ['users', 'ac', { roles: ['admin', 'client'], status: 'active', name: 'Cass Both' }],
    ['users', 'cl', { roles: ['client'], status: 'active', name: 'Cleo Client', email: 'cleo@example.com' }],
    ['users', 'nameless', { roles: ['client'], status: 'active', email: 'nameless@example.com' }],
    ['users', 'adminonly', { roles: ['admin'], status: 'active', name: 'Only Admin' }],
    ['users', 'sus', { roles: ['client'], status: 'suspended', name: 'Sus Pended' }],
  ]);
}, 30000);

describe('a chosen sponsor', () => {
  it.each([
    ['a superadmin', 'super_token', 'su'],
    ['a plain admin', 'admin_token', 'ad'],
    ['a client-capable admin (choosing someone other than themselves)', 'adminclient_token', 'ac'],
  ])('%s may choose an active client as sponsor', async (_label, token, creator) => {
    const res = await createInvite(token, { role: 'client', sponsorId: 'cl' });
    expect(res.status).toBe(200);
    expect(await stored(res.body)).toMatchObject({
      role: 'client',
      sponsorId: 'cl',
      sponsorName: 'Cleo Client',
      createdBy: creator,
      status: 'pending',
    });
  });

  it('sponsorName is the sponsor\'s email when they have no name', async () => {
    const res = await createInvite('super_token', { role: 'client', sponsorId: 'nameless' });
    expect(await stored(res.body)).toMatchObject({ sponsorId: 'nameless', sponsorName: 'nameless@example.com' });
  });

  it.each([
    ['who does not exist', 'ghost', 'NOT_FOUND'],
    ['who is not a client', 'adminonly', 'NOT_CLIENT'],
    ['who is suspended', 'sus', 'NOT_ACTIVE'],
    ['given as a path', 'users/cl', 'MALFORMED'],
    ['given as a number', 42, 'MALFORMED'],
    ['given as an empty string', '', 'MALFORMED'],
  ])('a sponsor %s is 400 INVALID_SPONSOR (%s) and nothing is written', async (_label, sponsorId, reason) => {
    const res = await createInvite('super_token', { role: 'client', sponsorId });
    expect(res).toMatchObject({ status: 400, body: { code: 'INVALID_SPONSOR', reason } });
    expect(typeof res.body.error).toBe('string');
    expect(await inviteCount()).toBe(0);
  });

  it('sponsorId on an admin-role invite is 400 and nothing is written', async () => {
    const res = await createInvite('super_token', { role: 'admin', sponsorId: 'cl' });
    expect(res).toMatchObject({ status: 400, body: { code: 'INVALID_SPONSOR', reason: 'ADMIN_INVITE' } });
    expect(await inviteCount()).toBe(0);
  });
});

describe('without sponsorId, the D2 rule is unchanged', () => {
  it('a plain admin or superadmin issues a sponsor-less client invite ("Swaraj Agrotech")', async () => {
    for (const token of ['admin_token', 'super_token']) {
      const res = await createInvite(token, { role: 'client' });
      expect(res.status).toBe(200);
      expect(await stored(res.body)).toMatchObject({ sponsorId: null, sponsorName: 'Swaraj Agrotech', role: 'client' });
    }
  });

  it('a client-capable admin becomes the sponsor; an explicit null is the same as none', async () => {
    const a = await createInvite('adminclient_token', { role: 'client' });
    expect(await stored(a.body)).toMatchObject({ sponsorId: 'ac', sponsorName: 'Cass Both' });
    const b = await createInvite('adminclient_token', { role: 'client', sponsorId: null });
    expect(await stored(b.body)).toMatchObject({ sponsorId: 'ac', sponsorName: 'Cass Both' });
  });

  it('admin invites stay sponsor-less, and a client is still 403', async () => {
    const res = await createInvite('super_token', { role: 'admin' });
    expect(await stored(res.body)).toMatchObject({ role: 'admin', sponsorId: null, sponsorName: 'Swaraj Agrotech' });
    expect((await createInvite('client_token', { role: 'client', sponsorId: 'cl' })).status).toBe(403);
  });
});
