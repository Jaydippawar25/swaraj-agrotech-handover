import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * v0.5.3 fix 6 — type checks and generic errors on four routes:
 * `POST /api/checkout/init`, `/api/orders/cancel`, `/api/orders/update-delivery`
 * and `/api/payouts/request`.
 *
 * On the emulator (project `demo-v053-input`), through the real routes:
 * - each malformed body (items as a string, a non-string productId, an object
 *   or array id, an id with "/" or over 128 characters, malformed JSON, a body
 *   that isn't an object) is 400 "Invalid request", before any transaction;
 * - a cart of more than 50 products is 400 "A cart can hold up to 50 products.";
 * - each route's own worded refusals keep their text and status;
 * - an injected internal error is a generic 500 "Something went wrong. Please
 *   try again." with none of its text, logged on the server.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v053-input', { client_token: 'client1' })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { POST as checkoutInit } from '../app/api/checkout/init/route';
import { POST as cancelOrder } from '../app/api/orders/cancel/route';
import { POST as updateDelivery } from '../app/api/orders/update-delivery/route';
import { POST as requestPayout } from '../app/api/payouts/request/route';

const db = mockedDb as unknown as Firestore;
const COLLECTIONS = ['users', 'orders', 'purchases', 'payouts', 'wallets', 'walletTransactions', 'bankAccounts'];

const INVALID = { error: 'Invalid request' };
const GENERIC = { error: 'Something went wrong. Please try again.' };
const SECRET = 'internal detail: projects/demo/databases/(default) deadline 4242';

beforeEach(async () => {
  await reseed(db, COLLECTIONS, [
    ['users', 'client1', { uid: 'client1', roles: ['client'], status: 'active', name: 'Cleo', sponsorId: null }],
    // A bank account on file, so a payout request reaches the wallet check.
    ['bankAccounts', 'client1', { uid: 'client1', holderName: 'Cleo', last4: '4417', ifsc: 'HDFC0001234' }],
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Handler = (req: Request) => Promise<Response>;

/** Sends `body` as the raw request body (a string is sent as is, so malformed JSON can be sent). */
const send = (handler: Handler, url: string, body: unknown) =>
  handler(
    new Request(`http://localhost${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer client_token' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );

const ROUTES: Record<string, { handler: Handler; url: string }> = {
  checkout: { handler: checkoutInit, url: '/api/checkout/init' },
  cancel: { handler: cancelOrder, url: '/api/orders/cancel' },
  delivery: { handler: updateDelivery, url: '/api/orders/update-delivery' },
  payouts: { handler: requestPayout, url: '/api/payouts/request' },
};

// M6.4 E3a (pre-approved, plan §6.2): a well-formed item names its size and pack.
const item = (extra: Record<string, unknown> = {}) => ({ productId: 'p1', sellerId: 'seller1', sizeId: 'standard', packSize: 1, qty: 1, ...extra });
const LONG_ID = 'x'.repeat(129);

const MALFORMED: Array<[route: string, label: string, body: unknown]> = [
  ['checkout', 'items as a string', { addressId: 'addr1', items: 'p1' }],
  ['checkout', 'items as an object', { addressId: 'addr1', items: { length: 1 } }],
  ['checkout', 'a non-string productId', { addressId: 'addr1', items: [item({ productId: 123 })] }],
  ['checkout', 'an object productId', { addressId: 'addr1', items: [item({ productId: { id: 'p1' } })] }],
  ['checkout', 'an array sellerId', { addressId: 'addr1', items: [item({ sellerId: ['seller1'] })] }],
  ['checkout', 'a productId with "/"', { addressId: 'addr1', items: [item({ productId: 'p1/x' })] }],
  ['checkout', 'an item that is not an object', { addressId: 'addr1', items: ['p1'] }],
  ['checkout', 'an object addressId', { addressId: { id: 'addr1' }, items: [item()] }],
  ['checkout', 'an array addressId', { addressId: ['addr1'], items: [item()] }],
  ['checkout', 'an addressId over 128 characters', { addressId: LONG_ID, items: [item()] }],
  ['checkout', 'malformed JSON', '{"items": ['],
  ['checkout', 'a body that is an array', [item()]],
  ['cancel', 'an object orderId', { orderId: { id: 'o1' } }],
  ['cancel', 'an array orderId', { orderId: ['o1'] }],
  ['cancel', 'an orderId with "/"', { orderId: 'orders/o1' }],
  ['cancel', 'an orderId over 128 characters', { orderId: LONG_ID }],
  ['cancel', 'malformed JSON', '{"orderId": '],
  ['cancel', 'a body that is null', null],
  ['delivery', 'an object orderId', { orderId: { id: 'o1' }, deliveryStatus: 'shipped' }],
  ['delivery', 'an array orderId', { orderId: ['o1'], deliveryStatus: 'shipped' }],
  ['delivery', 'an orderId with "/"', { orderId: 'a/b', deliveryStatus: 'shipped' }],
  ['delivery', 'malformed JSON', 'not json'],
  ['delivery', 'a body that is a JSON string', '"o1"'],
  ['payouts', 'a body that is null', null],
  ['payouts', 'a body that is an array', [{ amountPaise: 100 }]],
  ['payouts', 'a body that is a number', 100],
  ['payouts', 'malformed JSON', '{"amountPaise": 1'],
];

describe('v0.5.3 fix 6 — a malformed body is 400 "Invalid request", before any transaction', () => {
  it.each(MALFORMED)('%s: %s', async (route, _label, body) => {
    const txn = vi.spyOn(db, 'runTransaction');
    const res = await send(ROUTES[route].handler, ROUTES[route].url, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual(INVALID);
    expect(txn).not.toHaveBeenCalled();
  });
});

describe('v0.5.3 fix 6 — the cart cap', () => {
  it('51 products → 400 "A cart can hold up to 50 products.", nothing written', async () => {
    const txn = vi.spyOn(db, 'runTransaction');
    const items = Array.from({ length: 51 }, (_, i) => item({ productId: `p${i}` }));
    const res = await send(checkoutInit, '/api/checkout/init', { addressId: 'addr1', items });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'A cart can hold up to 50 products.' });
    expect(txn).not.toHaveBeenCalled();
    expect((await db.collection('purchases').get()).size).toBe(0);
  });

  it('50 products pass the shape check (and stop at the next worded check)', async () => {
    const items = Array.from({ length: 50 }, (_, i) => item({ productId: `p${i}` }));
    const res = await send(checkoutInit, '/api/checkout/init', { addressId: 'addr1', items });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Address not found' });
  });
});

describe("v0.5.3 fix 6 — each route's worded refusals keep their text and status", () => {
  it.each([
    ['checkout', { addressId: 'addr1', items: [] }, 400, { error: 'Missing items or address' }],
    ['checkout', { addressId: 'missing', items: [item()] }, 404, { error: 'Address not found' }],
    ['cancel', {}, 400, { error: 'Missing orderId' }],
    ['cancel', { orderId: 'nope' }, 400, { error: 'Order not found' }],
    ['delivery', { orderId: 'o1' }, 400, { error: 'Missing data' }],
    ['delivery', { orderId: 'o1', deliveryStatus: { s: 'shipped' } }, 400, { error: 'Invalid delivery status' }],
    ['delivery', { orderId: 'nope', deliveryStatus: 'shipped' }, 500, { error: 'Order not found' }],
    ['payouts', { amountPaise: '100' }, 400, { error: 'Invalid amount' }],
    ['payouts', { amountPaise: 100 }, 500, { error: 'Wallet not found' }],
  ] as Array<[string, unknown, number, unknown]>)('%s %j → %i', async (route, body, status, expected) => {
    const res = await send(ROUTES[route].handler, ROUTES[route].url, body);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual(expected);
  });

  it('payouts: an object or array idempotencyKey keeps its own refusal (INVALID_IDEMPOTENCY_KEY)', async () => {
    for (const idempotencyKey of [{ k: 1 }, ['k1']]) {
      const res = await send(requestPayout, '/api/payouts/request', { amountPaise: 100, idempotencyKey });
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('INVALID_IDEMPOTENCY_KEY');
    }
  });
});

describe('v0.5.3 fix 6 — an internal error is generic, and logged', () => {
  it.each([
    ['checkout', { addressId: 'addr1', items: [item()] }],
    ['cancel', { orderId: 'o1' }],
    ['delivery', { orderId: 'o1', deliveryStatus: 'shipped' }],
    ['payouts', { amountPaise: 100 }],
  ] as Array<[string, unknown]>)('%s → 500 with no raw text', async (route, body) => {
    vi.spyOn(db, 'runTransaction').mockRejectedValueOnce(new Error(SECRET));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await send(ROUTES[route].handler, ROUTES[route].url, body);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual(GENERIC);
    expect(text).not.toContain('internal detail');
    expect(text).not.toContain('4242');
    expect(logged).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: SECRET }));
  });
});
