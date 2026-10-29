import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, updateDoc } from 'firebase/firestore';
import type { Firestore } from 'firebase-admin/firestore';
import type { NextRequest } from 'next/server';

/**
 * v0.5.3 fix 1 — no sponsor changes from the browser (`firestore.rules`, users
 * update: `allow update: if false`; SI-5).
 *
 * On the emulator (project `demo-v053-sponsor`): the superadmin's client-SDK
 * sponsor change is denied, whatever it sets; the sponsor change through
 * `PATCH /api/admin/users/[uid]` (Admin SDK) still works and still refuses a
 * cycle.
 */

const PROJECT = 'demo-v053-sponsor';

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v053-sponsor', { super_token: 'super1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { PATCH } from '../app/api/admin/users/[uid]/route';

const adminDb = mockedDb as unknown as Firestore;
let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, '../firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 },
  });
}, 30000);

beforeEach(async () => {
  await reseed(adminDb, ['users'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ['users', 'alice', { uid: 'alice', roles: ['client'], status: 'active', name: 'Alice', sponsorId: null }],
    // bob sits below alice, so alice → bob would close a cycle.
    ['users', 'bob', { uid: 'bob', roles: ['client'], status: 'active', name: 'Bob', sponsorId: 'alice' }],
    ['users', 'carol', { uid: 'carol', roles: ['client'], status: 'active', name: 'Carol', sponsorId: null }],
  ]);
});

afterAll(async () => {
  await testEnv.cleanup();
});

const sponsorOf = async (uid: string) => (await adminDb.collection('users').doc(uid).get()).data()?.sponsorId;

const patch = (uid: string, body: unknown) =>
  PATCH(
    new Request(`http://localhost/api/admin/users/${uid}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer super_token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ uid }) }
  );

describe('v0.5.3 fix 1 — the rules deny every sponsor change from the client SDK', () => {
  it("the superadmin's valid sponsor change is denied", async () => {
    const db = testEnv.authenticatedContext('super1', { email: 'super1@example.com' }).firestore();
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { sponsorId: 'carol' }));
    expect(await sponsorOf('alice')).toBeNull();
  });

  it("the superadmin's sponsor clear and a cycle are denied too", async () => {
    const db = testEnv.authenticatedContext('super1', { email: 'super1@example.com' }).firestore();
    await assertFails(updateDoc(doc(db, 'users', 'bob'), { sponsorId: null }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { sponsorId: 'bob' }));
    expect(await sponsorOf('bob')).toBe('alice');
    expect(await sponsorOf('alice')).toBeNull();
  });

  it('a member cannot change their own user document', async () => {
    const db = testEnv.authenticatedContext('alice', { email: 'alice@example.com' }).firestore();
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { sponsorId: 'carol' }));
    await assertFails(updateDoc(doc(db, 'users', 'alice'), { name: 'Alice 2' }));
  });
});

describe('v0.5.3 fix 1 — the API is the one way to change a sponsor', () => {
  it("the superadmin's sponsor change through the API still works", async () => {
    const res = await patch('alice', { sponsorId: 'carol' });
    expect(res.status).toBe(200);
    expect(await sponsorOf('alice')).toBe('carol');
  });

  it('the API still refuses a cycle (409 CYCLE), writing nothing', async () => {
    const res = await patch('alice', { sponsorId: 'bob' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('CYCLE');
    expect(await sponsorOf('alice')).toBeNull();
  });
});
