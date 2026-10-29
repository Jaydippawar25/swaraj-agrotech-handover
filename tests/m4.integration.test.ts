import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { calculateCommissionDistribution } from '../lib/commission-engine';

let testEnv: RulesTestEnvironment;

describe('M4 Integration & Security', () => {
  beforeAll(async () => {
    const rules = readFileSync(resolve(__dirname, "../firestore.rules"), "utf8");
    testEnv = await initializeTestEnvironment({
      projectId: "demo-swaraj-agrotech-m4",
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

  it('rejects unauthorized commission configuration writes', async () => {
    const alice = testEnv.authenticatedContext('alice', { email: 'alice@test.com' });
    const db = alice.firestore();
    
    await expect(
      db.collection('settings').doc('commission').set({ overallPercentage: 10 })
    ).rejects.toThrow(); // Client can't write
  });

  it('allows reading own commissions using recipientId', async () => {
    const alice = testEnv.authenticatedContext('alice');
    const db = alice.firestore();
    
    // Setup data securely using admin
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore().collection('commissions').doc('comm_test_alice').set({
        recipientId: 'alice',
        amountPaise: 1000
      });
    });

    const doc = await db.collection('commissions').doc('comm_test_alice').get();
    expect(doc.exists).toBe(true);
  });

  it('prevents reading others commissions', async () => {
    const bob = testEnv.authenticatedContext('bob');
    const db = bob.firestore();
    
    await expect(
      db.collection('commissions').doc('comm_test_alice').get()
    ).rejects.toThrow();
  });

  it('prevents clients from creating commission records', async () => {
    const alice = testEnv.authenticatedContext('alice');
    const db = alice.firestore();
    
    await expect(
      db.collection('commissions').doc('comm_123_456').set({
        recipientId: 'alice',
        amountPaise: 1000
      })
    ).rejects.toThrow();
  });

  it('prevents clients from modifying commission records', async () => {
    const alice = testEnv.authenticatedContext('alice');
    const db = alice.firestore();
    
    await expect(
      db.collection('commissions').doc('comm_test_alice').update({
        status: 'available'
      })
    ).rejects.toThrow();
  });
});

describe('M4 Commission Constraints', () => {
  it('enforces exact paise conservation', () => {
    const pool = 100;
    const dist = calculateCommissionDistribution(pool, ['A', 'B', 'C'], [33, 33, 34]);
    const sum = dist.reduce((acc, curr) => acc + curr.amountPaise, 0);
    expect(sum).toBe(100);
  });
  
  it('throws on non-100% total distribution', () => {
    expect(() => calculateCommissionDistribution(100, ['A', 'B'], [50, 40])).toThrow();
  });
});
