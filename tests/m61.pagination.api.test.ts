import { describe, it, expect, beforeAll, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6 — the I-42 paging contract on Admin Orders and Invites (plan §5.1
 * R6, Rev 3; D2), against the Firestore emulator (project
 * `demo-m61-paging`). First, next and last pages; INVALID_CURSOR; the limit
 * cap; Orders filters with paging; the Invites admin scope with no filter
 * after the page limit.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-paging', {
    super_token: 'aa_super',
    admin_token: 'aa_admin',
    client_token: 'aa_client',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { getJson, reseed } from './helpers/emulator-admin';
import { GET as OrdersGET } from '../app/api/admin/orders/route';
import { GET as InvitesGET } from '../app/api/admin/invites/route';

const db = mockedDb as unknown as Firestore;
type Handler = (req: Request) => Promise<Response>;
const orders = (q = '', token = 'super_token') => getJson(OrdersGET as Handler, `http://localhost/api/admin/orders${q}`, token);
const invites = (q = '', token = 'super_token') => getJson(InvitesGET as unknown as Handler, `http://localhost/api/admin/invites${q}`, token);

const BASE = Date.parse('2025-09-01T06:00:00Z');
const ORDER_IDS = Array.from({ length: 30 }, (_, i) => `o${String(i).padStart(2, '0')}`);

/**
 * Invite ids sort so that admin invites sit between client ones. inv_04 and
 * inv_08 carry an explicit null role: Firestore's `role in ["client", null]`
 * does not return them, so an admin has never seen them — before B6 as now
 * (the query is unchanged; D49).
 */
const INVITES: Array<[string, string | null | undefined]> = [
  ['inv_01', 'client'],
  ['inv_02', 'admin'],
  ['inv_03', 'client'],
  ['inv_04', null],
  ['inv_05', 'admin'],
  ['inv_06', 'client'],
  ['inv_07', 'client'],
  ['inv_08', null],
  ['inv_09', 'client'],
  ['inv_10', 'admin'],
  ['inv_11', 'client'],
];

beforeAll(async () => {
  const entries: Array<[string, string, Record<string, unknown>]> = [
    ['users', 'aa_super', { roles: ['superadmin'], status: 'active', name: 'Super' }],
    ['users', 'aa_admin', { roles: ['admin'], status: 'active', name: 'Admin' }],
    ['users', 'aa_client', { roles: ['client'], status: 'active', name: 'Client' }],
  ];
  ORDER_IDS.forEach((id, i) => {
    entries.push([
      'orders',
      id,
      {
        status: i % 2 === 0 ? 'paid' : 'pending',
        deliveryStatus: i % 3 === 0 ? 'shipped' : 'pending',
        amountPaise: 100 * (i + 1),
        sellerId: 's',
        buyerId: 'b',
        createdAt: Timestamp.fromMillis(BASE + i * 60_000), // o29 is the newest
      },
    ]);
  });
  for (const [id, role] of INVITES) {
    entries.push(['invites', id, { status: 'pending', createdBy: 'aa_super', sponsorId: null, ...(role === undefined ? {} : { role }) }]);
  }
  await reseed(db, ['users', 'orders', 'invites'], entries);
}, 30000);

const ids = (body: Record<string, unknown>, key: string, idField = 'id') =>
  (body[key] as Array<Record<string, string>>).map((r) => r[idField]);

describe('Admin Orders paging', () => {
  it('first page: the 25 newest, newest first, with a nextCursor; then the last page', async () => {
    const first = await orders();
    expect(first.status).toBe(200);
    const page1 = ids(first.body, 'orders');
    expect(page1).toEqual([...ORDER_IDS].reverse().slice(0, 25));
    expect(first.body.nextCursor).toBe('o05');

    const last = await orders(`?cursor=${first.body.nextCursor}`);
    expect(ids(last.body, 'orders')).toEqual(['o04', 'o03', 'o02', 'o01', 'o00']);
    expect(last.body.nextCursor).toBeNull();
  });

  it('a middle page follows on exactly, with no gap and no repeat', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const { body } = await orders(`?limit=7${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...ids(body, 'orders'));
      cursor = body.nextCursor as string | null;
      pages += 1;
    } while (cursor !== null);
    expect(pages).toBe(5); // 7 + 7 + 7 + 7 + 2
    expect(seen).toEqual([...ORDER_IDS].reverse());
  });

  it('the limit is capped at 100; a bad limit is 400', async () => {
    const all = await orders('?limit=500');
    expect(ids(all.body, 'orders')).toHaveLength(30);
    expect(all.body.nextCursor).toBeNull();
    expect((await orders('?limit=abc')).body.code).toBe('INVALID_LIMIT');
    expect((await orders('?limit=0')).status).toBe(400);
  });

  it('an unknown or malformed cursor is 400 INVALID_CURSOR', async () => {
    expect(await orders('?cursor=no_such_order')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
    expect(await orders('?cursor=__bad__')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
  });

  it('filters page on the server: status=paid in pages of 5', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const { body } = await orders(`?status=paid&limit=5${cursor ? `&cursor=${cursor}` : ''}`);
      for (const row of body.orders as Array<Record<string, string>>) expect(row.status).toBe('paid');
      seen.push(...ids(body, 'orders'));
      cursor = body.nextCursor as string | null;
    } while (cursor !== null);
    expect(seen).toEqual(ORDER_IDS.filter((_, i) => i % 2 === 0).reverse());
  });

  it('both filters together, paged', async () => {
    const { body } = await orders('?status=paid&deliveryStatus=shipped&limit=3');
    expect(ids(body, 'orders')).toEqual(['o24', 'o18', 'o12']);
    const next = await orders(`?status=paid&deliveryStatus=shipped&limit=3&cursor=${body.nextCursor}`);
    expect(ids(next.body, 'orders')).toEqual(['o06', 'o00']);
    expect(next.body.nextCursor).toBeNull();
  });

  it('orderId still looks up one order, with nextCursor null; keys are unchanged (D2)', async () => {
    const { body } = await orders('?orderId=o07');
    expect(ids(body, 'orders')).toEqual(['o07']);
    expect(body.nextCursor).toBeNull();
    expect(Object.keys((await orders()).body).sort()).toEqual(['nextCursor', 'orders']);
  });

  it('a client is 403', async () => {
    expect((await orders('', 'client_token')).status).toBe(403);
  });
});

describe('Admin Invites paging', () => {
  it('a superadmin pages every invite in document-id order', async () => {
    const p1 = await invites('?limit=3');
    expect(ids(p1.body, 'invites', 'token')).toEqual(['inv_01', 'inv_02', 'inv_03']);
    const p2 = await invites(`?limit=3&cursor=${p1.body.nextCursor}`);
    expect(ids(p2.body, 'invites', 'token')).toEqual(['inv_04', 'inv_05', 'inv_06']);
    const p3 = await invites(`?limit=3&cursor=${p2.body.nextCursor}`);
    expect(ids(p3.body, 'invites', 'token')).toEqual(['inv_07', 'inv_08', 'inv_09']);
    const p4 = await invites(`?limit=3&cursor=${p3.body.nextCursor}`);
    expect(ids(p4.body, 'invites', 'token')).toEqual(['inv_10', 'inv_11']);
    expect(p4.body.nextCursor).toBeNull();
  });

  it('an admin sees client invites only, scoped in the query: every page is full, admin invites never appear', async () => {
    const p1 = await invites('?limit=4', 'admin_token');
    // Admin invites (inv_02, inv_05) sit between client ones, yet the page is full:
    // the scope is in the query, never applied after the page limit.
    expect(ids(p1.body, 'invites', 'token')).toEqual(['inv_01', 'inv_03', 'inv_06', 'inv_07']);
    const p2 = await invites(`?limit=4&cursor=${p1.body.nextCursor}`, 'admin_token');
    expect(ids(p2.body, 'invites', 'token')).toEqual(['inv_09', 'inv_11']);
    expect(p2.body.nextCursor).toBeNull();
  });

  it('INVALID_CURSOR, the limit cap and the unchanged key (D2)', async () => {
    expect(await invites('?cursor=nope')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
    const all = await invites('?limit=1000');
    expect(ids(all.body, 'invites', 'token')).toHaveLength(11);
    expect(Object.keys(all.body).sort()).toEqual(['invites', 'nextCursor']);
  });
});
