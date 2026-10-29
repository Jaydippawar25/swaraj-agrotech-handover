import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * v0.5.3 fix 8 — a pool too small to share (`lib/admin-pool/runs-server.ts`).
 *
 * M6.4 E4 (pre-approved, plan §6.2): the monthly runs are retired, so every
 * monthly action through `POST /api/admin/admin-pool/runs/[month]` is now 410
 * `MONTHLY_POOL_RETIRED` with nothing written — including the cases that were
 * 400 `POOL_TOO_SMALL`. The rule itself (a band share under one paisa is
 * refused, in preview and approve) moved to the yearly pool:
 * `tests/m64.year-pool.api.test.ts`.
 *
 * On the emulator (project `demo-v053-pool`).
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v053-pool', { super_token: 'super1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as runAction } from '../app/api/admin/admin-pool/runs/[month]/route';
import { completedMonths } from '../lib/admin-pool/config';

const db = mockedDb as unknown as Firestore;
const MONTH = completedMonths(Date.now())[0];
const SPECIAL = ['sa1', 'sa2', 'sa3', 'sa4', 'sa5', 'sa6', 'sa7'];
const RETIRED = { error: 'Monthly pool runs were replaced by the yearly pool in M6.4.', code: 'MONTHLY_POOL_RETIRED' };

beforeEach(async () => {
  await reseed(db, ['users', 'sellerTotals', 'adminPoolRuns', 'wallets', 'walletTransactions', 'moneySettings', 'moneySettingsLog'], [
    ['users', 'super1', { uid: 'super1', roles: ['superadmin'], status: 'active', name: 'Boss' }],
    ...SPECIAL.flatMap((uid) => [
      ['users', uid, { uid, roles: ['admin', 'client'], status: 'active', name: `Special ${uid}` }],
      ['sellerTotals', uid, { deliveredSalesPaise: 20_000_000, deliveredOrders: 5 }],
    ] as Array<[string, string, Record<string, unknown>]>),
  ]);
});

const post = async (body: unknown) => {
  const res = await runAction(
    new Request(`http://localhost/api/admin/admin-pool/runs/${MONTH}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer super_token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ month: MONTH }) }
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

const runDoc = async () => (await db.collection('adminPoolRuns').doc(MONTH).get()).data();
const walletWrites = async () => ({
  wallets: (await db.collection('wallets').get()).size,
  walletTransactions: (await db.collection('walletTransactions').get()).size,
});

describe('v0.5.3 fix 8 — the monthly pool is retired (M6.4)', () => {
  it('₹1 at 6%: save and preview → 410 MONTHLY_POOL_RETIRED; nothing written', async () => {
    expect(await post({ action: 'save', netProfitRupees: '1', percent: '6' })).toEqual({ status: 410, body: RETIRED });
    expect(await post({ action: 'preview' })).toEqual({ status: 410, body: RETIRED });
    expect(await runDoc()).toBeUndefined();
    expect(await walletWrites()).toEqual({ wallets: 0, walletTransactions: 0 });
  });

  it('approve of a draft previewed before v0.5.3 (a 0-paise share) → 410, the draft unchanged, nothing paid', async () => {
    const oldPreview = {
      recipients: SPECIAL.map((uid) => ({ uid, name: `Special ${uid}`, sharePaise: 0, why: 'rule' })),
      poolPaise: 6,
      sharePaise: 0,
      remainderPaise: 6,
      payTotalPaise: 0,
      previewedAt: new Date().toISOString(),
    };
    await db.collection('adminPoolRuns').doc(MONTH).set({ month: MONTH, status: 'draft', netProfitPaise: 100, bp: 600, version: 2, preview: oldPreview });
    const before = await runDoc();

    expect(await post({ action: 'approve', version: 2 })).toEqual({ status: 410, body: RETIRED });
    expect(await runDoc()).toEqual(before);
    expect(await walletWrites()).toEqual({ wallets: 0, walletTransactions: 0 });
  });

  it('a run that would have paid (₹10,000 at 6%) is refused the same way', async () => {
    expect(await post({ action: 'save', netProfitRupees: '10000', percent: '6' })).toEqual({ status: 410, body: RETIRED });
    expect(await post({ action: 'approve', version: 1 })).toEqual({ status: 410, body: RETIRED });
    expect(await walletWrites()).toEqual({ wallets: 0, walletTransactions: 0 });
  });
});
