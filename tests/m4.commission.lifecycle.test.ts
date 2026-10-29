import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';

let testEnv: RulesTestEnvironment;

describe('M4 Commission Lifecycle & Order Access Security', () => {
  beforeAll(async () => {
    const rules = readFileSync(resolve(__dirname, "../firestore.rules"), "utf8");
    testEnv = await initializeTestEnvironment({
      projectId: "demo-swaraj-agrotech-m4-lifecycle",
      firestore: {
        rules,
        host: "127.0.0.1",
        port: 8080,
      },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it('allows Admin to view all orders via secure backend, but denies generic client read', async () => {
    // Note: The /api/admin/orders route bypasses rules using Admin SDK. 
    // This test proves that the client-side rule correctly DENIES a generic list.
    const admin = testEnv.authenticatedContext('admin_user', { email: 'admin@test.com', roles: ['admin'] });
    const adminDb = admin.firestore();
    
    const alice = testEnv.authenticatedContext('alice_buyer');
    const aliceDb = alice.firestore();
    
    // We expect both to fail a generic client-side list because our rules say:
    // allow list: if resource.data.buyerId == request.auth.uid || resource.data.sellerId == request.auth.uid;
    // Admins must use the API.
    await expect(adminDb.collection('orders').get()).rejects.toThrow();
    await expect(aliceDb.collection('orders').get()).rejects.toThrow();
  });

  it('allows buyer to view their own order and blocks viewing others', async () => {
    const alice = testEnv.authenticatedContext('alice_buyer');
    const bob = testEnv.authenticatedContext('bob_buyer');
    const aliceDb = alice.firestore();
    const bobDb = bob.firestore();
    
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore().collection('orders').doc('order_alice').set({
        buyerId: 'alice_buyer',
        sellerId: 'some_seller'
      });
    });

    const aliceDoc = await aliceDb.collection('orders').doc('order_alice').get();
    expect(aliceDoc.exists).toBe(true);

    await expect(bobDb.collection('orders').doc('order_alice').get()).rejects.toThrow();
  });

  it('allows seller to view their own sold orders and blocks viewing others', async () => {
    const seller = testEnv.authenticatedContext('my_seller');
    const otherSeller = testEnv.authenticatedContext('other_seller');
    
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore().collection('orders').doc('order_seller').set({
        buyerId: 'some_buyer',
        sellerId: 'my_seller'
      });
    });

    const doc = await seller.firestore().collection('orders').doc('order_seller').get();
    expect(doc.exists).toBe(true);

    await expect(otherSeller.firestore().collection('orders').doc('order_seller').get()).rejects.toThrow();
  });

  it('prevents buyers from updating order status directly', async () => {
    const alice = testEnv.authenticatedContext('alice_buyer');
    await expect(alice.firestore().collection('orders').doc('order_alice').update({
      deliveryStatus: 'shipped'
    })).rejects.toThrow();
  });

});
