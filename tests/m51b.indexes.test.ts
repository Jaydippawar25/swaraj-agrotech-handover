import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * M5.1b B6 — `firestore.indexes.json` covers the queries the app actually makes.
 *
 * The emulator ignores indexes, so a missing one is invisible locally and only
 * shows up as a 500 from a cloud project — which is exactly how the payouts
 * `sum(amountPaise)` index was found, during manual QA on the dev project.
 * This test is the cheap substitute for that feedback: it reads the index file
 * and asserts that every composite query in the code has a matching entry.
 *
 * It is a **declaration** test, not a live one. It cannot prove Firestore
 * accepts the file; it proves the file and the query list have not drifted
 * apart, which is the failure mode that actually happened.
 */

type IndexField = { fieldPath: string; order?: string; arrayConfig?: string };
type IndexEntry = { collectionGroup: string; queryScope: string; fields: IndexField[] };

const indexes: IndexEntry[] = JSON.parse(
  readFileSync(resolve(__dirname, '../firestore.indexes.json'), 'utf8')
).indexes;

const firebaseJson = JSON.parse(readFileSync(resolve(__dirname, '../firebase.json'), 'utf8'));

/** A compact "collection: field dir, field dir" description of each entry. */
const describeIndex = (e: IndexEntry) =>
  `${e.collectionGroup}: ${e.fields.map((f) => `${f.fieldPath} ${f.order ?? f.arrayConfig}`).join(', ')}`;

const present = new Set(indexes.map(describeIndex));

/**
 * Every composite query the app runs, with the reason it needs an index.
 * Equality filters come first, then the ordered or aggregated field — which is
 * the order Firestore requires.
 */
const REQUIRED: Array<[string, string]> = [
  // Client screens
  ['walletTransactions: userId ASCENDING, createdAt DESCENDING', 'wallet ledger'],
  ['payouts: userId ASCENDING, createdAt DESCENDING', 'wallet payout list'],
  ['commissions: recipientId ASCENDING, status ASCENDING', 'home pending commission'],
  ['products: active ASCENDING, createdAt DESCENDING', 'product catalogue, newest first'],

  // GET /api/admin/overview
  ['users: roles CONTAINS, status ASCENDING', 'overview activeClients'],
  ['orders: status ASCENDING, deliveryStatus ASCENDING', 'overview awaiting dispatch / in transit'],
  ['payouts: status ASCENDING, amountPaise ASCENDING', 'overview payout sums — the index manual QA found missing'],
  ['invites: status ASCENDING, role ASCENDING', 'overview pending client invites'],

  // GET /api/admin/orders, which applies status and/or deliveryStatus then
  // orderBy("createdAt","desc"). The overview links here, so these were being
  // queried with nothing declared (R6).
  ['orders: status ASCENDING, createdAt DESCENDING', 'GET /api/admin/orders filtered by status'],
  [
    'orders: deliveryStatus ASCENDING, createdAt DESCENDING',
    'GET /api/admin/orders filtered by deliveryStatus',
  ],
  [
    'orders: status ASCENDING, deliveryStatus ASCENDING, createdAt DESCENDING',
    'GET /api/admin/orders filtered by both, which is what awaiting-dispatch opens',
  ],

  // M5.2 B4 — /api/admin/orders/release-due: paid, shipped, shippedAt <= cutoff.
  // Its fallback query (paid, shipped) is served by the status+deliveryStatus index above.
  [
    'orders: status ASCENDING, deliveryStatus ASCENDING, shippedAt ASCENDING',
    'release-due: shipped orders past the auto-confirm cutoff',
  ],

  // M6.1 B5 — GET /api/me/reports (additive). Each query is a range on
  // createdAt with orderBy("createdAt","desc").
  [
    'orders: sellerId ASCENDING, status ASCENDING, createdAt DESCENDING',
    'my sales (sellerId ==, status in) and team sales (sellerId in, status ==)',
  ],
  ['orders: buyerId ASCENDING, status ASCENDING, createdAt DESCENDING', 'my purchases (buyerId ==, status ==)'],
  ['commissions: recipientId ASCENDING, createdAt DESCENDING', 'my commissions by date'],

  // M6.1 B6 (additive): I-42 pagination and the B5b fix.
  ['payouts: status ASCENDING, createdAt DESCENDING', 'GET /api/admin/payouts?status= paged newest first'],
  [
    'orders: status ASCENDING, deliveryStatus ASCENDING, updatedAt ASCENDING',
    'release-due fallback: old paid, shipped orders, paged by updatedAt',
  ],
  ['orders: sellerId ASCENDING, status ASCENDING, createdAt ASCENDING', 'my reports dataStartDate: my oldest sale'],
  ['commissions: recipientId ASCENDING, createdAt ASCENDING', 'my reports dataStartDate: my oldest commission'],

  // M6.1 B6c (additive): client invites.
  ['invites: createdBy ASCENDING, status ASCENDING, expiresAt ASCENDING', 'my open invites: the limit of 20'],
  ['invites: createdBy ASCENDING, expiresAt DESCENDING', 'GET /api/me/invites, newest first'],

  // M6.1 B7a (additive, D66): client invites scoped to createdBy == uid and sponsorId == uid.
  ['invites: createdBy ASCENDING, sponsorId ASCENDING, status ASCENDING, expiresAt ASCENDING', 'my open invites (D66): the limit of 20'],
  ['invites: createdBy ASCENDING, sponsorId ASCENDING, expiresAt DESCENDING', 'GET /api/me/invites (D66), newest first'],

  // M6.4 E5 (additive): the leaderboards. Each board query orders by its
  // figure descending; its "ahead of you" count() filters on it with `>`.
  // Both directions are declared so neither can hit a missing index.
  ['teamStats: boardRankId ASCENDING, activeMembers DESCENDING', 'client board page'],
  ['teamStats: boardRankId ASCENDING, activeMembers ASCENDING', 'client board: ahead of you (count)'],
  ['teamStats: boardBandId ASCENDING, chainSalesPaise DESCENDING', 'Special admin board page'],
  ['teamStats: boardBandId ASCENDING, chainSalesPaise ASCENDING', 'Special admin board: ahead of you (count)'],
];

describe('firestore.indexes.json', () => {
  it('is referenced from firebase.json, or Firebase never reads it', () => {
    expect(firebaseJson.firestore?.indexes).toBe('firestore.indexes.json');
  });

  it('declares only COLLECTION-scoped indexes with at least two fields', () => {
    for (const entry of indexes) {
      expect(entry.queryScope).toBe('COLLECTION');
      expect(entry.fields.length).toBeGreaterThanOrEqual(2);
      for (const field of entry.fields) {
        expect(Boolean(field.order) || Boolean(field.arrayConfig)).toBe(true);
      }
    }
  });

  it('has no duplicate entries', () => {
    expect(present.size).toBe(indexes.length);
  });

  it.each(REQUIRED)('covers %s (%s)', (signature) => {
    expect(present.has(signature)).toBe(true);
  });

  it('the products index is DESCENDING on createdAt, matching the query', () => {
    // app/(workspace)/products/page.tsx runs
    //   where("active","==",true), orderBy("createdAt","desc")
    // An index declared ASCENDING does not serve that query, and declaring the
    // wrong direction also makes `firebase deploy` offer to delete the correct
    // index the project already has. The direction is part of the contract.
    const products = indexes.find((e) => e.collectionGroup === 'products');
    expect(products).toBeDefined();
    expect(products!.fields).toEqual([
      { fieldPath: 'active', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'DESCENDING' },
    ]);
  });

  it('a sum() aggregation includes the summed field, not just the filter', () => {
    // GET /api/admin/overview runs
    //   payouts.where("status","==",X).aggregate({ count, sum("amountPaise") })
    // An index on `status` alone is not enough: the summed field has to be in
    // the index too. This is the exact shape that failed on the dev project.
    const payoutSum = indexes.find(
      (e) => e.collectionGroup === 'payouts' && e.fields[0]?.fieldPath === 'status'
    );
    expect(payoutSum).toBeDefined();
    expect(payoutSum!.fields.map((f) => f.fieldPath)).toEqual(['status', 'amountPaise']);
  });
});
