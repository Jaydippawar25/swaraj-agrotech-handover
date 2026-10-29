import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp, writeBatch } from 'firebase/firestore';

/**
 * v0.5.1 fix 1 — one invite, one account (`firestore.rules`, users create).
 *
 * The users create rule now also requires, through `getAfter`, that the same
 * write consumes the invite for the new user. `app/invite/[token]/page.tsx`
 * (frozen; not imported) already does both in one transaction; `signUp` below
 * copies that transaction field for field. Project `demo-v051-invite`, so no
 * other suite clears this data.
 */

const PROJECT = 'demo-v051-invite';
let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

beforeEach(async () => {
  await testEnv.clearFirestore();
});

afterAll(async () => {
  await testEnv.cleanup();
});

async function seedAdminInvite(token: string) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'invites', token), {
      token,
      role: 'admin',
      sponsorId: null,
      sponsorName: 'Swaraj Agrotech',
      createdBy: 'boss',
      status: 'pending',
      expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
    });
  });
}

async function inviteOf(token: string) {
  let data: Record<string, unknown> | undefined;
  await testEnv.withSecurityRulesDisabled(async (context) => {
    data = (await getDoc(doc(context.firestore(), 'invites', token))).data();
  });
  return data!;
}

async function userExists(uid: string) {
  let exists = false;
  await testEnv.withSecurityRulesDisabled(async (context) => {
    exists = (await getDoc(doc(context.firestore(), 'users', uid))).exists();
  });
  return exists;
}

/**
 * The user document `app/invite/[token]` writes for an admin invite.
 * M6.4 E1 (pre-approved, plan §6.2): an admin invite creates Admin + client.
 */
const userDoc = (uid: string, token: string) => ({
  uid,
  name: `${uid} name`,
  email: `${uid}@example.com`,
  phone: '+919999999999',
  roles: ['admin', 'client'],
  sponsorId: null,
  status: 'active',
  createdBy: 'boss',
  createdAt: serverTimestamp(),
  sponsorInviteToken: token,
});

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
    const currentInvite = inviteSnap.data() as { status: string; expiresAt: Timestamp };
    if (currentInvite.status !== 'pending') throw new Error('Invite is no longer pending.');
    if (Timestamp.now().seconds >= currentInvite.expiresAt.seconds) throw new Error('Invite has expired.');
    transaction.update(inviteRef, { status: 'consumed', consumedBy: uid, consumedAt: serverTimestamp() });
    transaction.set(doc(firestore, 'users', uid), userDoc(uid, token));
  });
}

describe('v0.5.1 fix 1 — an admin invite makes exactly one account', () => {
  it('the first sign-up succeeds and consumes the invite', async () => {
    await seedAdminInvite('tok_admin');
    await assertSucceeds(signUp('first_admin', 'tok_admin'));

    expect(await userExists('first_admin')).toBe(true);
    const invite = await inviteOf('tok_admin');
    expect(invite.status).toBe('consumed');
    expect(invite.consumedBy).toBe('first_admin');
  });

  it('a second account using the same invite is denied, however it writes', async () => {
    await seedAdminInvite('tok_admin');
    await assertSucceeds(signUp('first_admin', 'tok_admin'));

    // Through the page's transaction it stops at "Invite is no longer pending."…
    await expect(signUp('second_admin', 'tok_admin')).rejects.toThrow('Invite is no longer pending.');

    // …and the rules refuse it directly: with the invite "consumed" again for the
    // second account in the same batch, and with the user document alone.
    const db = testEnv.authenticatedContext('second_admin').firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, 'invites', 'tok_admin'), { status: 'consumed', consumedBy: 'second_admin', consumedAt: serverTimestamp() });
    batch.set(doc(db, 'users', 'second_admin'), userDoc('second_admin', 'tok_admin'));
    await assertFails(batch.commit());
    await assertFails(setDoc(doc(db, 'users', 'second_admin'), userDoc('second_admin', 'tok_admin')));

    expect(await userExists('second_admin')).toBe(false);
    expect((await inviteOf('tok_admin')).consumedBy).toBe('first_admin');
  });

  it('a user document written without consuming the invite is denied, and the invite stays pending', async () => {
    await seedAdminInvite('tok_fresh');
    const db = testEnv.authenticatedContext('sneaky').firestore();
    await assertFails(setDoc(doc(db, 'users', 'sneaky'), userDoc('sneaky', 'tok_fresh')));

    expect(await userExists('sneaky')).toBe(false);
    expect((await inviteOf('tok_fresh')).status).toBe('pending');

    // The invite is still usable once, by the proper sign-up.
    await assertSucceeds(signUp('proper', 'tok_fresh'));
  });

  it('an invite consumed in the same write for someone else does not count', async () => {
    await seedAdminInvite('tok_other');
    const db = testEnv.authenticatedContext('impostor').firestore();
    const batch = writeBatch(db);
    batch.update(doc(db, 'invites', 'tok_other'), { status: 'consumed', consumedBy: 'someone_else', consumedAt: serverTimestamp() });
    batch.set(doc(db, 'users', 'impostor'), userDoc('impostor', 'tok_other'));
    await assertFails(batch.commit());
    expect(await userExists('impostor')).toBe(false);
  });
});
