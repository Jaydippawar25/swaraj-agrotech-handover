import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import type { NextRequest } from 'next/server';
import { POST as CreateInviteRoute } from '../app/api/admin/invites/route';

/**
 * I-01 (P0) — the invite role was copied verbatim into `users.roles`, so any
 * Admin could mint a Superadmin by POSTing role:"superadmin".
 * D2/A1/A2 — the inviter becomes the sponsor only when they are client-capable.
 */

vi.mock('@/lib/firebase-admin', async () => {
  const tSetMock = vi.fn();

  const userFixtures: Record<string, { roles: string[]; status: string; name: string }> = {
    // plain admin: can invite clients, but is not client-capable -> no sponsor
    admin1: { roles: ['admin'], status: 'active', name: 'Ada Admin' },
    // admin + client: client-capable -> becomes the sponsor
    adminclient1: { roles: ['admin', 'client'], status: 'active', name: 'Cass Both' },
    // plain superadmin: not client-capable -> no sponsor
    superadmin1: { roles: ['superadmin'], status: 'active', name: 'Sam Super' },
    // superadmin + client
    superadminclient1: { roles: ['superadmin', 'client'], status: 'active', name: 'Sky SuperClient' },
    client1: { roles: ['client'], status: 'active', name: 'Cleo Client' },
    suspendedadmin: { roles: ['admin'], status: 'suspended', name: 'Sus Pended' },
  };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          admin_token: 'admin1',
          adminclient_token: 'adminclient1',
          superadmin_token: 'superadmin1',
          superadminclient_token: 'superadminclient1',
          client_token: 'client1',
          suspended_token: 'suspendedadmin',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: vi.fn((col: string) => ({
        doc: vi.fn((id: string) => ({
          path: `${col}/${id || 'new_id'}`,
          id: id || 'new_id',
          get: async () => {
            if (col === 'users' && userFixtures[id]) {
              return { exists: true, data: () => userFixtures[id] };
            }
            return { exists: false };
          },
        })),
      })),
      runTransaction: vi.fn(async (cb: (txn: unknown) => unknown) =>
        cb({
          get: async (ref: { path: string }) => {
            const id = String(ref.path).split('/')[1];
            if (String(ref.path).startsWith('users/') && userFixtures[id]) {
              return { exists: true, data: () => userFixtures[id] };
            }
            return { exists: false };
          },
          set: tSetMock,
          update: vi.fn(),
          delete: vi.fn(),
        })
      ),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn((d: Date) => ({ _date: d })) },
    tSetMock,
  };
});

const makeReq = (token: string, body: unknown) =>
  new Request('http://localhost/api/admin/invites', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('M5.1a I-01 — invite role escalation is closed', () => {
  let tSetMock: Mock;

  beforeEach(async () => {
    vi.clearAllMocks();
    const mod = (await import('@/lib/firebase-admin')) as unknown as { tSetMock: Mock };
    tSetMock = mod.tSetMock;
  });

  it('1. Admin cannot create a superadmin invite', async () => {
    const res = await CreateInviteRoute(makeReq('admin_token', { role: 'superadmin' }) as unknown as NextRequest);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('INVALID_ROLE');
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('2. Superadmin cannot create a superadmin invite either', async () => {
    const res = await CreateInviteRoute(makeReq('superadmin_token', { role: 'superadmin' }) as unknown as NextRequest);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_ROLE');
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it.each([
    ['junk string', 'not_a_real_role'],
    ['array', ['client']],
    ['object', {}],
    ['number', 7],
    ['empty string', ''],
    ['boolean', true],
  ])('3. rejects a %s role and writes nothing', async (_label, role) => {
    const res = await CreateInviteRoute(makeReq('superadmin_token', { role }) as unknown as NextRequest);
    expect(res.status).toBe(400);
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('4. Admin still cannot create an admin invite (regression)', async () => {
    const res = await CreateInviteRoute(makeReq('admin_token', { role: 'admin' }) as unknown as NextRequest);
    expect(res.status).toBe(403);
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('5. Superadmin can create an admin invite, and it has no sponsor (A2)', async () => {
    const res = await CreateInviteRoute(makeReq('superadmin_token', { role: 'admin' }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: 'admin', sponsorId: null, sponsorName: 'Swaraj Agrotech' })
    );
  });

  it('5b. even a client-capable Superadmin issues admin invites with no sponsor (A2)', async () => {
    const res = await CreateInviteRoute(makeReq('superadminclient_token', { role: 'admin' }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: 'admin', sponsorId: null })
    );
  });

  it('6. Admin+Client becomes the sponsor of a client invite (D2)', async () => {
    const res = await CreateInviteRoute(makeReq('adminclient_token', { role: 'client' }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        role: 'client',
        sponsorId: 'adminclient1',
        sponsorName: 'Cass Both',
        createdBy: 'adminclient1',
      })
    );
  });

  it('7. a plain Admin issues a sponsor-less client invite (D2/A1)', async () => {
    const res = await CreateInviteRoute(makeReq('admin_token', { role: 'client' }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        role: 'client',
        sponsorId: null,
        sponsorName: 'Swaraj Agrotech',
        // createdBy is always retained, even when there is no sponsor
        createdBy: 'admin1',
      })
    );
  });

  it('8. a plain Superadmin issues a sponsor-less client invite', async () => {
    const res = await CreateInviteRoute(makeReq('superadmin_token', { role: 'client' }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sponsorId: null, sponsorName: 'Swaraj Agrotech' })
    );
  });

  it('3b. an explicit null role is treated as omitted, i.e. client', async () => {
    const res = await CreateInviteRoute(makeReq('adminclient_token', { role: null }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: 'client' })
    );
  });

  it('9. omitting the role still defaults to client (backward compatible)', async () => {
    const res = await CreateInviteRoute(makeReq('adminclient_token', {}) as unknown as NextRequest);
    expect(res.status).toBe(200);
    expect(tSetMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: 'client', sponsorId: 'adminclient1' })
    );
  });

  it('10. a suspended Admin cannot create any invite (I-11)', async () => {
    const res = await CreateInviteRoute(makeReq('suspended_token', { role: 'client' }) as unknown as NextRequest);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('11. a Client cannot create invites at all (regression)', async () => {
    const res = await CreateInviteRoute(makeReq('client_token', { role: 'client' }) as unknown as NextRequest);
    expect(res.status).toBe(403);
    expect(tSetMock).not.toHaveBeenCalled();
  });

  it('12. the generated invite keeps a 32-char hex token and a pending status', async () => {
    const res = await CreateInviteRoute(makeReq('adminclient_token', { role: 'client' }) as unknown as NextRequest);
    expect(res.status).toBe(200);
    const [, written] = tSetMock.mock.calls[0];
    expect(written.token).toMatch(/^[0-9a-f]{32}$/);
    expect(written.status).toBe('pending');
    expect(written.expiresAt).toBeDefined();
  });
});
