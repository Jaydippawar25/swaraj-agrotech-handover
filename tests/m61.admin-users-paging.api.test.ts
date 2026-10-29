import { describe, it, expect, beforeAll, vi } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6 — Admin Users browsing (plan §5.1 R6, Rev 3; D5), on the emulator
 * (project `demo-m61-users-paging`).
 *
 * The fixture puts 520 admin-only users (out of an admin's scope) before the
 * clients in document-id order, so an admin's first request hits the
 * 500-document scan cap and must return a short page whose cursor continues
 * correctly. Admins with the client role, and a superadmin-client, are mixed
 * in among the clients.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-users-paging', {
    super_token: 'aa_super',
    admin_token: 'aa_admin',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { getJson, reseed } from './helpers/emulator-admin';
import { GET as UsersGET } from '../app/api/admin/users/route';

const db = mockedDb as unknown as Firestore;
type Handler = (req: Request) => Promise<Response>;
const browse = (q = '', token = 'super_token') => getJson(UsersGET as unknown as Handler, `http://localhost/api/admin/users${q}`, token);

const ADMINS = Array.from({ length: 520 }, (_, i) => `b${String(i).padStart(4, '0')}`);
const CLIENTS = Array.from({ length: 30 }, (_, i) => `c${String(i).padStart(2, '0')}`);
/** Clients that are out of an admin's scope all the same. */
const OUT_OF_SCOPE: Record<string, string[]> = { c05: ['admin', 'client'], c10: ['superadmin', 'client'] };
const IN_SCOPE = CLIENTS.filter((id) => !OUT_OF_SCOPE[id]);
const ALL_IDS = ['aa_admin', 'aa_super', ...ADMINS, ...CLIENTS];

beforeAll(async () => {
  const entries: Array<[string, string, Record<string, unknown>]> = [
    ['users', 'aa_super', { roles: ['superadmin'], status: 'active', name: 'Super' }],
    ['users', 'aa_admin', { roles: ['admin'], status: 'active', name: 'Admin' }],
  ];
  for (const id of ADMINS) entries.push(['users', id, { roles: ['admin'], status: 'active', name: `Admin ${id}`, sponsorId: null }]);
  for (const id of CLIENTS) {
    const sponsorId = id === 'c01' ? 'c29' : id === 'c02' ? 'b0003' : id === 'c03' ? 'missing_user' : null;
    entries.push(['users', id, { roles: OUT_OF_SCOPE[id] ?? ['client'], status: 'active', name: `Client ${id}`, sponsorId }]);
  }
  await reseed(db, ['users'], entries);
}, 60000);

type Row = { uid: string; roles: string[]; sponsorName: string | null; sponsorId: string | null };

async function allPages(token: string, limit: number) {
  const pages: Row[][] = [];
  const cursors: Array<string | null> = [];
  let cursor: string | null = null;
  do {
    const { status, body } = await browse(`?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`, token);
    expect(status).toBe(200);
    pages.push(body.users as Row[]);
    cursor = body.nextCursor as string | null;
    cursors.push(cursor);
  } while (cursor !== null);
  return { pages, cursors };
}

describe('superadmin browsing', () => {
  it('pages every user in document-id order (the order of the old unpaged read)', async () => {
    const { pages } = await allPages('super_token', 100);
    expect(pages.flat().map((r) => r.uid)).toEqual(ALL_IDS);
    expect(pages.map((p) => p.length)).toEqual([100, 100, 100, 100, 100, 52]);
  }, 30000);
});

describe('admin browsing — the scope is applied while reading', () => {
  it('the scan cap: page 1 is short (none found in 500 documents) with a cursor that continues', async () => {
    const first = await browse('?limit=10', 'admin_token');
    expect(first.status).toBe(200);
    expect(first.body.users).toEqual([]);
    // 500 scanned: aa_admin, aa_super and b0000…b0497.
    expect(first.body.nextCursor).toBe('b0497');
  });

  it('later pages hold only in-scope clients and are full while enough remain', async () => {
    const { pages } = await allPages('admin_token', 10);
    const rows = pages.flat();
    expect(rows.map((r) => r.uid)).toEqual(IN_SCOPE);
    for (const r of rows) {
      expect(r.roles).toContain('client');
      expect(r.roles).not.toContain('admin');
      expect(r.roles).not.toContain('superadmin');
    }
    // [] (scan cap), then full pages, then the remainder.
    expect(pages.map((p) => p.length)).toEqual([0, 10, 10, 8]);
  }, 30000);

  it('sponsorName is resolved even when the sponsor is not on the same page (D5)', async () => {
    const page2 = await browse('?limit=10&cursor=b0497', 'admin_token');
    const byId = Object.fromEntries((page2.body.users as Row[]).map((r) => [r.uid, r]));
    expect(byId.c01.sponsorName).toBe('Client c29'); // c29 is three pages on
    expect(byId.c02.sponsorName).toBe('Admin b0003'); // an admin sponsor's name is shown to admins (D5)
    expect(byId.c03.sponsorName).toBeNull(); // the sponsor document is missing
    expect(byId.c00.sponsorName).toBeNull(); // no sponsor
  });

  it('INVALID_CURSOR and the unchanged key (D2)', async () => {
    expect(await browse('?cursor=ghost', 'admin_token')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
    expect(Object.keys((await browse('?limit=1')).body).sort()).toEqual(['nextCursor', 'users']);
  });
});
