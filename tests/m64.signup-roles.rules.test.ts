import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';

/**
 * M6.4 E1 — sign-up writes the invite's role set (plan §2.1, SI-28; X1 and X2).
 *
 * `firestore.rules`, users create: `roles` must be ["admin","client"] for an
 * admin invite and ["client"] for any other accepted invite (a client invite,
 * or one with no role). The conditional (`?:`) expression is run here in the
 * emulator. `app/invite/[token]/page.tsx` is frozen apart from X1, so it isn't
 * imported: `pageSignUp` copies its transaction field for field, and the last
 * block checks the page's source still writes exactly that expression and caps
 * Full name at 80 characters. Project `demo-m64-signup-roles`.
 */

const PROJECT = 'demo-m64-signup-roles';
const PAGE = resolve(__dirname, '../app/invite/[token]/page.tsx');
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

/** An invite as `POST /api/admin/invites` stores it; `role: undefined` leaves the field out. */
async function seedInvite(token: string, role: string | undefined, sponsorId: string | null) {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const data: Record<string, unknown> = {
      token,
      sponsorId,
      sponsorName: sponsorId ?? 'Swaraj Agrotech',
      createdBy: 'boss',
      status: 'pending',
      expiresAt: Timestamp.fromDate(new Date(Date.now() + 7 * 24 * 3600 * 1000)),
    };
    if (role !== undefined) data.role = role;
    await setDoc(doc(db, 'invites', token), data);
    if (sponsorId) await setDoc(doc(db, 'users', sponsorId), { uid: sponsorId, roles: ['client'], status: 'active' });
  });
}

const adminInvite = (token = 'tok_admin') => seedInvite(token, 'admin', null);
const clientInvite = (token = 'tok_client') => seedInvite(token, 'client', 'sponsor1');

/** The sign-up transaction, writing `roles` as given (or, when omitted, as the page does). */
function signUp(uid: string, token: string, roles?: string[]) {
  const firestore = testEnv.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
  return runTransaction(firestore, async (transaction) => {
    const inviteRef = doc(firestore, 'invites', token);
    const inviteSnap = await transaction.get(inviteRef);
    if (!inviteSnap.exists()) throw new Error('Invite not found.');
    const currentInvite = inviteSnap.data() as { status: string; expiresAt: Timestamp; role?: string; sponsorId?: string | null; createdBy?: string };
    if (currentInvite.status !== 'pending') throw new Error('Invite is no longer pending.');
    if (Timestamp.now().seconds >= currentInvite.expiresAt.seconds) throw new Error('Invite has expired.');
    transaction.update(inviteRef, { status: 'consumed', consumedBy: uid, consumedAt: serverTimestamp() });
    transaction.set(doc(firestore, 'users', uid), {
      uid,
      name: `${uid} name`,
      email: `${uid}@example.com`,
      phone: '+919999999999',
      // X1: the page's expression.
      roles: roles ?? (currentInvite.role === 'admin' ? ['admin', 'client'] : ['client']),
      sponsorId: currentInvite.sponsorId ?? null,
      status: 'active',
      createdBy: currentInvite.createdBy ?? '',
      createdAt: serverTimestamp(),
      sponsorInviteToken: token,
    });
  });
}

async function stored(uid: string) {
  let data: Record<string, unknown> | undefined;
  await testEnv.withSecurityRulesDisabled(async (context) => {
    data = (await getDoc(doc(context.firestore(), 'users', uid))).data();
  });
  return data;
}

describe('an admin invite creates Admin + client', () => {
  it('the page\'s own write succeeds, with roles ["admin","client"] and no sponsor', async () => {
    await adminInvite();
    await assertSucceeds(signUp('newadmin', 'tok_admin'));
    expect(await stored('newadmin')).toMatchObject({ roles: ['admin', 'client'], sponsorId: null });
  });

  it.each([
    ['Admin only (the pre-M6.4 write)', ['admin']],
    ['Client only', ['client']],
    ['the set in another order', ['client', 'admin']],
    ['with superadmin', ['superadmin', 'admin', 'client']],
  ])('%s is denied, and no user is created', async (_label, roles) => {
    await adminInvite();
    await assertFails(signUp('newadmin', 'tok_admin', roles));
    expect(await stored('newadmin')).toBeUndefined();
  });
});

describe('every other accepted invite creates Client only', () => {
  it('a client invite: the page\'s own write succeeds with roles ["client"]', async () => {
    await clientInvite();
    await assertSucceeds(signUp('newbie', 'tok_client'));
    expect(await stored('newbie')).toMatchObject({ roles: ['client'], sponsorId: 'sponsor1' });
  });

  it('an invite with no role: the page\'s own write succeeds with roles ["client"]', async () => {
    await seedInvite('tok_norole', undefined, 'sponsor1');
    await assertSucceeds(signUp('newbie', 'tok_norole'));
    expect((await stored('newbie'))?.roles).toEqual(['client']);
  });

  it.each([
    ['Admin + client', ['admin', 'client']],
    ['Admin only', ['admin']],
    ['Superadmin', ['superadmin']],
  ])('a client invite writing %s is denied', async (_label, roles) => {
    await clientInvite();
    await assertFails(signUp('newbie', 'tok_client', roles));
    expect(await stored('newbie')).toBeUndefined();
  });

  it.each([
    ['superadmin', ['client']],
    ['superadmin', ['superadmin']],
    ['not_a_role', ['client']],
  ])('an invite with role %s is still refused, whatever is written (%j)', async (role, roles) => {
    await seedInvite('tok_bad', role, null);
    await assertFails(signUp('newbie', 'tok_bad', roles));
    expect(await stored('newbie')).toBeUndefined();
  });
});

describe('the sign-up page (X1)', () => {
  const src = readFileSync(PAGE, 'utf8');

  it('writes exactly the roles expression the rule expects, and nothing else for roles', () => {
    expect(src).toContain('roles: currentInvite.role === "admin" ? ["admin", "client"] : ["client"],');
    expect(src.match(/roles:/g)).toHaveLength(1);
  });

  it('Full name stops at 80 characters (v0.5.3 DV1), the rule\'s limit', () => {
    expect(src).toMatch(/label="Full name"[\s\S]{0,200}maxLength=\{80\}/);
    expect(src.match(/maxLength=\{80\}/g)).toHaveLength(1);
  });
});
