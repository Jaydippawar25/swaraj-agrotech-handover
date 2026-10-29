import { describe, it, expect, beforeAll, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6 — `GET /api/admin/payouts?status=` (plan §5.1 R6, Rev 3; D4), on
 * the emulator (project `demo-m61-payouts`). The status tabs filter on the
 * server, so the "requested" queue holds an old request that is not among the
 * 25 newest payouts; every tab pages; the per-tab totals come from `count()`.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-payouts', {
    super_token: 'aa_super',
    admin_token: 'aa_admin',
    client_token: 'aa_client',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { getJson, reseed } from './helpers/emulator-admin';
import { GET as PayoutsGET } from '../app/api/admin/payouts/route';

const db = mockedDb as unknown as Firestore;
type Handler = (req: Request) => Promise<Response>;
const payouts = (q = '', token = 'admin_token') => getJson(PayoutsGET as Handler, `http://localhost/api/admin/payouts${q}`, token);
type Row = { id: string; status: string; userName: string | null; createdAt: number };
const ids = (body: Record<string, unknown>) => (body.payouts as Row[]).map((p) => p.id);

const BASE = Date.parse('2025-06-01T06:00:00Z');
const at = (minutes: number) => Timestamp.fromMillis(BASE + minutes * 60_000);

beforeAll(async () => {
  const entries: Array<[string, string, Record<string, unknown>]> = [
    ['users', 'aa_super', { roles: ['superadmin'], status: 'active', name: 'Super' }],
    ['users', 'aa_admin', { roles: ['admin'], status: 'active', name: 'Admin' }],
    ['users', 'aa_client', { roles: ['client'], status: 'active', name: 'Client' }],
    ['users', 'payee', { roles: ['client'], status: 'active', name: 'Payee Person' }],
  ];
  const payout = (id: string, status: string, minutes: number) =>
    entries.push(['payouts', id, { userId: 'payee', amountPaise: 1000, status, createdAt: at(minutes), updatedAt: at(minutes) }]);
  payout('old_request', 'requested', 0); // the oldest payout of all
  for (let i = 0; i < 30; i += 1) payout(`done_${String(i).padStart(2, '0')}`, 'completed', 100 + i);
  for (let i = 0; i < 5; i += 1) payout(`ok_${i}`, 'approved', 200 + i);
  for (let i = 0; i < 4; i += 1) payout(`no_${i}`, 'rejected', 300 + i);
  payout('new_request', 'requested', 400);
  await reseed(db, ['users', 'payouts'], entries);
}, 30000);

describe('payout status tabs on the server', () => {
  it('status=requested returns the old request, which is not among the 25 newest payouts', async () => {
    const newest = await payouts();
    expect(ids(newest.body)).toHaveLength(25);
    expect(ids(newest.body)).not.toContain('old_request');

    const requested = await payouts('?status=requested');
    expect(requested.status).toBe(200);
    expect(ids(requested.body)).toEqual(['new_request', 'old_request']);
    expect(requested.body.nextCursor).toBeNull();
  });

  it('per-tab totals come from count()', async () => {
    const { body } = await payouts('?status=approved');
    expect(body.counts).toEqual({ all: 41, requested: 2, approved: 5, completed: 30, rejected: 4 });
  });

  it.each([
    ['completed', 30],
    ['approved', 5],
    ['rejected', 4],
    ['requested', 2],
  ])('status=%s pages correctly, newest first, and holds only that status', async (status, total) => {
    const seen: Row[] = [];
    let cursor: string | null = null;
    do {
      const { body } = await payouts(`?status=${status}&limit=4${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...(body.payouts as Row[]));
      cursor = body.nextCursor as string | null;
    } while (cursor !== null);
    expect(seen).toHaveLength(total);
    expect(new Set(seen.map((p) => p.id)).size).toBe(total);
    for (const p of seen) expect(p.status).toBe(status);
    for (let i = 1; i < seen.length; i += 1) expect(seen[i - 1].createdAt).toBeGreaterThanOrEqual(seen[i].createdAt);
  });

  it('the All tab (no status, or status=all) pages every payout', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const { body } = await payouts(`?limit=10${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...ids(body));
      cursor = body.nextCursor as string | null;
    } while (cursor !== null);
    expect(seen).toHaveLength(41);
    expect(seen[0]).toBe('new_request');
    expect(seen[40]).toBe('old_request');
    expect(ids((await payouts('?status=all&limit=3')).body)).toEqual(['new_request', 'no_3', 'no_2']);
  });

  it('userName is joined per page; keys are payouts, nextCursor and counts (D2)', async () => {
    const { body } = await payouts('?status=requested');
    expect((body.payouts as Row[]).every((p) => p.userName === 'Payee Person')).toBe(true);
    expect(Object.keys(body).sort()).toEqual(['counts', 'nextCursor', 'payouts']);
  });

  it('an invalid status is 400; an invalid cursor is 400; a client is 403', async () => {
    expect(await payouts('?status=paid')).toMatchObject({ status: 400, body: { code: 'INVALID_STATUS' } });
    expect(await payouts('?cursor=nope')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
    expect((await payouts('', 'client_token')).status).toBe(403);
  });
});
