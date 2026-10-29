import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * I-03 (P0) — a sponsor cycle put the same recipient in the chain twice.
 * Because commission IDs are `comm_{orderId}_{recipientId}`, the duplicate
 * writes collapsed onto one document and the pool was silently
 * under-distributed. `resolveSponsorChain` now stops at the first repeat.
 */

const sponsorGraph: Record<string, string | null> = {
  // S -> A -> S  (2-cycle)
  S: 'A',
  A: 'S',
  // selfLoop -> selfLoop
  selfLoop: 'selfLoop',
  // T -> B -> C -> B  (cycle that does not include the seller)
  T: 'B',
  B: 'C',
  C: 'B',
  // clean 5+ chain
  n1: 'n2',
  n2: 'n3',
  n3: 'n4',
  n4: 'n5',
  n5: 'n6',
  n6: null,
};

vi.mock('@/lib/firebase-admin', () => ({
  auth: { verifyIdToken: vi.fn() },
  db: {
    collection: vi.fn((col: string) => ({
      doc: vi.fn((id: string) => ({ path: `${col}/${id}`, id })),
    })),
  },
  FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
  Timestamp: { fromDate: vi.fn() },
}));

/** A partial transaction: `resolveSponsorChain` only ever calls `get`. */
const mockTxn = {
  get: async (ref: { path: string }) => {
    const id = String(ref.path).split('/')[1];
    if (id in sponsorGraph) {
      return { exists: true, data: () => ({ sponsorId: sponsorGraph[id] }) };
    }
    // commission docs never pre-exist in these tests
    return { exists: false };
  },
} as unknown as FirebaseFirestore.Transaction;

import { resolveSponsorChain, generatePendingCommissionsForOrders } from '../lib/commission-server';
import type { CommissionConfig } from '../lib/types';

describe('M5.1a I-03 — resolveSponsorChain is cycle-safe', () => {
  beforeEach(() => vi.clearAllMocks());

  it('1. truncates a 2-cycle S -> A -> S to [S, A]', async () => {
    expect(await resolveSponsorChain(mockTxn, 'S')).toEqual(['S', 'A']);
  });

  it('2. truncates a self-loop to a single entry', async () => {
    expect(await resolveSponsorChain(mockTxn, 'selfLoop')).toEqual(['selfLoop']);
  });

  it('3. truncates T -> B -> C -> B to [T, B, C]', async () => {
    expect(await resolveSponsorChain(mockTxn, 'T')).toEqual(['T', 'B', 'C']);
  });

  it('4. leaves an acyclic chain untouched and still caps it at 5', async () => {
    expect(await resolveSponsorChain(mockTxn, 'n1')).toEqual(['n1', 'n2', 'n3', 'n4', 'n5']);
  });

  it('5. never returns a duplicate recipient', async () => {
    for (const seller of ['S', 'A', 'selfLoop', 'T', 'B', 'C', 'n1']) {
      const chain = await resolveSponsorChain(mockTxn, seller);
      expect(new Set(chain).size, `chain for ${seller} has duplicates`).toBe(chain.length);
    }
  });
});

describe('M5.1a I-03 — commission conservation under a corrupt sponsor graph', () => {
  const config = {
    overallPercentage: 10,
    distributions: {
      length1: [100],
      length2: [60, 40],
      length3: [50, 30, 20],
      length4: [40, 30, 20, 10],
      length5: [40, 25, 15, 12, 8],
    },
    // The engine reads only the two fields above; the audit fields are supplied
    // so the fixture satisfies CommissionConfig.
    updatedAt: 0,
    updatedBy: 'test',
  } satisfies CommissionConfig;

  beforeEach(() => vi.clearAllMocks());

  it('6. a cyclic chain yields unique IDs and distributes the pool exactly', async () => {
    const order = {
      id: 'order_cyc',
      purchaseId: 'p1',
      sellerId: 'S',
      buyerId: 'buyer1',
      amountPaise: 100000, // pool = 10000
    };

    const writes = await generatePendingCommissionsForOrders(mockTxn, [order], config);

    // Two recipients (S and A), not three, and no duplicate document IDs.
    const ids = writes.map((w) => w.ref.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toEqual(['comm_order_cyc_S', 'comm_order_cyc_A']);

    // It used the 2-person split, exactly as a genuinely short chain would.
    const pool = 10000;
    const total = writes.reduce((acc: number, w) => acc + w.data.amountPaise, 0);
    expect(total).toBe(pool); // conservation
    expect(writes[0].data.amountPaise).toBe(6000);
    expect(writes[1].data.amountPaise).toBe(4000);
    expect(writes[0].data.snapshot.distributionUsed).toEqual([60, 40]);
  });

  it('7. a self-loop seller takes the whole pool once', async () => {
    const order = {
      id: 'order_self',
      purchaseId: 'p2',
      sellerId: 'selfLoop',
      buyerId: 'buyer1',
      amountPaise: 100000,
    };

    const writes = await generatePendingCommissionsForOrders(mockTxn, [order], config);
    expect(writes).toHaveLength(1);
    expect(writes[0].ref.id).toBe('comm_order_self_selfLoop');
    expect(writes[0].data.amountPaise).toBe(10000);
    expect(writes[0].data.snapshot.distributionUsed).toEqual([100]);
  });

  it('8. an acyclic chain is unaffected (byte-identical behaviour)', async () => {
    const order = {
      id: 'order_clean',
      purchaseId: 'p3',
      sellerId: 'n1',
      buyerId: 'buyer1',
      amountPaise: 100000,
    };

    const writes = await generatePendingCommissionsForOrders(mockTxn, [order], config);
    expect(writes.map((w) => w.ref.id)).toEqual([
      'comm_order_clean_n1',
      'comm_order_clean_n2',
      'comm_order_clean_n3',
      'comm_order_clean_n4',
      'comm_order_clean_n5',
    ]);
    const total = writes.reduce((acc: number, w) => acc + w.data.amountPaise, 0);
    expect(total).toBe(10000);
    expect(writes.map((w) => w.data.amountPaise)).toEqual([4000, 2500, 1500, 1200, 800]);
  });
});
