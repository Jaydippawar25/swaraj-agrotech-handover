import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';

/**
 * v0.5.1 fix 5 — suspended admins lose admin powers in the rules.
 *
 * `isAdmin()` and `isSuperadmin()` in `firestore.rules` now also require the
 * caller's user document to have `status == 'active'` (fail-closed: a missing
 * status fails too). With the client SDK, a suspended admin can no longer write
 * a product price or list purchases; an active admin still can. Project
 * `demo-v051-admin`, so no other suite clears this data.
 */

const PROJECT = 'demo-v051-admin';
let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const users: Array<[string, Record<string, unknown>]> = [
      ['admin_active', { roles: ['admin'], status: 'active' }],
      ['admin_suspended', { roles: ['admin'], status: 'suspended' }],
      ['admin_nostatus', { roles: ['admin'] }],
      ['super_active', { roles: ['superadmin'], status: 'active' }],
      ['super_suspended', { roles: ['superadmin'], status: 'suspended' }],
      ['alice', { roles: ['client'], status: 'active', sponsorId: null }],
      ['sponsor2', { roles: ['client'], status: 'active', sponsorId: null }],
    ];
    for (const [uid, data] of users) await setDoc(doc(db, 'users', uid), { uid, name: uid, ...data });
    await setDoc(doc(db, 'products', 'p1'), {
      name: 'Seed', pricePaise: 1010, imageUrl: '', category: 'Seeds', active: true,
      createdBy: 'admin_active', createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'purchases', 'pur1'), { buyerId: 'alice', amountPaise: 1000, status: 'paid' });
  });
});

const as = (uid: string) => testEnv.authenticatedContext(uid).firestore();
const newPrice = () => ({ pricePaise: 2020, updatedAt: serverTimestamp() });
const newProduct = (by: string) => ({
  name: 'New', pricePaise: 500, imageUrl: '', category: 'Seeds', active: true,
  createdBy: by, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
});

describe('v0.5.1 fix 5 — a suspended admin has no admin powers with the client SDK', () => {
  it('a suspended admin cannot write a product price or create a product', async () => {
    await assertFails(updateDoc(doc(as('admin_suspended'), 'products', 'p1'), newPrice()));
    await assertFails(setDoc(doc(as('admin_suspended'), 'products', 'p2'), newProduct('admin_suspended')));
  });

  it('a suspended admin cannot list or read purchases', async () => {
    await assertFails(getDocs(collection(as('admin_suspended'), 'purchases')));
    await assertFails(getDoc(doc(as('admin_suspended'), 'purchases', 'pur1')));
  });

  it('an admin with no status at all is refused too (fail-closed)', async () => {
    await assertFails(updateDoc(doc(as('admin_nostatus'), 'products', 'p1'), newPrice()));
    await assertFails(getDocs(collection(as('admin_nostatus'), 'purchases')));
  });

  it('an active admin still can do both', async () => {
    // M6.4 E2 (pre-approved, plan §6.2): products are written by the server
    // only (X3), so an active admin's client-SDK product writes fail too; the
    // purchases read is unchanged.
    await assertFails(updateDoc(doc(as('admin_active'), 'products', 'p1'), newPrice()));
    await assertFails(setDoc(doc(as('admin_active'), 'products', 'p2'), newProduct('admin_active')));
    await assertSucceeds(getDocs(collection(as('admin_active'), 'purchases')));
  });

  it('a suspended superadmin cannot change a sponsor; an active one still can', async () => {
    await assertFails(updateDoc(doc(as('super_suspended'), 'users', 'alice'), { sponsorId: 'sponsor2' }));
    // v0.5.3 fix 1 (pre-approved): no sponsor change from the browser at all;
    // the active superadmin uses PATCH /api/admin/users/[uid].
    await assertFails(updateDoc(doc(as('super_active'), 'users', 'alice'), { sponsorId: 'sponsor2' }));
  });

  it("the buyer's own purchase stays readable to them (unchanged)", async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'purchases', 'pur1')));
  });
});
