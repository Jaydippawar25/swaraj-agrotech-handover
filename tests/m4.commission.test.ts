
import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/firebase-admin', () => ({
  db: {
    collection: vi.fn(() => ({
      doc: vi.fn((id) => ({ path: `mocked_path/${id}` }))
    })),
  },
  FieldValue: {
    serverTimestamp: vi.fn(() => 'MOCKED_TIMESTAMP')
  }
}));

import { calculateCommissionDistribution, calculateCommissionPool } from '../lib/commission-engine';
import type { CommissionConfig } from '../lib/types';

describe('M4 Commission Engine', () => {
  const config = {
    overallPercentage: 10,
    distributions: {
      length1: [100],
      length2: [60, 40],
      length3: [50, 30, 20],
      length4: [40, 30, 20, 10],
      length5: [40, 25, 20, 10, 5],
    }
  };

  it('calculates the commission pool correctly using integer maths', () => {
    // 100000 paise (1000 INR), 10% pool = 10000 paise (100 INR)
    const pool = calculateCommissionPool(100000, 10);
    expect(pool).toBe(10000);
  });

  it('fails if distribution does not total 100%', () => {
    expect(() => calculateCommissionDistribution(10000, ['A', 'B'], [60, 30])).toThrow('exactly 100%');
  });

  it('fails if chain length does not match distribution length', () => {
    expect(() => calculateCommissionDistribution(10000, ['A', 'B'], [100])).toThrow('match distribution length');
  });

  describe('1 person chain', () => {
    it('gives entire pool to seller', () => {
      const dist = calculateCommissionDistribution(10000, ['SellerA'], config.distributions.length1);
      expect(dist).toHaveLength(1);
      expect(dist[0].amountPaise).toBe(10000);
      expect(dist[0].sponsorPosition).toBe(1);
    });
  });

  describe('2 person chain', () => {
    it('distributes 60/40 correctly', () => {
      const dist = calculateCommissionDistribution(10000, ['SellerA', 'Sponsor1'], config.distributions.length2);
      expect(dist).toHaveLength(2);
      expect(dist[0].amountPaise).toBe(6000);
      expect(dist[1].amountPaise).toBe(4000);
      
      const sum = dist.reduce((a, b) => a + b.amountPaise, 0);
      expect(sum).toBe(10000);
    });
  });

  describe('5 person chain', () => {
    it('distributes according to length5 config exactly', () => {
      const pool = 10000;
      const dist = calculateCommissionDistribution(
        pool, 
        ['SellerA', 'Sponsor1', 'Sponsor2', 'Sponsor3', 'Sponsor4'], 
        config.distributions.length5
      );
      expect(dist).toHaveLength(5);
      expect(dist[0].amountPaise).toBe(4000);
      expect(dist[1].amountPaise).toBe(2500);
      expect(dist[2].amountPaise).toBe(2000);
      expect(dist[3].amountPaise).toBe(1000);
      expect(dist[4].amountPaise).toBe(500);
      
      const sum = dist.reduce((a, b) => a + b.amountPaise, 0);
      expect(sum).toBe(10000);
    });
  });

  describe('Rounding behaviour (Exact money safety)', () => {
    it('gives remainders to the seller (position 1) to ensure sum exactly matches the pool', () => {
      // Pool = 3333, distribution 50/30/20
      // 50% = 1666.5 -> 1666
      // 30% = 999.9 -> 999
      // 20% = 666.6 -> 666
      // Sum = 3331. Remainder = 2
      // Seller gets 1666 + 2 = 1668
      const pool = 3333;
      const dist = calculateCommissionDistribution(
        pool, 
        ['SellerA', 'Sponsor1', 'Sponsor2'], 
        config.distributions.length3
      );
      
      expect(dist[0].amountPaise).toBe(1668);
      expect(dist[1].amountPaise).toBe(999);
      expect(dist[2].amountPaise).toBe(666);
      
      const sum = dist.reduce((a, b) => a + b.amountPaise, 0);
      expect(sum).toBe(pool);
    });
  });

});


import { generatePendingCommissionsForOrders } from '../lib/commission-server';

describe('Server-side logic: generatePendingCommissionsForOrders', () => {
  it('generates correct deterministic IDs and idempotently writes', async () => {
    const fakeConfig = {
      overallPercentage: 10,
      distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 20, 10, 5] }
    };

    const mockOrders = [{ id: 'order123', amountPaise: 100000, sellerId: 'seller1', purchaseId: 'p1', buyerId: 'buyer1' }];
    
    // Fake transaction to mock db.get
    const fakeTransaction = {
      get: vi.fn().mockImplementation(async (ref) => {
        if (ref.path.includes('comm_')) return { exists: false };
        if (ref.path.includes('seller1')) return { exists: true, data: () => ({ sponsorId: 'sponsor1' }) };
        if (ref.path.includes('sponsor1')) return { exists: true, data: () => ({ sponsorId: null }) };
        return { exists: false };
      })
    };

    const writes = await generatePendingCommissionsForOrders(
      fakeTransaction as unknown as FirebaseFirestore.Transaction,
      mockOrders,
      fakeConfig as unknown as CommissionConfig
    );
    
    expect(writes).toHaveLength(2); // Seller + Sponsor1
    // The ref object is returned by the mock, we can just check the IDs generated
    // Since our mock returns { path: 'mocked_path/id' }
    expect(writes[0].ref.path).toContain('comm_order123_seller1');
    expect(writes[1].ref.path).toContain('comm_order123_sponsor1');
    
    // Check that historical snapshot is preserved in the write
    expect(writes[0].data.snapshot).toEqual({
      overallPercentage: 10,
      distributionUsed: [60, 40]
    });
  });

  it('preserves existing commissions if already exists (idempotency)', async () => {
    const fakeConfig = {
      overallPercentage: 10,
      distributions: { length1: [100], length2: [60, 40], length3: [50, 30, 20], length4: [40, 30, 20, 10], length5: [40, 25, 20, 10, 5] }
    };

    const mockOrders = [{ id: 'order123', amountPaise: 100000, sellerId: 'seller1', purchaseId: 'p1', buyerId: 'buyer1' }];
    
    const fakeTransaction = {
      get: vi.fn().mockImplementation(async (ref) => {
        if (ref.path.includes('seller1') && !ref.path.includes('comm_')) return { exists: true, data: () => ({ sponsorId: null }) };
        if (ref.path.includes('comm_order123_seller1')) return { exists: true }; // Already created
        return { exists: false };
      })
    };

    const writes = await generatePendingCommissionsForOrders(
      fakeTransaction as unknown as FirebaseFirestore.Transaction,
      mockOrders,
      fakeConfig as unknown as CommissionConfig
    );
    
    expect(writes).toHaveLength(0); // Should skip because it exists
  });
});

