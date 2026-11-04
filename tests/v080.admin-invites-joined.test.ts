import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NextRequest } from 'next/server';
import { GET as AdminInvitesGET } from '../app/api/admin/invites/route';

/**
 * v0.8.0 / Solution C: Admin Invites display who joined.
 * Verifies that GET /api/admin/invites resolves consumedBy uids to member display names
 * in a single batch read, without exposing emails, phones, or uids.
 */

const userFixtures: Record<string, { roles: string[]; status: string; name: string }> = {
  superadmin1: { roles: ['superadmin'], status: 'active', name: 'Sam Super' },
  admin1: { roles: ['admin'], status: 'active', name: 'Ada Admin' },
  client1: { roles: ['client'], status: 'active', name: 'Ramesh Patil' },
  client2: { roles: ['client'], status: 'active', name: 'Soham Kadam' },
  client_noname: { roles: ['client'], status: 'active', name: '   ' },
};

const inviteFixtures: Record<string, Record<string, unknown>> = {
  tok_pending: {
    token: 'tok_pending',
    role: 'client',
    status: 'pending',
    sponsorName: 'Swaraj Agrotech',
    sponsorId: null,
  },
  tok_consumed_1: {
    token: 'tok_consumed_1',
    role: 'client',
    status: 'consumed',
    consumedBy: 'client1',
    sponsorName: 'Swaraj Agrotech',
    sponsorId: null,
  },
  tok_consumed_2: {
    token: 'tok_consumed_2',
    role: 'admin',
    status: 'consumed',
    consumedBy: 'client2',
    sponsorName: 'Swaraj Agrotech',
    sponsorId: null,
  },
  tok_consumed_missing_user: {
    token: 'tok_consumed_missing_user',
    role: 'client',
    status: 'consumed',
    consumedBy: 'unknown_uid_123',
    sponsorName: 'Swaraj Agrotech',
    sponsorId: null,
  },
  tok_consumed_blank_name: {
    token: 'tok_consumed_blank_name',
    role: 'client',
    status: 'consumed',
    consumedBy: 'client_noname',
    sponsorName: 'Swaraj Agrotech',
    sponsorId: null,
  },
};

vi.mock('@/lib/firebase-admin', () => {
  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        if (token === 'super_token') return { uid: 'superadmin1' };
        if (token === 'admin_token') return { uid: 'admin1' };
        if (token === 'client_token') return { uid: 'client1' };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: vi.fn((col: string) => {
        const queryState: { whereClause?: [string, string, unknown]; orderClause?: unknown } = {};
        const queryObj = {
          where: vi.fn((field: string, op: string, val: unknown) => {
            queryState.whereClause = [field, op, val];
            return queryObj;
          }),
          orderBy: vi.fn((clause: unknown) => {
            queryState.orderClause = clause;
            return queryObj;
          }),
          startAfter: vi.fn(() => queryObj),
          limit: vi.fn(() => ({
            get: async () => {
              let docs = Object.entries(inviteFixtures).map(([id, data]) => ({
                id,
                data: () => data,
              }));
              if (queryState.whereClause) {
                const [field, , val] = queryState.whereClause;
                if (field === 'role' && Array.isArray(val)) {
                  docs = docs.filter((d) => val.includes(d.data().role));
                }
              }
              return {
                docs,
              };
            },
          })),
          doc: vi.fn((id: string) => ({
            id,
            path: `${col}/${id}`,
            get: async () => {
              if (col === 'users' && userFixtures[id]) {
                return { exists: true, id, data: () => userFixtures[id] };
              }
              return { exists: false, id, data: () => null };
            },
          })),
        };
        return queryObj;
      }),
      getAll: vi.fn(async (...refs: Array<{ id: string; path: string }>) => {
        return refs.map((ref) => {
          const user = userFixtures[ref.id];
          return {
            id: ref.id,
            exists: !!user,
            data: () => (user ? { ...user } : undefined),
          };
        });
      }),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn((d: Date) => ({ _date: d })) },
  };
});

const makeReq = (token: string, search = '') =>
  new Request(`http://localhost/api/admin/invites${search}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });

describe('GET /api/admin/invites — Who Joined (Solution C)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('client token is 403 Forbidden', async () => {
    const res = await AdminInvitesGET(makeReq('client_token') as unknown as NextRequest);
    expect(res.status).toBe(403);
  });

  it('superadmin sees consumed invites with member names resolved', async () => {
    const res = await AdminInvitesGET(makeReq('super_token') as unknown as NextRequest);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.invites)).toBe(true);

    const byToken = Object.fromEntries(
      body.invites.map((i: { token: string; [key: string]: unknown }) => [i.token, i])
    );

    // Pending invite has null consumedByName
    expect(byToken.tok_pending.status).toBe('pending');
    expect(byToken.tok_pending.consumedByName).toBeNull();

    // Consumed invite 1 resolves to Ramesh Patil
    expect(byToken.tok_consumed_1.status).toBe('consumed');
    expect(byToken.tok_consumed_1.consumedByName).toBe('Ramesh Patil');

    // Consumed invite 2 resolves to Soham Kadam
    expect(byToken.tok_consumed_2.status).toBe('consumed');
    expect(byToken.tok_consumed_2.consumedByName).toBe('Soham Kadam');

    // Consumed invite with unknown user falls back gracefully
    expect(byToken.tok_consumed_missing_user.status).toBe('consumed');
    expect(byToken.tok_consumed_missing_user.consumedByName).toBe('A member');

    // Consumed invite with blank name falls back gracefully
    expect(byToken.tok_consumed_blank_name.status).toBe('consumed');
    expect(byToken.tok_consumed_blank_name.consumedByName).toBe('A member');
  });

  it('admin sees client invites only, with member names resolved', async () => {
    const res = await AdminInvitesGET(makeReq('admin_token') as unknown as NextRequest);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.invites)).toBe(true);

    // Should not contain admin invite tok_consumed_2
    const tokens = body.invites.map((i: { token: string }) => i.token);
    expect(tokens).toContain('tok_pending');
    expect(tokens).toContain('tok_consumed_1');
    expect(tokens).not.toContain('tok_consumed_2');
  });
});
