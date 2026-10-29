import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, runTransaction, serverTimestamp, setDoc, Timestamp as ClientTimestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6c — end to end on the emulator (project `demo-m61-invite-signup`):
 * an invite created through the real `POST /api/me/invites` (Admin SDK) is
 * redeemed through the **unchanged** `firestore.rules` users create rule, by
 * the same transaction `app/invite/[token]/page.tsx` runs (that file is
 * frozen and not imported; its writes are copied here field for field).
 *
 * The new user's sponsor is the inviting client, roles == ["client"], and the
 * invite is consumed. A revoked invite cannot be used. The same holds for an
 * admin client invite with a chosen sponsor (R8 option C).
 */

const PROJECT = 'demo-m61-invite-signup';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-invite-signup', {
    client_token: 'inviter',
    super_token: 'boss',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as MyPOST } from '../app/api/me/invites/route';
import { DELETE as MyDELETE } from '../app/api/me/invites/[token]/route';
import { POST as AdminPOST } from '../app/api/admin/invites/route';

const adminDb = mockedDb as unknown as Firestore;
let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await reseed(adminDb, ['users', 'invites'], [
    ['users', 'inviter', { uid: 'inviter', roles: ['client'], status: 'active', name: 'Ivy Inviter', email: 'ivy@example.com', sponsorId: null }],
    ['users', 'boss', { uid: 'boss', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'chosen', { uid: 'chosen', roles: ['client'], status: 'active', name: 'Chosen Sponsor' }],
  ]);
}, 30000);

afterAll(async () => {
  await testEnv.cleanup();
});

async function clientInvite(): Promise<string> {
  const res = await MyPOST(new Request('http://localhost/api/me/invites', { method: 'POST', headers: { Authorization: 'Bearer client_token' } }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { invite: { token: string } }).invite.token;
}

/**
 * The sign-up transaction of `app/invite/[token]/page.tsx`, as the new user.
 * v0.5.3 fix 3 (pre-approved): the signed-in account carries the email the
 * profile states, as a real sign-up's does.
 */
function signUp(uid: string, token: string) {
  const firestore = testEnv.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
  return runTransaction(firestore, async (transaction) => {
    const inviteRef = doc(firestore, 'invites', token);
    const inviteSnap = await transaction.get(inviteRef);
    if (!inviteSnap.exists()) throw new Error('Invite not found.');
    const currentInvite = inviteSnap.data() as { status: string; expiresAt: ClientTimestamp; role?: string; sponsorId?: string | null; createdBy?: string };
    if (currentInvite.status !== 'pending') throw new Error('Invite is no longer pending.');
    if (ClientTimestamp.now().seconds >= currentInvite.expiresAt.seconds) throw new Error('Invite has expired.');
    transaction.update(inviteRef, { status: 'consumed', consumedBy: uid, consumedAt: serverTimestamp() });
    transaction.set(doc(firestore, 'users', uid), {
      uid,
      name: `${uid} name`,
      email: `${uid}@example.com`,
      phone: '+919999999999',
      // M6.4 E1 (pre-approved, plan §6.2): the page's new roles expression.
      roles: currentInvite.role === 'admin' ? ['admin', 'client'] : ['client'],
      sponsorId: currentInvite.sponsorId ?? null,
      status: 'active',
      createdBy: currentInvite.createdBy ?? '',
      createdAt: serverTimestamp(),
      sponsorInviteToken: token,
    });
  });
}

describe('sign-up through a client invite (unchanged rules)', () => {
  it('succeeds: the new user\'s sponsor is the inviting client, roles == ["client"], and the invite is consumed', async () => {
    const token = await clientInvite();
    await assertSucceeds(signUp('newbie', token));

    const user = (await adminDb.collection('users').doc('newbie').get()).data()!;
    expect(user.sponsorId).toBe('inviter');
    expect(user.roles).toEqual(['client']);
    expect(user.createdBy).toBe('inviter');
    expect(user.sponsorInviteToken).toBe(token);

    const invite = (await adminDb.collection('invites').doc(token).get()).data()!;
    expect(invite.status).toBe('consumed');
    expect(invite.consumedBy).toBe('newbie');
  });

  it('the consumed invite cannot be used a second time', async () => {
    const token = await clientInvite();
    await assertSucceeds(signUp('first_joiner', token));
    await expect(signUp('second_joiner', token)).rejects.toThrow();
    expect((await adminDb.collection('users').doc('second_joiner').get()).exists).toBe(false);
  });

  it('a revoked invite token cannot be used to sign up', async () => {
    const token = await clientInvite();
    const res = await MyDELETE(
      new Request(`http://localhost/api/me/invites/${token}`, { method: 'DELETE', headers: { Authorization: 'Bearer client_token' } }),
      { params: Promise.resolve({ token }) }
    );
    expect(res.status).toBe(200);

    // Through the page's transaction it stops at "Invite not found."…
    await expect(signUp('latecomer', token)).rejects.toThrow('Invite not found.');
    // …and a direct write with that token is refused by the rules.
    const firestore = testEnv.authenticatedContext('latecomer').firestore();
    await assertFails(
      setDoc(doc(firestore, 'users', 'latecomer'), {
        uid: 'latecomer',
        name: 'Late',
        email: 'late@example.com',
        phone: '+919999999999',
        roles: ['client'],
        sponsorId: 'inviter',
        status: 'active',
        createdBy: 'inviter',
        sponsorInviteToken: token,
      })
    );
    expect((await adminDb.collection('users').doc('latecomer').get()).exists).toBe(false);
  });
});

describe('sign-up through an admin client invite with a chosen sponsor (option C)', () => {
  it('the new user\'s sponsor is the chosen client', async () => {
    const res = await AdminPOST(
      new Request('http://localhost/api/admin/invites', {
        method: 'POST',
        headers: { Authorization: 'Bearer super_token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'client', sponsorId: 'chosen' }),
      }) as never
    );
    expect(res.status).toBe(200);
    const token = ((await res.json()) as { invite: { token: string } }).invite.token;

    await assertSucceeds(signUp('picked', token));
    const user = (await adminDb.collection('users').doc('picked').get()).data()!;
    expect(user.sponsorId).toBe('chosen');
    expect(user.roles).toEqual(['client']);
    expect(user.createdBy).toBe('boss');
  });
});
