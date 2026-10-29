import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { Query, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6 — `GET /api/admin/users/search` (plan §5.1 R6, Rev 3), on the
 * emulator (project `demo-m61-users-search`). It searches **all** users on the
 * server: a user who is not on the first browse page is found by name, by
 * email (case-insensitively) and by exact uid; the admin scope applies; the
 * sponsor-picker query (`role=client&exclude=<target>`) finds an off-page
 * client and never returns the target.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-users-search', {
    super_token: 'aa_super',
    admin_token: 'aa_admin',
    client_token: 'aa_client',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { getJson, reseed } from './helpers/emulator-admin';
import { GET as SearchGET } from '../app/api/admin/users/search/route';
import { GET as UsersGET } from '../app/api/admin/users/route';

const db = mockedDb as unknown as Firestore;
type Handler = (req: Request) => Promise<Response>;
const search = (q: string, token = 'super_token') =>
  getJson(SearchGET as Handler, `http://localhost/api/admin/users/search?${q}`, token);

type Hit = { uid: string; name: string; roles: string[]; sponsorName: string | null };
const uids = (body: Record<string, unknown>) => (body.users as Hit[]).map((u) => u.uid);

beforeAll(async () => {
  const entries: Array<[string, string, Record<string, unknown>]> = [
    ['users', 'aa_super', { roles: ['superadmin'], status: 'active', name: 'Super', email: 'super@x.test' }],
    ['users', 'aa_admin', { roles: ['admin'], status: 'active', name: 'Admin', email: 'admin@x.test' }],
    ['users', 'aa_client', { roles: ['client'], status: 'active', name: 'Plain', email: 'plain@x.test' }],
  ];
  for (let i = 0; i < 75; i += 1) {
    const id = `u${String(i).padStart(3, '0')}`;
    entries.push(['users', id, { roles: ['client'], status: 'active', name: `Client ${String(i).padStart(3, '0')}`, email: `client${i}@x.test`, sponsorId: null }]);
  }
  // Far down the list in document-id order — never on the first browse page.
  entries.push(['users', 'u975', { roles: ['client'], status: 'active', name: 'Ramesh Deep', email: 'Ramesh.Deep@Example.com', sponsorId: 'u001' }]);
  entries.push(['users', 'u976', { roles: ['admin'], status: 'active', name: 'Ramesh Admin', email: 'ra@x.test' }]);
  entries.push(['users', 'u977', { roles: ['client'], status: 'active', name: 'Ram Kumar', email: 'rk@x.test' }]);
  await reseed(db, ['users'], entries);
}, 30000);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('finds users who are not on the first page', () => {
  it('Ramesh is not on browse page 1', async () => {
    const page1 = await getJson(UsersGET as unknown as Handler, 'http://localhost/api/admin/users', 'super_token');
    expect((page1.body.users as Hit[]).map((u) => u.uid)).not.toContain('u975');
  });

  it('by name, case-insensitively, with sponsorName', async () => {
    const { status, body } = await search('q=ramesh');
    expect(status).toBe(200);
    expect(uids(body)).toEqual(['u975', 'u976']); // superadmin: everyone
    expect((body.users as Hit[])[0].sponsorName).toBe('Client 001');
    expect(body.more).toBe(false);
  });

  it('by email, case-insensitively', async () => {
    expect(uids((await search('q=RAMESH.DEEP%40EXAMPLE')).body)).toEqual(['u975']);
  });

  it('by exact uid', async () => {
    expect(uids((await search('q=u975')).body)).toEqual(['u975']);
  });
});

describe('scope, limits and errors', () => {
  it('an admin finds client accounts only', async () => {
    expect(uids((await search('q=ramesh', 'admin_token')).body)).toEqual(['u975']);
  });

  it('a query under 2 characters (after trimming) is 400', async () => {
    expect(await search('q=r')).toMatchObject({ status: 400, body: { code: 'INVALID_QUERY' } });
    expect(await search('q=%20r%20')).toMatchObject({ status: 400, body: { code: 'INVALID_QUERY' } });
    expect((await search('')).status).toBe(400);
  });

  it('more than 50 matches → the first 50 and more: true', async () => {
    const { body } = await search('q=client');
    expect((body.users as Hit[]).length).toBe(50);
    expect(body.more).toBe(true);
  });

  it('more than 10,000 users → 422 SEARCH_TOO_BROAD, and nothing is scanned', async () => {
    const aggregateProto = Object.getPrototypeOf(db.collection('users').count());
    vi.spyOn(aggregateProto, 'get').mockResolvedValue({ data: () => ({ count: 10001 }) } as never);
    const read = vi.spyOn(Query.prototype, 'get');
    const { status, body } = await search('q=ramesh');
    expect(status).toBe(422);
    expect(body.code).toBe('SEARCH_TOO_BROAD');
    expect(read).not.toHaveBeenCalled();
  });

  it('an unknown role is 400; a client caller is 403', async () => {
    expect(await search('q=ram&role=owner')).toMatchObject({ status: 400, body: { code: 'INVALID_ROLE' } });
    expect((await search('q=ram', 'client_token')).status).toBe(403);
  });
});

describe('the sponsor picker query (role=client&exclude=<target>)', () => {
  it('finds an off-page client and never returns the target', async () => {
    // Choosing a sponsor for Ram Kumar: "ram" finds Ramesh (a client, off page 1), never Ram himself.
    const { body } = await search('q=ram&role=client&exclude=u977');
    expect(uids(body)).toEqual(['u975']);
    expect(uids(body)).not.toContain('u977');
    expect(uids(body)).not.toContain('u976'); // not a client
  });

  it('excluding the only match leaves nothing', async () => {
    expect(uids((await search('q=ramesh&role=client&exclude=u975')).body)).toEqual([]);
  });
});
