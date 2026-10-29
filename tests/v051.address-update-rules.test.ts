import { describe, it, beforeAll, beforeEach, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteField, doc, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';

/**
 * v0.5.1 fix 6 — address edits are validated (`firestore.rules`, addresses
 * update).
 *
 * An update may change only the editable fields, and every field it writes must
 * pass the same type and non-empty checks as create. The writes
 * `components/AddressManager.tsx` makes (a full edit with `updatedAt`, and
 * `{ isDefault: false }` on the previous default) still work. Project
 * `demo-v051-address`, so no other suite clears this data.
 */

const PROJECT = 'demo-v051-address';
let testEnv: RulesTestEnvironment;

const ADDRESS = {
  name: 'Cleo Client',
  street: '1 Test Road',
  city: 'Pune',
  state: 'MH',
  postalCode: '411001',
  country: 'India',
  phone: '9999999999',
  isDefault: true,
};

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
    await setDoc(doc(context.firestore(), 'users', 'u1', 'addresses', 'a1'), {
      ...ADDRESS, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
  });
});

const addr = (uid = 'u1') => doc(testEnv.authenticatedContext(uid).firestore(), 'users', 'u1', 'addresses', 'a1');

describe('v0.5.1 fix 6 — an address update is validated like a create', () => {
  it('an extra field is denied', async () => {
    await assertFails(updateDoc(addr(), { label: 'Home', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(addr(), { city: 'Mumbai', createdAt: serverTimestamp() }));
  });

  it('a wrong type is denied', async () => {
    await assertFails(updateDoc(addr(), { postalCode: 411001 }));
    await assertFails(updateDoc(addr(), { name: ['Cleo'] }));
    await assertFails(updateDoc(addr(), { isDefault: 'yes' }));
  });

  it('an empty value is denied', async () => {
    await assertFails(updateDoc(addr(), { city: '' }));
    await assertFails(updateDoc(addr(), { street: '', updatedAt: serverTimestamp() }));
  });

  it('removing a required field is denied', async () => {
    await assertFails(updateDoc(addr(), { phone: deleteField() }));
  });

  it('a valid edit works: one field, the full form, and the default flag alone', async () => {
    await assertSucceeds(updateDoc(addr(), { city: 'Mumbai', updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(addr(), { ...ADDRESS, street: '2 New Lane', isDefault: false, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(addr(), { isDefault: true }));
  });

  it("another user still cannot edit someone's address (unchanged)", async () => {
    await assertFails(updateDoc(addr('u2'), { city: 'Mumbai', updatedAt: serverTimestamp() }));
  });
});
