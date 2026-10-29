import { describe, it, expect, beforeEach } from 'vitest';
import { fake, db, FakeTxn } from './helpers/fake-firestore';
import { creditWalletEntry } from '../lib/wallet-server';
import { ReportDataError, walletMovement } from '../lib/reports/metrics';

/**
 * M6.3 D2 — `creditWalletEntry` (plan B5, Rev 5) and the two new wallet types
 * in the reports (F9). The helper takes its transaction and database as
 * arguments, so it runs on the in-memory fake without mocking a module.
 */

type Entry = Parameters<typeof creditWalletEntry>[2];

const ENTRY: Entry = {
  id: 'wallet_txn_rank_u1_gold',
  userId: 'u1',
  type: 'rank_reward',
  amountPaise: 500000,
  referenceId: 'u1_gold',
  label: 'Gold',
};

const credit = (entry: Entry) =>
  db.runTransaction(async (t: FakeTxn) => {
    const write = await creditWalletEntry(
      t as unknown as FirebaseFirestore.Transaction,
      db as unknown as FirebaseFirestore.Firestore,
      entry
    );
    write?.();
    return write;
  });

/** The increment a real FieldValue sentinel carries. */
const incrementOf = (v: unknown): number | null => {
  const o = v as { operand?: number } | null;
  return o && typeof o === 'object' && typeof o.operand === 'number' ? o.operand : null;
};

beforeEach(() => fake.reset());

describe('creditWalletEntry', () => {
  it('credits once: the transaction document, then the wallet increment', async () => {
    expect(await credit(ENTRY)).not.toBeNull();
    expect(fake.txnLog()).toEqual([
      'txn-get:walletTransactions/wallet_txn_rank_u1_gold',
      'set:walletTransactions/wallet_txn_rank_u1_gold',
      'set:wallets/u1',
    ]);
    const [txn, wallet] = fake.committed;
    expect({ ...txn.data, createdAt: 'TS' }).toEqual({
      id: 'wallet_txn_rank_u1_gold',
      userId: 'u1',
      type: 'rank_reward',
      amountPaise: 500000,
      referenceId: 'u1_gold',
      label: 'Gold',
      createdAt: 'TS',
    });
    expect(wallet.merge).toBe(true);
    expect(wallet.data.id).toBe('u1');
    expect(incrementOf(wallet.data.balancePaise)).toBe(500000);
  });

  it('a repeat with the same id is a no-op that returns null', async () => {
    await credit(ENTRY);
    const committed = fake.committed.length;
    expect(await credit(ENTRY)).toBeNull();
    expect(fake.committed.length).toBe(committed);
  });

  it('a pool share, without a label, stores no label field', async () => {
    await credit({
      id: 'wallet_txn_adminpool_2026-09_u2',
      userId: 'u2',
      type: 'admin_pool',
      amountPaise: 2708333,
      referenceId: '2026-09',
    });
    expect(fake.committed[0].data.type).toBe('admin_pool');
    expect('label' in fake.committed[0].data).toBe(false);
  });

  it.each([
    ['commission', { type: 'commission' }],
    ['withdrawal', { type: 'withdrawal' }],
    ['an unknown type', { type: 'bonus' }],
  ])('refuses the type %s', async (_name, over) => {
    await expect(credit({ ...ENTRY, ...(over as object) } as Entry)).rejects.toThrow(/type/);
    expect(fake.committed).toEqual([]);
  });

  it.each([
    ['zero', 0],
    ['negative', -100],
    ['fractional', 10.5],
    ['NaN', Number.NaN],
    ['unsafe', Number.MAX_SAFE_INTEGER + 2],
  ])('refuses a %s amount', async (_name, amountPaise) => {
    await expect(credit({ ...ENTRY, amountPaise })).rejects.toThrow(/paise/);
    expect(fake.committed).toEqual([]);
  });

  it.each([
    ['id', { id: '' }],
    ['userId', { userId: 'a/b' }],
    ['referenceId', { referenceId: '' }],
  ])('refuses an invalid %s', async (field, over) => {
    await expect(credit({ ...ENTRY, ...over })).rejects.toThrow(field);
  });
});

describe('the reports accept the new types as credits (F9)', () => {
  const t = 1;

  it('rank rewards and pool shares are credits, each in its own row', () => {
    expect(
      walletMovement([
        { type: 'commission', amountPaise: 300, createdAtMillis: t },
        { type: 'rank_reward', amountPaise: 500000, createdAtMillis: t },
        { type: 'admin_pool', amountPaise: 2708333, createdAtMillis: t },
        { type: 'withdrawal', amountPaise: -1000, createdAtMillis: t },
      ])
    ).toEqual({
      creditsPaise: 300 + 500000 + 2708333,
      debitsPaise: 1000,
      netPaise: 300 + 500000 + 2708333 - 1000,
      byType: {
        commission: { count: 1, amountPaise: 300 },
        withdrawal: { count: 1, amountPaise: 1000 },
        reversal: { count: 0, amountPaise: 0 },
        rank_reward: { count: 1, amountPaise: 500000 },
        admin_pool: { count: 1, amountPaise: 2708333 },
      },
    });
  });

  it('a negative rank reward or pool share is corrupt data and throws', () => {
    expect(() => walletMovement([{ type: 'rank_reward', amountPaise: -1, createdAtMillis: t }])).toThrow(ReportDataError);
    expect(() => walletMovement([{ type: 'admin_pool', amountPaise: -1, createdAtMillis: t }])).toThrow(ReportDataError);
  });
});
