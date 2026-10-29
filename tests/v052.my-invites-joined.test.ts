import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * v0.5.2 (C) — who joined through a client's invite (owner decision 1a,
 * amending M6.1), against the Firestore emulator (project
 * `demo-v052-my-invites`) with the real route: the name while the member is
 * still in the caller's team, "moved" once they have another sponsor, an empty
 * name → null, a deleted member → null and not moved, pending and expired rows
 * → null and false, and never the member's uid, email or phone.
 */

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-v052-my-invites', {
    client_token: 'sponsor_cleo',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { GET as MyGET, POST as MyPOST } from '../app/api/me/invites/route';
import { joinedFieldsOf, joinedLabel, NOT_JOINED } from '../lib/invites/invite-logic';

const db = mockedDb as unknown as Firestore;
const DAY = 24 * 60 * 60 * 1000;
const CALLER = 'sponsor_cleo';

type Body = Record<string, unknown>;
const auth = { Authorization: 'Bearer client_token' };
async function list(q = ''): Promise<{ status: number; body: Body; text: string }> {
  const res = await MyGET(new Request(`http://localhost/api/me/invites${q}`, { headers: auth }));
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) as Body, text };
}

const MEMBER_IN = { uid: 'member_inside_uid', email: 'mina.inside@example.com', phone: '+919800000001' };
const MEMBER_MOVED = { uid: 'member_moved_uid', email: 'moe.moved@example.com', phone: '+919800000002' };
const MEMBER_BLANK = { uid: 'member_blank_uid', email: 'bea.blank@example.com', phone: '+919800000003' };

const USERS: Array<[string, string, Record<string, unknown>]> = [
  ['users', CALLER, { roles: ['client'], status: 'active', name: 'Cleo Sponsor', email: 'cleo@example.com' }],
  ['users', 'other_sponsor', { roles: ['client'], status: 'active', name: 'Otto Other', email: 'otto@example.com' }],
  ['users', MEMBER_IN.uid, { roles: ['client'], status: 'active', name: '  Mina Member  ', email: MEMBER_IN.email, phone: MEMBER_IN.phone, sponsorId: CALLER }],
  ['users', MEMBER_MOVED.uid, { roles: ['client'], status: 'active', name: 'Moe Moved', email: MEMBER_MOVED.email, phone: MEMBER_MOVED.phone, sponsorId: 'other_sponsor' }],
  ['users', MEMBER_BLANK.uid, { roles: ['client'], status: 'active', name: '   ', email: MEMBER_BLANK.email, phone: MEMBER_BLANK.phone, sponsorId: CALLER }],
];

/** An invite of the caller's in the shape the routes write; consumed by `consumedBy` when given. */
function invite(id: string, expiresInMs: number, consumedBy?: string): [string, string, Record<string, unknown>] {
  return [
    'invites',
    id,
    {
      token: id,
      sponsorId: CALLER,
      sponsorName: 'Cleo Sponsor',
      createdBy: CALLER,
      status: consumedBy ? 'consumed' : 'pending',
      expiresAt: Timestamp.fromMillis(Date.now() + expiresInMs),
      role: 'client',
      ...(consumedBy ? { consumedBy, consumedAt: Timestamp.fromMillis(Date.now() - DAY) } : {}),
    },
  ];
}

const INVITES = [
  invite('inv_pending', 6 * DAY),
  invite('inv_joined_in', 5 * DAY, MEMBER_IN.uid),
  invite('inv_joined_moved', 4 * DAY, MEMBER_MOVED.uid),
  invite('inv_joined_blank', 3 * DAY, MEMBER_BLANK.uid),
  invite('inv_joined_gone', 2 * DAY, 'deleted_member_uid'),
  invite('inv_expired', -DAY),
];

function byToken(body: Body): Record<string, Body> {
  return Object.fromEntries((body.invites as Body[]).map((r) => [r.token as string, r]));
}

beforeEach(async () => {
  await reseed(db, ['users', 'invites'], [...USERS, ...INVITES]);
}, 30000);

describe('GET /api/me/invites — who joined (v0.5.2)', () => {
  it('names a member still in your team; flags one who moved; empty name and deleted member → null', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const rows = byToken(res.body);
    expect(rows.inv_joined_in).toMatchObject({ status: 'consumed', joinedName: 'Mina Member', joinedMoved: false });
    expect(rows.inv_joined_moved).toMatchObject({ status: 'consumed', joinedName: null, joinedMoved: true });
    expect(rows.inv_joined_blank).toMatchObject({ status: 'consumed', joinedName: null, joinedMoved: false });
    expect(rows.inv_joined_gone).toMatchObject({ status: 'consumed', joinedName: null, joinedMoved: false });
  });

  it('pending and expired rows carry null and false', async () => {
    const rows = byToken((await list()).body);
    expect(rows.inv_pending).toMatchObject({ status: 'pending', joinedName: null, joinedMoved: false });
    expect(rows.inv_expired).toMatchObject({ status: 'expired', joinedName: null, joinedMoved: false });
  });

  it('says "moved" once a superadmin gives the member another sponsor', async () => {
    expect(byToken((await list()).body).inv_joined_in).toMatchObject({ joinedName: 'Mina Member', joinedMoved: false });
    await db.collection('users').doc(MEMBER_IN.uid).update({ sponsorId: 'other_sponsor' });
    expect(byToken((await list()).body).inv_joined_in).toMatchObject({ joinedName: null, joinedMoved: true });
  });

  it('never sends a joined member\'s uid, email or phone, nor consumedBy', async () => {
    const { text } = await list();
    for (const m of [MEMBER_IN, MEMBER_MOVED, MEMBER_BLANK]) {
      expect(text).not.toContain(m.uid);
      expect(text).not.toContain(m.email);
      expect(text).not.toContain(m.phone);
    }
    expect(text).not.toContain('deleted_member_uid');
    expect(text).not.toContain('consumedBy');
  });

  it('reads the joined members in one getAll per page, never row by row', async () => {
    // The Admin SDK's own `doc.get()` (the caller's profile read) also goes
    // through `getAll`, so count only the calls that read joined members.
    const spy = vi.spyOn(db, 'getAll');
    const isMemberRef = (ref: unknown) => /^users\/(member_|deleted_)/.test((ref as { path: string }).path);
    const memberCalls = () => spy.mock.calls.filter((args) => args.some(isMemberRef));
    try {
      const first = await list('?limit=3');
      // Page 1 holds two consumed rows (pending, in, moved): one call, both members.
      expect(memberCalls()).toHaveLength(1);
      expect(memberCalls()[0].map((r) => (r as { path: string }).path).sort()).toEqual([`users/${MEMBER_IN.uid}`, `users/${MEMBER_MOVED.uid}`]);
      spy.mockClear();
      // Page 2 (blank, gone, expired): one call, both members.
      await list(`?limit=3&cursor=${first.body.nextCursor}`);
      expect(memberCalls()).toHaveLength(1);
      expect(memberCalls()[0].map((r) => (r as { path: string }).path).sort()).toEqual(['users/deleted_member_uid', `users/${MEMBER_BLANK.uid}`]);
    } finally {
      spy.mockRestore();
    }
  });

  it('the POST response\'s new row carries null and false', async () => {
    const res = await MyPOST(new Request('http://localhost/api/me/invites', { method: 'POST', headers: auth }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.invite).toMatchObject({ status: 'pending', joinedName: null, joinedMoved: false });
  });
});

describe('joinedFieldsOf / joinedLabel (pure)', () => {
  it('decides from the member document and the caller', () => {
    expect(joinedFieldsOf({ sponsorId: 'me', name: ' Ann ' }, 'me')).toEqual({ joinedName: 'Ann', joinedMoved: false });
    expect(joinedFieldsOf({ sponsorId: 'me', name: '' }, 'me')).toEqual(NOT_JOINED);
    expect(joinedFieldsOf({ sponsorId: 'me', name: 42 }, 'me')).toEqual(NOT_JOINED);
    expect(joinedFieldsOf({ sponsorId: 'someone', name: 'Ann' }, 'me')).toEqual({ joinedName: null, joinedMoved: true });
    expect(joinedFieldsOf({ sponsorId: null, name: 'Ann' }, 'me')).toEqual({ joinedName: null, joinedMoved: true });
    expect(joinedFieldsOf(null, 'me')).toEqual(NOT_JOINED);
  });

  it('labels the row: the name, "Moved to another team", or "A new member"', () => {
    expect(joinedLabel({ joinedName: 'Ann', joinedMoved: false })).toEqual({ text: 'Ann', kind: 'name' });
    expect(joinedLabel({ joinedName: null, joinedMoved: true })).toEqual({ text: 'Moved to another team', kind: 'moved' });
    expect(joinedLabel({ joinedName: null, joinedMoved: false })).toEqual({ text: 'A new member', kind: 'new' });
  });
});
