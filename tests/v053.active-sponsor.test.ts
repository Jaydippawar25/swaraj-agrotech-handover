import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, runTransaction, serverTimestamp, Timestamp as ClientTimestamp } from 'firebase/firestore';
import { Timestamp } from 'firebase-admin/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';

/**
 * v0.5.3 fix 4 — the sponsor must still be an active client (SI-4).
 *
 * On the emulator (project `demo-v053-active-sponsor`):
 * - `firestore.rules`, users create: an invite whose sponsor has since lost the
 *   client role, or been suspended, can no longer be used; an active client
 *   sponsor's invite works as before.
 * - `assertSponsorAssignable` (through `PATCH /api/admin/users/[uid]`): a
 *   suspended sponsor is refused with 400 `NOT_ACTIVE`, the code invites use; an
 *   active one is still accepted.
 */

const PROJECT = 'demo-v053-active-sponsor';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v053-active-sponsor', { super_token: 'super1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { PATCH } from '../app/api/admin/users/[uid]/route';

const adminDb = mockedDb as unknown as Firestore;
let testEnv: RulesTestEnvironment;

const invite = (sponsorId: string) => ({
  token: `tok_${sponsorId}`,
  role: 'client',
  sponsorId,
  sponsorName: sponsorId,
  createdBy: sponsorId,
  status: 'pending',
  expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

beforeEach(async () => {
  await reseed(adminDb, ['users', 'invites'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'active_sponsor', { uid: 'active_sponsor', roles: ['client'], status: 'active', name: 'A', sponsorId: null }],
    // Each held the client role and was active when their invite was made.
    ['users', 'demoted_sponsor', { uid: 'demoted_sponsor', roles: ['admin'], status: 'active', name: 'D', sponsorId: null }],
    ['users', 'suspended_sponsor', { uid: 'suspended_sponsor', roles: ['client'], status: 'suspended', name: 'S', sponsorId: null }],
    ['users', 'target', { uid: 'target', roles: ['client'], status: 'active', name: 'T', sponsorId: null }],
    ['invites', 'tok_active_sponsor', invite('active_sponsor')],
    ['invites', 'tok_demoted_sponsor', invite('demoted_sponsor')],
    ['invites', 'tok_suspended_sponsor', invite('suspended_sponsor')],
  ]);
});

afterAll(async () => {
  await testEnv.cleanup();
});

/** The sign-up transaction of `app/invite/[token]/page.tsx`, as the new user. */
function signUp(uid: string, token: string) {
  const firestore = testEnv.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
  return runTransaction(firestore, async (transaction) => {
    const inviteRef = doc(firestore, 'invites', token);
    const current = (await transaction.get(inviteRef)).data() as { role?: string; sponsorId?: string | null; createdBy?: string; expiresAt: ClientTimestamp };
    transaction.update(inviteRef, { status: 'consumed', consumedBy: uid, consumedAt: serverTimestamp() });
    transaction.set(doc(firestore, 'users', uid), {
      uid,
      name: `${uid} name`,
      email: `${uid}@example.com`,
      phone: '+919999999999',
      roles: [current.role || 'client'],
      sponsorId: current.sponsorId ?? null,
      status: 'active',
      createdBy: current.createdBy ?? '',
      createdAt: serverTimestamp(),
      sponsorInviteToken: token,
    });
  });
}

const exists = async (uid: string) => (await adminDb.collection('users').doc(uid).get()).exists;

const patch = (uid: string, body: unknown) =>
  PATCH(
    new Request(`http://localhost/api/admin/users/${uid}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer super_token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ uid }) }
  );

describe('v0.5.3 fix 4 — the rules: an invite needs an active client sponsor when it is used', () => {
  it('an invite whose sponsor has lost the client role cannot be used', async () => {
    await assertFails(signUp('joiner1', 'tok_demoted_sponsor'));
    expect(await exists('joiner1')).toBe(false);
    expect((await adminDb.collection('invites').doc('tok_demoted_sponsor').get()).data()?.status).toBe('pending');
  });

  it('an invite whose sponsor has been suspended cannot be used', async () => {
    await assertFails(signUp('joiner2', 'tok_suspended_sponsor'));
    expect(await exists('joiner2')).toBe(false);
  });

  it("an active client sponsor's invite still works", async () => {
    await assertSucceeds(signUp('joiner3', 'tok_active_sponsor'));
    expect((await adminDb.collection('users').doc('joiner3').get()).data()?.sponsorId).toBe('active_sponsor');
  });
});

describe('v0.5.3 fix 4 — the API refuses a sponsor who is not active', () => {
  it('a suspended sponsor → 400 NOT_ACTIVE, nothing written', async () => {
    const res = await patch('target', { sponsorId: 'suspended_sponsor' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "That sponsor's account isn't active.", code: 'NOT_ACTIVE' });
    expect((await adminDb.collection('users').doc('target').get()).data()?.sponsorId).toBeNull();
  });

  it('a sponsor with no status fails closed (NOT_ACTIVE)', async () => {
    await adminDb.collection('users').doc('nostatus').set({ uid: 'nostatus', roles: ['client'], name: 'N' });
    const res = await patch('target', { sponsorId: 'nostatus' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('NOT_ACTIVE');
  });

  it('a non-client is still SPONSOR_NOT_CLIENT, and an active client is still accepted', async () => {
    expect((await (await patch('target', { sponsorId: 'demoted_sponsor' })).json()).code).toBe('SPONSOR_NOT_CLIENT');
    const res = await patch('target', { sponsorId: 'active_sponsor' });
    expect(res.status).toBe(200);
    expect((await adminDb.collection('users').doc('target').get()).data()?.sponsorId).toBe('active_sponsor');
  });
});
