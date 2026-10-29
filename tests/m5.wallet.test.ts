import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { creditCommissionToWallet } from '../lib/wallet-server';

/** The only part of a document reference these mocks hand around. */
type MockRef = { path: string; id?: string };

describe('M5 Wallet logic', () => {
  let mockT: FirebaseFirestore.Transaction;
  let mockDb: FirebaseFirestore.Firestore;
  let walletTxnExists = false;
  let tSetMock: Mock;

  beforeEach(() => {
    walletTxnExists = false;
    tSetMock = vi.fn();
    
    mockT = {
      get: vi.fn(async (ref: MockRef) => {
        if (ref.path.includes('walletTransactions')) {
          return { exists: walletTxnExists };
        }
        return { exists: false };
      }),
      set: tSetMock,
      update: vi.fn()
    } as unknown as FirebaseFirestore.Transaction;

    mockDb = {
      collection: vi.fn((col: string) => ({
        doc: vi.fn((id: string) => ({
          path: `${col}/${id}`,
          id
        }))
      }))
    } as unknown as FirebaseFirestore.Firestore;
  });

  it('1. Wallet: exactly once credit for available commission', async () => {
    const comm = {
      id: 'comm1',
      recipientId: 'user1',
      status: 'available' as const,
      amountPaise: 5000,
      orderId: 'order1',
      purchaseId: 'p1',
      sellerId: 'user1',
      buyerId: 'user2',
      sponsorPosition: 1,
      orderTotalPaise: 10000,
      commissionPoolPaise: 1000,
      createdAt: 'time',
      availableAt: 'time',
      reversedAt: null,
      snapshot: { overallPercentage: 10, distributionUsed: [100] }
    };
    
    const writeFn = await creditCommissionToWallet(mockT, mockDb, comm);
    expect(writeFn).toBeDefined();
    if (writeFn) writeFn();
    
    // Check it writes to walletTxn and wallet
    expect(tSetMock).toHaveBeenCalledTimes(2);
    expect(tSetMock.mock.calls[0][0].path).toBe('walletTransactions/wallet_txn_comm_comm1');
    expect(tSetMock.mock.calls[1][0].path).toBe('wallets/user1');
    // Balance increment
    expect(tSetMock.mock.calls[1][1].balancePaise).toHaveProperty('isEqual'); // FieldValue.increment is a FieldValue object
    
    // Test idempotency
    walletTxnExists = true;
    const writeFn2 = await creditCommissionToWallet(mockT, mockDb, comm);
    expect(writeFn2).toBeNull(); // returns null if already credited
  });

  it('2. Wallet: throws on non-available commission', async () => {
    const comm = {
      id: 'comm1',
      recipientId: 'user1',
      status: 'pending' as const, // NOT available
      amountPaise: 5000,
      orderId: 'order1',
      purchaseId: 'p1',
      sellerId: 'user1',
      buyerId: 'user2',
      sponsorPosition: 1,
      orderTotalPaise: 10000,
      commissionPoolPaise: 1000,
      createdAt: 'time',
      availableAt: null,
      reversedAt: null,
      snapshot: { overallPercentage: 10, distributionUsed: [100] }
    };
    
    await expect(creditCommissionToWallet(mockT, mockDb, comm)).rejects.toThrow('Cannot credit wallet for commission status: pending');
  });

});
