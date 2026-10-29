import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';

/**
 * v0.5.3 fix 3 — sign-up matches the signed-in account and has length limits
 * (`firestore.rules`, users create).
 *
 * `app/invite/[token]/page.tsx` (frozen; not imported) passes the email as
 * typed to `createUserWithEmailAndPassword` and writes the same string to the
 * profile. Firebase Auth keeps the account's email in lower case, so the rule
 * compares both lower-cased. `signUp` copies the page's transaction field for
 * field; the phone is "" or "+91" and at most 10 digits, as the page writes it.
 * Project `demo-v053-signup`.
 */

const PROJECT = 'demo-v053-signup';
let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users', 'sponsor1'), { uid: 'sponsor1', roles: ['client'], status: 'active', name: 'Sponsor' });
    await setDoc(doc(db, 'invites', 'tok1'), {
      token: 'tok1',
      role: 'client',
      sponsorId: 'sponsor1',
      sponsorName: 'Sponsor',
      createdBy: 'sponsor1',
      status: 'pending',
      expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
    });
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

type Profile = { name: string; email: string; phone: string };
const PROFILE: Profile = { name: 'Asha Test', email: 'asha.test@example.com', phone: '+919876543210' };

/** The page's sign-up transaction, as `uid` signed in with `tokenEmail` (no claim when undefined). */
function signUp(uid: string, tokenEmail: string | undefined, profile: Partial<Profile> = {}) {
  const firestore = testEnv.authenticatedContext(uid, tokenEmail === undefined ? {} : { email: tokenEmail }).firestore();
  const p = { ...PROFILE, ...profile };
  return runTransaction(firestore, async (transaction) => {
    const inviteRef = doc(firestore, 'invites', 'tok1');
    const invite = (await transaction.get(inviteRef)).data() as { role?: string; sponsorId?: string | null; createdBy?: string };
    transaction.update(inviteRef, { status: 'consumed', consumedBy: uid, consumedAt: serverTimestamp() });
    transaction.set(doc(firestore, 'users', uid), {
      uid,
      name: p.name,
      email: p.email,
      phone: p.phone,
      // M6.4 E1 (pre-approved, plan §6.2): the page's new roles expression.
      roles: invite.role === 'admin' ? ['admin', 'client'] : ['client'],
      sponsorId: invite.sponsorId ?? null,
      status: 'active',
      createdBy: invite.createdBy ?? '',
      createdAt: serverTimestamp(),
      sponsorInviteToken: 'tok1',
    });
  });
}

async function userExists(uid: string) {
  let exists = false;
  await testEnv.withSecurityRulesDisabled(async (context) => {
    exists = (await getDoc(doc(context.firestore(), 'users', uid))).exists();
  });
  return exists;
}

describe('v0.5.3 fix 3 — the profile email is the signed-in account’s', () => {
  it('a matching email signs up', async () => {
    await assertSucceeds(signUp('u1', 'asha.test@example.com'));
    expect(await userExists('u1')).toBe(true);
  });

  it('a mixed-case typed email (Asha.Test@Example.com) still signs up: Auth holds it in lower case', async () => {
    await assertSucceeds(signUp('u1', 'asha.test@example.com', { email: 'Asha.Test@Example.com' }));
    expect(await userExists('u1')).toBe(true);
  });

  it('a mismatched email is denied, and the invite stays pending', async () => {
    await assertFails(signUp('u1', 'asha.test@example.com', { email: 'someone.else@example.com' }));
    expect(await userExists('u1')).toBe(false);
  });

  it('an account with no email claim is denied', async () => {
    await assertFails(signUp('u1', undefined));
    expect(await userExists('u1')).toBe(false);
  });
});

describe('v0.5.3 fix 3 — length limits', () => {
  it('a name of 80 characters and an empty or 13-character phone sign up', async () => {
    await assertSucceeds(signUp('u1', 'asha.test@example.com', { name: 'n'.repeat(80), phone: '' }));
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', 'sponsor1'), { uid: 'sponsor1', roles: ['client'], status: 'active' });
      await setDoc(doc(context.firestore(), 'invites', 'tok1'), {
        token: 'tok1', role: 'client', sponsorId: 'sponsor1', createdBy: 'sponsor1', status: 'pending',
        expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
      });
    });
    await assertSucceeds(signUp('u2', 'u2@example.com', { email: 'u2@example.com', phone: '+919876543210' }));
  });

  it('a name over 80 characters is denied', async () => {
    await assertFails(signUp('u1', 'asha.test@example.com', { name: 'n'.repeat(81) }));
    expect(await userExists('u1')).toBe(false);
  });

  it('an empty name is denied', async () => {
    await assertFails(signUp('u1', 'asha.test@example.com', { name: '' }));
  });

  it('a phone over 13 characters is denied', async () => {
    await assertFails(signUp('u1', 'asha.test@example.com', { phone: '+9198765432101' }));
    expect(await userExists('u1')).toBe(false);
  });
});
