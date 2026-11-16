import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/firebase-admin', () => ({
  db: {
    collection: vi.fn((collName) => ({
      doc: vi.fn((id) => ({
        path: `${collName}/${id}`,
        id,
      }))
    })),
  },
  FieldValue: {
    serverTimestamp: vi.fn(() => 'MOCKED_TIMESTAMP')
  }
}));

import {
  calculateDirectCommission,
  calculateChainCompletionBonus
} from '../lib/commission-engine';
import { generatePendingCommissionsForOrders } from '../lib/commission-server';
import type { CommissionConfig } from '../lib/types';

describe('Model 1 Commission Engine & Calculations', () => {
  it('calculates 10% direct commission correctly', () => {
    // ₹10,000 order = 1,000,000 paise -> 10% = 100,000 paise (₹1,000)
    const directPaise = calculateDirectCommission(1000000, 10);
    expect(directPaise).toBe(100000);
  });

  it('calculates 10% chain completion bonus based on direct child purchase amount', () => {
    // Direct child B made ₹10,000 qualifying purchase (1,000,000 paise)
    // 10% chain bonus = 100,000 paise (₹1,000)
    const bonusPaise = calculateChainCompletionBonus(1000000, 10);
    expect(bonusPaise).toBe(100000);
  });

  it('returns 0 for non-positive amounts', () => {
    expect(calculateDirectCommission(0, 10)).toBe(0);
    expect(calculateDirectCommission(-500, 10)).toBe(0);
    expect(calculateChainCompletionBonus(0, 10)).toBe(0);
  });
});

describe('Model 1 Server Logic: 2-Stage Referral Commission & Independent Chains', () => {
  const model1Config: CommissionConfig = {
    model: 'model1',
    directPercentage: 10,
    chainBonusPercentage: 10,
    chainDepth: 5,
    overallPercentage: 20,
    distributions: {
      length1: [100],
      length2: [60, 40],
      length3: [50, 30, 20],
      length4: [40, 30, 20, 10],
      length5: [40, 25, 20, 10, 5],
    },
    updatedAt: 'MOCKED_TIMESTAMP',
    updatedBy: 'admin',
  };

  it('pays 10% direct commission to direct sponsor A when B buys', async () => {
    // User hierarchy: A (sponsor) -> B (buyer)
    const mockOrder = {
      id: 'order_b_1',
      purchaseId: 'p1',
      sellerId: 'company_store',
      buyerId: 'user_B',
      amountPaise: 1000000, // ₹10,000
    };

    const mockDocs: Record<string, Record<string, unknown> | null> = {
      'users/user_B': { sponsorId: 'user_A', status: 'active' },
      'users/user_A': { sponsorId: null, status: 'active' },
      'memberPurchases/user_B': null,
      'chainCompletions/chain_user_A_user_B': null,
      'commissions/comm_order_b_1_user_A': null,
    };

    const mockTransaction = {
      get: vi.fn().mockImplementation(async (ref: { path: string }) => {
        const data = mockDocs[ref.path];
        if (data) {
          return { exists: true, data: () => data };
        }
        return { exists: false };
      }),
    };

    const writes = await generatePendingCommissionsForOrders(
      mockTransaction as unknown as FirebaseFirestore.Transaction,
      [mockOrder],
      model1Config
    );

    // Should include:
    // 1. memberPurchases/user_B write
    // 2. comm_order_b_1_user_A write (10% direct = 100,000 paise)
    const commWrites = writes.filter(w => w.ref.path.includes('comm_'));
    expect(commWrites).toHaveLength(1);
    expect(commWrites[0].ref.path).toBe('commissions/comm_order_b_1_user_A');
    expect(commWrites[0].data.amountPaise).toBe(100000);
    expect(commWrites[0].data.commissionType).toBe('direct');
    expect(commWrites[0].data.recipientId).toBe('user_A');

    const purchaseWrites = writes.filter(w => w.ref.path.includes('memberPurchases/'));
    expect(purchaseWrites).toHaveLength(1);
    expect(purchaseWrites[0].data.hasPurchased).toBe(true);
    expect(purchaseWrites[0].data.qualifyingPurchasePaise).toBe(1000000);
  });

  it('triggers 10% Chain Completion Bonus for A when 5-member chain completes (B4 buys)', async () => {
    // Chain: A -> B -> B1 -> B2 -> B3 -> B4 (5 members below A: B, B1, B2, B3, B4)
    // Buyer is B4
    // Direct sponsor of B4 is B3 -> gets 10% direct commission
    // Sponsor at 5 hops is A -> gets 10% chain completion bonus based on B's qualifying purchase (₹10,000)
    const mockOrder = {
      id: 'order_b4_1',
      purchaseId: 'p5',
      sellerId: 'company_store',
      buyerId: 'user_B4',
      amountPaise: 500000, // B4 buys ₹5,000
    };

    const mockDocs: Record<string, Record<string, unknown> | null> = {
      // User upline: B4 -> B3 -> B2 -> B1 -> B -> A
      'users/user_B4': { sponsorId: 'user_B3', status: 'active' },
      'users/user_B3': { sponsorId: 'user_B2', status: 'active', hasPurchased: true },
      'users/user_B2': { sponsorId: 'user_B1', status: 'active', hasPurchased: true },
      'users/user_B1': { sponsorId: 'user_B', status: 'active', hasPurchased: true },
      'users/user_B': { sponsorId: 'user_A', status: 'active', hasPurchased: true, qualifyingPurchasePaise: 1000000 },
      'users/user_A': { sponsorId: null, status: 'active' },

      // All 4 ancestors have purchased
      'memberPurchases/user_B': { hasPurchased: true, qualifyingPurchasePaise: 1000000 }, // ₹10,000
      'memberPurchases/user_B1': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B2': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B3': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B4': null,

      // Chain completion marker for A's leg B does not exist yet
      'chainCompletions/chain_user_A_user_B': null,
      'chainCompletions/chain_user_B3_user_B4': null,
    };

    const mockTransaction = {
      get: vi.fn().mockImplementation(async (ref: { path: string }) => {
        const data = mockDocs[ref.path];
        if (data) {
          return { exists: true, data: () => data };
        }
        return { exists: false };
      }),
    };

    const writes = await generatePendingCommissionsForOrders(
      mockTransaction as unknown as FirebaseFirestore.Transaction,
      [mockOrder],
      model1Config
    );

    // 1. Direct commission for B3 (10% of B4's ₹5,000 = 50,000 paise = ₹500)
    const directComm = writes.find(w => w.ref.path === 'commissions/comm_order_b4_1_user_B3');
    expect(directComm).toBeDefined();
    expect(directComm?.data.amountPaise).toBe(50000);
    expect(directComm?.data.commissionType).toBe('direct');
    expect(directComm?.data.recipientId).toBe('user_B3');

    // 2. Chain Completion Bonus for A (10% of B's ₹10,000 = 100,000 paise = ₹1,000)
    const chainComm = writes.find(w => w.ref.path === 'commissions/comm_order_b4_1_user_A_chain');
    expect(chainComm).toBeDefined();
    expect(chainComm?.data.amountPaise).toBe(100000);
    expect(chainComm?.data.commissionType).toBe('chain_completion');
    expect(chainComm?.data.recipientId).toBe('user_A');
    expect(chainComm?.data.legChildId).toBe('user_B');

    // 3. Chain Completion marker recorded for leg B
    const chainMarker = writes.find(w => w.ref.path === 'chainCompletions/chain_user_A_user_B');
    expect(chainMarker).toBeDefined();
    expect(chainMarker?.data.sponsorId).toBe('user_A');
    expect(chainMarker?.data.legChildId).toBe('user_B');
    expect(chainMarker?.data.bonusPaise).toBe(100000);
  });

  it('does NOT pay chain bonus again if chain has already completed (idempotency/concluded leg)', async () => {
    const mockOrder = {
      id: 'order_b4_2',
      purchaseId: 'p6',
      sellerId: 'company_store',
      buyerId: 'user_B4',
      amountPaise: 500000,
    };

    const mockDocs: Record<string, Record<string, unknown> | null> = {
      'users/user_B4': { sponsorId: 'user_B3', status: 'active' },
      'users/user_B3': { sponsorId: 'user_B2', status: 'active' },
      'users/user_B2': { sponsorId: 'user_B1', status: 'active' },
      'users/user_B1': { sponsorId: 'user_B', status: 'active' },
      'users/user_B': { sponsorId: 'user_A', status: 'active', qualifyingPurchasePaise: 1000000 },
      'users/user_A': { sponsorId: null, status: 'active' },

      'memberPurchases/user_B': { hasPurchased: true, qualifyingPurchasePaise: 1000000 },
      'memberPurchases/user_B1': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B2': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B3': { hasPurchased: true, qualifyingPurchasePaise: 500000 },

      // Already completed!
      'chainCompletions/chain_user_A_user_B': {
        sponsorId: 'user_A',
        legChildId: 'user_B',
        bonusPaise: 100000,
      },
    };

    const mockTransaction = {
      get: vi.fn().mockImplementation(async (ref: { path: string }) => {
        const data = mockDocs[ref.path];
        if (data) {
          return { exists: true, data: () => data };
        }
        return { exists: false };
      }),
    };

    const writes = await generatePendingCommissionsForOrders(
      mockTransaction as unknown as FirebaseFirestore.Transaction,
      [mockOrder],
      model1Config
    );

    // No chain bonus should be awarded for A since chain is already completed
    const chainComm = writes.find(w => w.ref.path.includes('user_A_chain'));
    expect(chainComm).toBeUndefined();
  });

  it('does NOT pay chain bonus if one member in the 5-person chain is inactive', async () => {
    // B2 has NOT made a qualifying purchase
    const mockOrder = {
      id: 'order_b4_3',
      purchaseId: 'p7',
      sellerId: 'company_store',
      buyerId: 'user_B4',
      amountPaise: 500000,
    };

    const mockDocs: Record<string, Record<string, unknown> | null> = {
      'users/user_B4': { sponsorId: 'user_B3', status: 'active' },
      'users/user_B3': { sponsorId: 'user_B2', status: 'active' },
      'users/user_B2': { sponsorId: 'user_B1', status: 'active' }, // hasPurchased is undefined/false
      'users/user_B1': { sponsorId: 'user_B', status: 'active' },
      'users/user_B': { sponsorId: 'user_A', status: 'active' },
      'users/user_A': { sponsorId: null, status: 'active' },

      'memberPurchases/user_B': { hasPurchased: true, qualifyingPurchasePaise: 1000000 },
      'memberPurchases/user_B1': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      // user_B2 has NO memberPurchases record!
      'memberPurchases/user_B2': null,
      'memberPurchases/user_B3': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'chainCompletions/chain_user_A_user_B': null,
    };

    const mockTransaction = {
      get: vi.fn().mockImplementation(async (ref: { path: string }) => {
        const data = mockDocs[ref.path];
        if (data) {
          return { exists: true, data: () => data };
        }
        return { exists: false };
      }),
    };

    const writes = await generatePendingCommissionsForOrders(
      mockTransaction as unknown as FirebaseFirestore.Transaction,
      [mockOrder],
      model1Config
    );

    // Chain bonus should NOT be awarded because B2 is inactive
    const chainComm = writes.find(w => w.ref.path.includes('user_A_chain'));
    expect(chainComm).toBeUndefined();
  });

  it('supports independent chains for multiple direct referrals (Team B, Team C, Team D)', async () => {
    // When C4 buys, A's chain for leg C completes independently of leg B
    const mockOrder = {
      id: 'order_c4_1',
      purchaseId: 'pc5',
      sellerId: 'company_store',
      buyerId: 'user_C4',
      amountPaise: 800000,
    };

    const mockDocs: Record<string, Record<string, unknown> | null> = {
      // Chain: A -> C -> C1 -> C2 -> C3 -> C4
      'users/user_C4': { sponsorId: 'user_C3', status: 'active' },
      'users/user_C3': { sponsorId: 'user_C2', status: 'active' },
      'users/user_C2': { sponsorId: 'user_C1', status: 'active' },
      'users/user_C1': { sponsorId: 'user_C', status: 'active' },
      'users/user_C': { sponsorId: 'user_A', status: 'active', qualifyingPurchasePaise: 1500000 }, // ₹15,000
      'users/user_A': { sponsorId: null, status: 'active' },

      'memberPurchases/user_C': { hasPurchased: true, qualifyingPurchasePaise: 1500000 },
      'memberPurchases/user_C1': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_C2': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_C3': { hasPurchased: true, qualifyingPurchasePaise: 500000 },

      // Chain B might already be completed, but Chain C is new!
      'chainCompletions/chain_user_A_user_B': { sponsorId: 'user_A', legChildId: 'user_B' },
      'chainCompletions/chain_user_A_user_C': null,
    };

    const mockTransaction = {
      get: vi.fn().mockImplementation(async (ref: { path: string }) => {
        const data = mockDocs[ref.path];
        if (data) {
          return { exists: true, data: () => data };
        }
        return { exists: false };
      }),
    };

    const writes = await generatePendingCommissionsForOrders(
      mockTransaction as unknown as FirebaseFirestore.Transaction,
      [mockOrder],
      model1Config
    );

    // Chain C bonus for A (10% of C's ₹15,000 = 150,000 paise = ₹1,500)
    const chainComm = writes.find(w => w.ref.path === 'commissions/comm_order_c4_1_user_A_chain');
    expect(chainComm).toBeDefined();
    expect(chainComm?.data.amountPaise).toBe(150000);
    expect(chainComm?.data.legChildId).toBe('user_C');

    const chainMarker = writes.find(w => w.ref.path === 'chainCompletions/chain_user_A_user_C');
    expect(chainMarker).toBeDefined();
    expect(chainMarker?.data.legChildId).toBe('user_C');
  });

  it('supports B starting their own independent chain when B5 buys', async () => {
    // Chain from B5: B5 -> B4 -> B3 -> B2 -> B1 -> B
    // Sponsor at hop 5 is B!
    // Direct child of B on this leg is B1.
    // When B5 buys, B earns 10% chain bonus on B1's purchase!
    const mockOrder = {
      id: 'order_b5_1',
      purchaseId: 'pb6',
      sellerId: 'company_store',
      buyerId: 'user_B5',
      amountPaise: 600000,
    };

    const mockDocs: Record<string, Record<string, unknown> | null> = {
      'users/user_B5': { sponsorId: 'user_B4', status: 'active' },
      'users/user_B4': { sponsorId: 'user_B3', status: 'active' },
      'users/user_B3': { sponsorId: 'user_B2', status: 'active' },
      'users/user_B2': { sponsorId: 'user_B1', status: 'active' },
      'users/user_B1': { sponsorId: 'user_B', status: 'active', qualifyingPurchasePaise: 1200000 }, // ₹12,000
      'users/user_B': { sponsorId: 'user_A', status: 'active' },

      'memberPurchases/user_B1': { hasPurchased: true, qualifyingPurchasePaise: 1200000 },
      'memberPurchases/user_B2': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B3': { hasPurchased: true, qualifyingPurchasePaise: 500000 },
      'memberPurchases/user_B4': { hasPurchased: true, qualifyingPurchasePaise: 500000 },

      'chainCompletions/chain_user_B_user_B1': null,
    };

    const mockTransaction = {
      get: vi.fn().mockImplementation(async (ref: { path: string }) => {
        const data = mockDocs[ref.path];
        if (data) {
          return { exists: true, data: () => data };
        }
        return { exists: false };
      }),
    };

    const writes = await generatePendingCommissionsForOrders(
      mockTransaction as unknown as FirebaseFirestore.Transaction,
      [mockOrder],
      model1Config
    );

    // Chain Completion Bonus for B on leg B1 (10% of B1's ₹12,000 = 120,000 paise = ₹1,200)
    const chainComm = writes.find(w => w.ref.path === 'commissions/comm_order_b5_1_user_B_chain');
    expect(chainComm).toBeDefined();
    expect(chainComm?.data.amountPaise).toBe(120000);
    expect(chainComm?.data.recipientId).toBe('user_B');
    expect(chainComm?.data.legChildId).toBe('user_B1');

    const chainMarker = writes.find(w => w.ref.path === 'chainCompletions/chain_user_B_user_B1');
    expect(chainMarker).toBeDefined();
    expect(chainMarker?.data.sponsorId).toBe('user_B');
    expect(chainMarker?.data.legChildId).toBe('user_B1');
  });
});
