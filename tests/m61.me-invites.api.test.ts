import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.1 B6c — client invites (plan §5.1 R8, SI-18), against the Firestore
 * emulator (project `demo-m61-me-invites`) with the real routes: who may
 * create, the forced role and sponsor, the document shape (identical to an
 * admin client invite), the limit of 20 open invites, the caller-only list,
 * and revoke.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m61-me-invites', {
    client_token: 'c1',
    client2_token: 'c2',
    admin_token: 'a1',
    adminclient_token: 'ac1',
    suspended_token: 's1',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET as MyGET, POST as MyPOST } from '../app/api/me/invites/route';
import { DELETE as MyDELETE } from '../app/api/me/invites/[token]/route';
import { POST as AdminPOST } from '../app/api/admin/invites/route';

const db = mockedDb as unknown as Firestore;
const DAY = 24 * 60 * 60 * 1000;

type Body = Record<string, unknown>;
async function call(res: Promise<Response>): Promise<{ status: number; body: Body }> {
  const r = await res;
  return { status: r.status, body: (await r.json()) as Body };
}
const headers = (token: string) => (token ? { Authorization: `Bearer ${token}` } : ({} as Record<string, string>));
const create = (token = 'client_token', body?: unknown) =>
  call(
    MyPOST(
      new Request('http://localhost/api/me/invites', {
        method: 'POST',
        headers: { ...headers(token), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    )
  );
const list = (q = '', token = 'client_token') => call(MyGET(new Request(`http://localhost/api/me/invites${q}`, { headers: headers(token) })));
const revoke = (inviteToken: string, token = 'client_token') =>
  call(
    MyDELETE(new Request(`http://localhost/api/me/invites/${inviteToken}`, { method: 'DELETE', headers: headers(token) }), {
      params: Promise.resolve({ token: inviteToken }),
    })
  );

const USERS: Array<[string, string, Record<string, unknown>]> = [
  ['users', 'c1', { roles: ['client'], status: 'active', name: 'Cleo Client', email: 'cleo@example.com' }],
  ['users', 'c2', { roles: ['client'], status: 'active', name: '', email: 'cara@example.com' }],
  ['users', 'a1', { roles: ['admin'], status: 'active', name: 'Ada Admin' }],
  ['users', 'ac1', { roles: ['admin', 'client'], status: 'active', name: 'Cass Both' }],
  ['users', 's1', { roles: ['client'], status: 'suspended', name: 'Sus Pended' }],
];

/** A seeded invite of `createdBy`, in the shape the routes write. */
function seededInvite(id: string, createdBy: string, opts: { expiresInMs?: number; consumed?: boolean } = {}) {
  return [
    'invites',
    id,
    {
      token: id,
      sponsorId: createdBy,
      sponsorName: 'Seed',
      createdBy,
      status: opts.consumed ? 'consumed' : 'pending',
      expiresAt: Timestamp.fromMillis(Date.now() + (opts.expiresInMs ?? 7 * DAY)),
      role: 'client',
      ...(opts.consumed ? { consumedBy: 'joiner_uid', consumedAt: Timestamp.fromMillis(Date.now() - DAY) } : {}),
    },
  ] as [string, string, Record<string, unknown>];
}

async function inviteDoc(token: string) {
  const snap = await db.collection('invites').doc(token).get();
  return snap.exists ? snap.data()! : null;
}

beforeEach(async () => {
  await reseed(db, ['users', 'invites'], USERS);
}, 30000);

describe('POST /api/me/invites — who may create', () => {
  it('an active client creates an invite', async () => {
    const res = await create();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ openCount: 1, limit: 20, invite: { status: 'pending', consumedAt: null } });
  });

  it('admin-only (403), suspended (403 ACCOUNT_SUSPENDED) and signed-out (401) callers are refused; nothing is written', async () => {
    expect((await create('admin_token')).status).toBe(403);
    expect(await create('suspended_token')).toMatchObject({ status: 403, body: { code: 'ACCOUNT_SUSPENDED' } });
    expect((await create('')).status).toBe(401);
    expect((await create('bogus_token')).status).toBe(401);
    expect((await db.collection('invites').get()).size).toBe(0);
  });

  it('an admin who is also a client may create one (the client role is what counts)', async () => {
    expect((await create('adminclient_token')).status).toBe(200);
  });
});

describe('SI-18: role client, sponsor = the creator, whatever the body says', () => {
  it('role, sponsorId, sponsorName, createdBy and status in the body are ignored', async () => {
    const res = await create('client_token', {
      role: 'admin',
      sponsorId: 'c2',
      sponsorName: 'Someone Else',
      createdBy: 'c2',
      status: 'consumed',
      expiresAt: 0,
    });
    expect(res.status).toBe(200);
    const token = (res.body.invite as Body).token as string;
    const doc = await inviteDoc(token);
    expect(doc).toMatchObject({ role: 'client', sponsorId: 'c1', sponsorName: 'Cleo Client', createdBy: 'c1', status: 'pending' });
  });

  it('sponsorName falls back to the email when the name is empty', async () => {
    const res = await create('client2_token');
    const doc = await inviteDoc((res.body.invite as Body).token as string);
    expect(doc).toMatchObject({ sponsorId: 'c2', sponsorName: 'cara@example.com' });
  });

  it('the document shape is identical to an admin client invite: same keys, same types', async () => {
    const mine = await create('client_token');
    const myToken = (mine.body.invite as Body).token as string;
    const adminRes = await call(
      AdminPOST(
        new Request('http://localhost/api/admin/invites', {
          method: 'POST',
          headers: { ...headers('adminclient_token'), 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'client' }),
        }) as never
      )
    );
    expect(adminRes.status).toBe(200);
    const adminToken = (adminRes.body.invite as Body).token as string;

    const a = (await inviteDoc(myToken))!;
    const b = (await inviteDoc(adminToken))!;
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    expect(Object.keys(a).sort()).toEqual(['createdBy', 'expiresAt', 'role', 'sponsorId', 'sponsorName', 'status', 'token']);
    for (const key of Object.keys(a)) {
      expect(typeof a[key], key).toBe(typeof b[key]);
      expect(a[key]?.constructor?.name, key).toBe(b[key]?.constructor?.name);
    }
    expect(a.expiresAt).toBeInstanceOf(Timestamp);
    // A 32-hex-character token that is also the document id; expires in 7 days.
    expect(myToken).toMatch(/^[0-9a-f]{32}$/);
    expect(a.token).toBe(myToken);
    const expires = (a.expiresAt as Timestamp).toMillis();
    expect(Math.abs(expires - (Date.now() + 7 * DAY))).toBeLessThan(2 * 60 * 60 * 1000); // DST-free; minutes in practice
    expect(Math.abs(expires - (b.expiresAt as Timestamp).toMillis())).toBeLessThan(60_000);
  });
});

describe('the limit of 20 open invites', () => {
  it('the 21st create is 409 INVITE_LIMIT; expired and consumed invites do not count', async () => {
    const extra: Array<[string, string, Record<string, unknown>]> = [];
    for (let i = 0; i < 5; i += 1) extra.push(seededInvite(`expired_${i}`, 'c1', { expiresInMs: -DAY }));
    for (let i = 0; i < 5; i += 1) extra.push(seededInvite(`consumed_${i}`, 'c1', { consumed: true }));
    for (let i = 0; i < 3; i += 1) extra.push(seededInvite(`other_${i}`, 'c2')); // another client's open invites
    await reseed(db, ['users', 'invites'], [...USERS, ...extra]);

    for (let i = 1; i <= 20; i += 1) {
      const res = await create();
      expect(res.status, `create #${i}`).toBe(200);
      expect(res.body.openCount).toBe(i);
    }
    const refused = await create();
    expect(refused).toMatchObject({ status: 409, body: { code: 'INVITE_LIMIT', limit: 20, openCount: 20 } });
    expect((await db.collection('invites').where('createdBy', '==', 'c1').get()).size).toBe(30); // 20 + 10 seeded

    // Revoking one frees a place.
    const { body } = await list('?limit=1');
    const newest = (body.invites as Body[])[0].token as string;
    expect((await revoke(newest)).status).toBe(200);
    expect((await create()).status).toBe(200);
    expect((await create()).status).toBe(409);
  }, 60000);
});

describe('GET /api/me/invites — the caller\'s own, paged', () => {
  it('only the caller\'s invites, newest first, paged; openCount and limit; no consumedBy', async () => {
    await reseed(db, ['users', 'invites'], [
      ...USERS,
      seededInvite('mine_new', 'c1', { expiresInMs: 6 * DAY }),
      seededInvite('mine_mid', 'c1', { expiresInMs: 3 * DAY }),
      seededInvite('mine_used', 'c1', { expiresInMs: 2 * DAY, consumed: true }),
      seededInvite('mine_old', 'c1', { expiresInMs: -DAY }),
      seededInvite('theirs', 'c2', { expiresInMs: 5 * DAY }),
    ]);

    const p1 = await list('?limit=2');
    expect(p1.status).toBe(200);
    expect(Object.keys(p1.body).sort()).toEqual(['invites', 'limit', 'nextCursor', 'openCount']);
    expect(p1.body).toMatchObject({ openCount: 2, limit: 20, nextCursor: 'mine_mid' });
    const rows1 = p1.body.invites as Body[];
    expect(rows1.map((r) => r.token)).toEqual(['mine_new', 'mine_mid']);
    expect(rows1[0]).toMatchObject({ status: 'pending', path: '/invite/mine_new', consumedAt: null });

    const p2 = await list(`?limit=2&cursor=${p1.body.nextCursor}`);
    const rows2 = p2.body.invites as Body[];
    expect(rows2.map((r) => r.token)).toEqual(['mine_used', 'mine_old']);
    expect(rows2.map((r) => r.status)).toEqual(['consumed', 'expired']);
    expect(typeof rows2[0].consumedAt).toBe('number');
    expect(p2.body.nextCursor).toBeNull();

    for (const row of [...rows1, ...rows2]) {
      expect(Object.keys(row).sort()).toEqual(['consumedAt', 'expiresAt', 'joinedMoved', 'joinedName', 'path', 'status', 'token']);
      expect(JSON.stringify(row)).not.toContain('joiner_uid');
    }
  });

  it('another client\'s token as a cursor is 400 INVALID_CURSOR; so is an unknown one', async () => {
    await reseed(db, ['users', 'invites'], [...USERS, seededInvite('theirs', 'c2'), seededInvite('mine', 'c1')]);
    expect(await list('?cursor=theirs')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
    expect(await list('?cursor=nope')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
    expect(await list('?limit=0')).toMatchObject({ status: 400, body: { code: 'INVALID_LIMIT' } });
  });

  it('admin-only and suspended callers are refused', async () => {
    expect((await list('', 'admin_token')).status).toBe(403);
    expect((await list('', 'suspended_token')).status).toBe(403);
    expect((await list('', '')).status).toBe(401);
  });
});

describe('DELETE /api/me/invites/[token] — revoke', () => {
  beforeEach(async () => {
    await reseed(db, ['users', 'invites'], [
      ...USERS,
      seededInvite('mine_open', 'c1'),
      seededInvite('mine_used', 'c1', { consumed: true }),
      seededInvite('mine_expired', 'c1', { expiresInMs: -DAY }),
      seededInvite('theirs', 'c2'),
    ]);
  }, 30000);

  it('the caller\'s own pending invite is deleted', async () => {
    expect(await revoke('mine_open')).toMatchObject({ status: 200, body: { success: true } });
    expect(await inviteDoc('mine_open')).toBeNull();
  });

  it('someone else\'s invite is 403 and stays', async () => {
    expect(await revoke('theirs')).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    expect(await inviteDoc('theirs')).not.toBeNull();
  });

  it('a consumed invite is 409 INVITE_CONSUMED; an expired one 409 INVITE_EXPIRED; both stay', async () => {
    expect(await revoke('mine_used')).toMatchObject({ status: 409, body: { code: 'INVITE_CONSUMED' } });
    expect(await revoke('mine_expired')).toMatchObject({ status: 409, body: { code: 'INVITE_EXPIRED' } });
    expect(await inviteDoc('mine_used')).not.toBeNull();
    expect(await inviteDoc('mine_expired')).not.toBeNull();
  });

  it('unknown is 404; admin-only and suspended callers are 403', async () => {
    expect((await revoke('no_such_invite')).status).toBe(404);
    expect((await revoke('mine_open', 'admin_token')).status).toBe(403);
    expect((await revoke('mine_open', 'suspended_token')).status).toBe(403);
    expect(await inviteDoc('mine_open')).not.toBeNull();
  });
});

describe('D66: only invites the caller made with themselves as sponsor are "mine"', () => {
  const adminInvite = async (body: unknown) => {
    const res = await call(
      AdminPOST(
        new Request('http://localhost/api/admin/invites', {
          method: 'POST',
          headers: { ...headers('adminclient_token'), 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }) as never
      )
    );
    expect(res.status).toBe(200);
    return (res.body.invite as Body).token as string;
  };

  it('an admin + client account\'s invite for another sponsor is not listed, not counted, and cannot be revoked here', async () => {
    const forOther = await adminInvite({ role: 'client', sponsorId: 'c1' });
    expect(await inviteDoc(forOther)).toMatchObject({ createdBy: 'ac1', sponsorId: 'c1' });

    const mine = await create('adminclient_token');
    expect(mine.body.openCount).toBe(1); // the invite for c1 is not counted
    const myToken = (mine.body.invite as Body).token as string;

    const listed = await list('', 'adminclient_token');
    expect((listed.body.invites as Body[]).map((r) => r.token)).toEqual([myToken]);
    expect(listed.body.openCount).toBe(1);

    expect(await revoke(forOther, 'adminclient_token')).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    expect(await inviteDoc(forOther)).not.toBeNull();
    expect(await list(`?cursor=${forOther}`, 'adminclient_token')).toMatchObject({ status: 400, body: { code: 'INVALID_CURSOR' } });
  });

  it('20 open invites made for someone else (and an admin invite) do not count toward the 20', async () => {
    const extra: Array<[string, string, Record<string, unknown>]> = [];
    for (let i = 0; i < 20; i += 1) {
      extra.push(['invites', `for_c1_${i}`, { ...seededInvite(`for_c1_${i}`, 'ac1')[2], sponsorId: 'c1', sponsorName: 'Cleo Client' }]);
    }
    extra.push(['invites', 'admin_role', { ...seededInvite('admin_role', 'ac1')[2], sponsorId: null, sponsorName: 'Swaraj Agrotech', role: 'admin' }]);
    await reseed(db, ['users', 'invites'], [...USERS, ...extra]);

    const res = await create('adminclient_token');
    expect(res).toMatchObject({ status: 200, body: { openCount: 1 } });
    const listed = await list('', 'adminclient_token');
    expect((listed.body.invites as Body[]).map((r) => r.token)).toEqual([(res.body.invite as Body).token]);
  });

  it('an admin + client account\'s self-sponsored admin client invite (the D2 default) is its own', async () => {
    const own = await adminInvite({ role: 'client' });
    expect(await inviteDoc(own)).toMatchObject({ createdBy: 'ac1', sponsorId: 'ac1' });
    const listed = await list('', 'adminclient_token');
    expect((listed.body.invites as Body[]).map((r) => r.token)).toEqual([own]);
    expect(listed.body.openCount).toBe(1);
  });
});
