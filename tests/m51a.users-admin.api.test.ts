import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import type { NextRequest } from 'next/server';
import { PATCH as PatchUserRoute } from '../app/api/admin/users/[uid]/route';
import { GET as GetUsersRoute } from '../app/api/admin/users/route';

/**
 * I-04 (P0) — `roles` was stored with no allowlist.
 * I-02 (P0) — `sponsorId` was written with no validation at all; the Admin SDK
 *             bypasses the careful rules at firestore.rules:95-104.
 * A6        — self-status change, superadmin suspension, and removing `client`
 *             from a user who still sponsors others.
 */

const callOrder: string[] = [];

/**
 * Documents returned by `collection('users').get()`, used only by the
 * `GET /api/admin/users` tests below. Kept separate from the PATCH tests'
 * `userFixtures` sponsor graph so adding a row here cannot change a cycle or
 * downline result over there.
 */
const listDocs: Array<{ id: string; data: Record<string, unknown> }> = [];

vi.mock('@/lib/firebase-admin', async () => {
  const tUpdateMock = vi.fn();

  // Sponsor graph used by the cycle tests:
  //   chainTop <- chainMid <- chainLow          (acyclic)
  //   cycX <-> cycY                             (pre-existing 2-cycle)
  //   downlineKid -> hasDownline                (for the A6c downline probe)
  const userFixtures: Record<string, { roles: string[]; status: string; sponsorId?: string | null }> = {
    superadmin1: { roles: ['superadmin'], status: 'active' },
    superadmin2: { roles: ['superadmin'], status: 'active' },
    admin1: { roles: ['admin'], status: 'active' },
    admin2: { roles: ['admin'], status: 'active' },
    suspendedsuper: { roles: ['superadmin'], status: 'suspended' },

    target: { roles: ['client'], status: 'active', sponsorId: null },
    targetSuper: { roles: ['superadmin', 'client'], status: 'active', sponsorId: null },

    goodSponsor: { roles: ['client'], status: 'active', sponsorId: null },
    adminOnly: { roles: ['admin'], status: 'active', sponsorId: null },

    // acyclic chain above `chainLow`
    chainTop: { roles: ['client'], status: 'active', sponsorId: null },
    chainMid: { roles: ['client'], status: 'active', sponsorId: 'chainTop' },
    chainLow: { roles: ['client'], status: 'active', sponsorId: 'chainMid' },

    // direct cycle target: B is sponsored by target, so target.sponsor = B closes it
    directChild: { roles: ['client'], status: 'active', sponsorId: 'target' },

    // 4-hop cycle: h1 <- h2 <- h3 <- target
    h1: { roles: ['client'], status: 'active', sponsorId: 'target' },
    h2: { roles: ['client'], status: 'active', sponsorId: 'h1' },
    h3: { roles: ['client'], status: 'active', sponsorId: 'h2' },

    // a chain that is already cyclic and does NOT involve target
    cycX: { roles: ['client'], status: 'active', sponsorId: 'cycY' },
    cycY: { roles: ['client'], status: 'active', sponsorId: 'cycX' },
    corruptEntry: { roles: ['client'], status: 'active', sponsorId: 'cycX' },

    hasDownline: { roles: ['client', 'admin'], status: 'active', sponsorId: null },
    noDownline: { roles: ['client', 'admin'], status: 'active', sponsorId: null },
    // the actual downline of `hasDownline`
    downlineKid: { roles: ['client'], status: 'active', sponsorId: 'hasDownline' },
  };

  const makeSnap = (id: string) =>
    userFixtures[id]
      ? { exists: true, id, data: () => userFixtures[id] }
      : { exists: false, id, data: () => undefined };

  return {
    auth: {
      verifyIdToken: vi.fn(async (token: string) => {
        const map: Record<string, string> = {
          superadmin_token: 'superadmin1',
          superadmin2_token: 'superadmin2',
          admin_token: 'admin1',
          suspendedsuper_token: 'suspendedsuper',
        };
        if (map[token]) return { uid: map[token] };
        throw new Error('Invalid token');
      }),
    },
    db: {
      collection: vi.fn((col: string) => {
        // Additive (M6.1 B6, D2): GET /api/admin/users pages in document-id order,
        // orderBy(documentId()).startAfter(id).limit(n).get(); every list document comes back.
        type PageChain = { startAfter: () => PageChain; limit: () => PageChain; get: () => Promise<unknown> };
        const pageChain = (): PageChain => ({
          startAfter: () => pageChain(),
          limit: () => pageChain(),
          get: async () => ({ docs: listDocs.map((d) => ({ id: d.id, data: () => d.data })) }),
        });
        const collRef = {
          orderBy: vi.fn(() => pageChain()),
          // used by the A6(c) downline probe: where('sponsorId','==',uid).limit(1)
          where: vi.fn((field: string, _op: string, value: string) => ({
            limit: vi.fn(() => ({ __query: 'downline', __field: field, __value: value })),
          })),
          // Additive (M5.1c B2): only `GET /api/admin/users` reads a whole
          // collection. The PATCH tests never call this.
          get: async () => ({
            docs: listDocs.map((d) => ({ id: d.id, data: () => d.data })),
          }),
          doc: vi.fn((id: string) => ({
            path: `${col}/${id || 'new_id'}`,
            id: id || 'new_id',
            get: async () => (col === 'users' ? makeSnap(id) : { exists: false }),
          })),
        };
        return collRef;
      }),
      runTransaction: vi.fn(async (cb: (txn: unknown) => unknown) => {
        callOrder.length = 0;
        return cb({
          get: async (ref: { __query?: string; __value?: string; path?: string }) => {
            if (ref && ref.__query === 'downline') {
              callOrder.push('get:downline');
              const sponsored = Object.entries(userFixtures).filter(
                ([, u]) => u.sponsorId === ref.__value
              );
              return { empty: sponsored.length === 0, docs: sponsored.map(([id]) => ({ id })) };
            }
            const id = String(ref.path).split('/')[1];
            callOrder.push(`get:${ref.path}`);
            return makeSnap(id);
          },
          update: (...args: unknown[]) => {
            callOrder.push('update');
            return tUpdateMock(...args);
          },
          set: vi.fn(),
          delete: vi.fn(),
        });
      }),
    },
    FieldValue: { serverTimestamp: vi.fn(() => 'TIMESTAMP') },
    Timestamp: { fromDate: vi.fn((d: Date) => ({ _date: d })) },
    tUpdateMock,
  };
});

const patch = (token: string, uid: string, body: unknown) =>
  PatchUserRoute(
    new Request(`http://localhost/api/admin/users/${uid}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
    { params: Promise.resolve({ uid }) }
  );

describe('M5.1a I-04 — role allowlist', () => {
  let tUpdateMock: Mock;
  beforeEach(async () => {
    vi.clearAllMocks();
    tUpdateMock = ((await import('@/lib/firebase-admin')) as unknown as { tUpdateMock: Mock }).tUpdateMock;
  });

  it.each([
    ['a bare string', 'client'],
    ['an empty array', []],
    ['a typo', ['clietn']],
    ['a number', [1]],
    ['an unknown role', ['owner']],
    ['too many entries', ['client', 'admin', 'superadmin', 'client']],
    ['null', null],
    ['an object', { client: true }],
  ])('1. rejects %s and writes nothing', async (_label, roles) => {
    const res = await patch('superadmin_token', 'target', { roles });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_ROLES');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('2. collapses duplicate roles', async () => {
    const res = await patch('superadmin_token', 'target', { roles: ['client', 'client'] });
    expect(res.status).toBe(200);
    expect(tUpdateMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ roles: ['client'] })
    );
  });

  it('3. cannot add superadmin to a non-superadmin (regression)', async () => {
    const res = await patch('superadmin_token', 'target', { roles: ['client', 'superadmin'] });
    expect(res.status).toBe(403);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  // M6.4 E1 (pre-approved, plan §6.2): a superadmin's roles can't be changed
  // in the app (SI-28). Was: 200, superadmin kept.
  it('4. refuses to change a superadmin target\'s roles, and writes nothing', async () => {
    const res = await patch('superadmin_token', 'targetSuper', { roles: ['admin', 'client'] });
    expect(res.status).toBe(403);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  // M6.4 E1 (pre-approved, plan §6.2): ["admin"] is no longer a role set
  // (SI-28), so it is refused before any read; removing client through roles
  // can't happen any more. Was: 409 SPONSOR_HAS_DOWNLINE.
  it('5. refuses Admin only (["admin"]) for a user who sponsors others: 400 INVALID_ROLES', async () => {
    const res = await patch('superadmin_token', 'hasDownline', { roles: ['admin'] });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_ROLES');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  // M6.4 E1 (pre-approved, plan §6.2): as case 5, without a downline. Was: 200.
  it('5b. refuses Admin only (["admin"]) without a downline too: 400 INVALID_ROLES', async () => {
    const res = await patch('superadmin_token', 'noDownline', { roles: ['admin'] });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_ROLES');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('6. a plain Admin cannot change roles (regression)', async () => {
    const res = await patch('admin_token', 'target', { roles: ['client'] });
    expect(res.status).toBe(403);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });
});

describe('M5.1a I-02 — sponsor validation and cycle prevention', () => {
  let tUpdateMock: Mock;
  beforeEach(async () => {
    vi.clearAllMocks();
    tUpdateMock = ((await import('@/lib/firebase-admin')) as unknown as { tUpdateMock: Mock }).tUpdateMock;
  });

  it('7. rejects a sponsor that does not exist', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'ghost' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SPONSOR_NOT_FOUND');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('8. rejects self-sponsorship', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'target' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SELF_SPONSOR');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('9. rejects a sponsor without the client role', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'adminOnly' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SPONSOR_NOT_CLIENT');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('10. rejects a direct cycle (B is already sponsored by the target)', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'directChild' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('CYCLE');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('11. rejects a longer cycle (target -> h3 -> h2 -> h1 -> target)', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'h3' });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('CYCLE');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('12. reports a pre-existing cycle above the proposed sponsor', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'corruptEntry' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('SPONSOR_CHAIN_CORRUPT');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it.each([
    ['null', null],
    ['empty string', ''],
  ])('13. clearing the sponsor with %s always works (repair path)', async (_l, sponsorId) => {
    const res = await patch('superadmin_token', 'target', { sponsorId });
    expect(res.status).toBe(200);
    expect(tUpdateMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sponsorId: null })
    );
  });

  it('14. accepts a valid client sponsor and writes only sponsorId + updatedAt', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'goodSponsor' });
    expect(res.status).toBe(200);
    const [, written] = tUpdateMock.mock.calls[0];
    expect(Object.keys(written).sort()).toEqual(['sponsorId', 'updatedAt']);
    expect(written.sponsorId).toBe('goodSponsor');
  });

  it('14b. accepts a sponsor with a long acyclic chain above them', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 'chainLow' });
    expect(res.status).toBe(200);
    expect(tUpdateMock).toHaveBeenCalled();
  });

  it('15. rejects a non-string sponsorId', async () => {
    const res = await patch('superadmin_token', 'target', { sponsorId: 123 });
    expect(res.status).toBe(400);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('16. a plain Admin cannot change a sponsor (regression)', async () => {
    const res = await patch('admin_token', 'target', { sponsorId: 'goodSponsor' });
    expect(res.status).toBe(403);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });
});

describe('M5.1a A6 — lockout and downline protections', () => {
  let tUpdateMock: Mock;
  beforeEach(async () => {
    vi.clearAllMocks();
    tUpdateMock = ((await import('@/lib/firebase-admin')) as unknown as { tUpdateMock: Mock }).tUpdateMock;
  });

  it('17. a Superadmin cannot change their own status', async () => {
    const res = await patch('superadmin_token', 'superadmin1', { status: 'suspended' });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('SELF_STATUS_CHANGE');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('18. a Superadmin cannot suspend another Superadmin', async () => {
    const res = await patch('superadmin_token', 'superadmin2', { status: 'suspended' });
    expect(res.status).toBe(403);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('18b. a Superadmin CAN reactivate another Superadmin', async () => {
    const res = await patch('superadmin_token', 'superadmin2', { status: 'active' });
    expect(res.status).toBe(200);
    expect(tUpdateMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ status: 'active' })
    );
  });

  it('18c. rejects an unknown status value', async () => {
    const res = await patch('superadmin_token', 'target', { status: 'banned' });
    expect(res.status).toBe(400);
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('19. a suspended Superadmin cannot patch anyone (I-11)', async () => {
    const res = await patch('suspendedsuper_token', 'target', { status: 'suspended' });
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('ACCOUNT_SUSPENDED');
    expect(tUpdateMock).not.toHaveBeenCalled();
  });

  it('20. every read happens before the single write (read-before-write)', async () => {
    await patch('superadmin_token', 'target', { sponsorId: 'chainLow' });
    const writeIndex = callOrder.indexOf('update');
    expect(writeIndex).toBeGreaterThan(-1);
    // no `get:` entry may appear after the write
    expect(callOrder.slice(writeIndex).filter((c) => c.startsWith('get:'))).toEqual([]);
    // and the caller read is the very first one (SI-7)
    expect(callOrder[0]).toBe('get:users/superadmin1');
    // exactly one write
    expect(callOrder.filter((c) => c === 'update')).toHaveLength(1);
  });
});

/**
 * M5.1c Q1 (§4.1) — `GET /api/admin/users` derives `uid` from the document ID.
 *
 * It used to return `doc.data()` alone, so a `uid` was present only because the
 * signup rule happens to require the field. A user document written any other
 * way arrived without one, which keyed the admin table with `undefined` and,
 * worse, would have sent that row's actions to `/api/admin/users/undefined`.
 *
 * These are additions. No existing assertion in this file changed.
 */
describe('M5.1c Q1 — GET /api/admin/users sets uid from the document ID', () => {
  const get = (token: string) =>
    GetUsersRoute(
      new Request('http://localhost/api/admin/users', {
        headers: { Authorization: `Bearer ${token}` },
      }) as unknown as NextRequest
    );

  beforeEach(() => {
    vi.clearAllMocks();
    listDocs.length = 0;
  });

  it('Q1a. a document with NO stored uid is returned with uid === doc id', async () => {
    listDocs.push({ id: 'doc_without_uid', data: { roles: ['client'], status: 'active', name: 'No Uid' } });

    const res = await get('superadmin_token');
    expect(res.status).toBe(200);

    const { users } = await res.json();
    expect(users).toHaveLength(1);
    expect(users[0].uid).toBe('doc_without_uid');
    expect(users[0].name).toBe('No Uid');
  });

  it('Q1b. a stored uid that differs from the id loses to the document id', async () => {
    listDocs.push({
      id: 'the_real_id',
      data: { uid: 'a_stale_or_wrong_uid', roles: ['client'], status: 'active' },
    });

    const { users } = await (await get('superadmin_token')).json();
    expect(users[0].uid).toBe('the_real_id');
  });

  it('Q1c. every row has a non-empty uid, whatever the document held', async () => {
    listDocs.push(
      { id: 'a', data: { roles: ['client'], status: 'active' } },
      { id: 'b', data: { uid: 'b', roles: ['client'], status: 'active' } },
      { id: 'c', data: { uid: 'mismatch', roles: ['client'], status: 'active' } }
    );

    const { users } = await (await get('superadmin_token')).json();
    expect(users.map((u: { uid: string }) => u.uid)).toEqual(['a', 'b', 'c']);
    expect(users.every((u: { uid: string }) => typeof u.uid === 'string' && u.uid.length > 0)).toBe(true);
  });

  it('Q1d. the admin scope filter is unchanged: a plain admin sees clients only', async () => {
    listDocs.push(
      { id: 'client1', data: { roles: ['client'], status: 'active' } },
      { id: 'admin9', data: { roles: ['admin'], status: 'active' } },
      { id: 'super9', data: { roles: ['superadmin'], status: 'active' } },
      { id: 'adminclient', data: { roles: ['admin', 'client'], status: 'active' } },
      { id: 'superclient', data: { roles: ['superadmin', 'client'], status: 'active' } }
    );

    const { users } = await (await get('admin_token')).json();
    expect(users.map((u: { uid: string }) => u.uid)).toEqual(['client1']);
  });

  it('Q1e. a superadmin still sees everyone', async () => {
    listDocs.push(
      { id: 'client1', data: { roles: ['client'], status: 'active' } },
      { id: 'admin9', data: { roles: ['admin'], status: 'active' } },
      { id: 'super9', data: { roles: ['superadmin'], status: 'active' } }
    );

    const { users } = await (await get('superadmin_token')).json();
    expect(users.map((u: { uid: string }) => u.uid)).toEqual(['client1', 'admin9', 'super9']);
  });

  it('Q1f. the response carries no bank data', async () => {
    listDocs.push({ id: 'client1', data: { roles: ['client'], status: 'active', name: 'Cleo' } });

    const raw = await (await get('superadmin_token')).text();
    expect(raw).not.toContain('accountNumber');
    expect(raw).not.toContain('bankAccounts');
    expect(raw).not.toContain('ifsc');
  });

  it('Q1g. a suspended superadmin is still refused (I-11)', async () => {
    listDocs.push({ id: 'client1', data: { roles: ['client'], status: 'active' } });

    const res = await get('suspendedsuper_token');
    expect(res.status).toBe(403);
  });
});
