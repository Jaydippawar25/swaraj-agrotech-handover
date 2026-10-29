import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';

/**
 * M6.4 E5 — the leaderboards (decision 10, plan §2.5; SI-33), against the
 * Firestore emulator on its own project, `demo-m64-leaderboards`, through the
 * real routes: ordering, competition positions, paging by page number (25 a
 * page, at most 40), the caller's own `me`, a suspended member left out at once,
 * who may open the Special admin boards (Q7), and — over every response — a
 * recursive scan for any uid, email, phone or rupee key or value.
 *
 * `teamStats` is seeded as the rank refresh writes it (with a fresh refresh,
 * so no route recomputes it); the refresh itself is `m64.rank-split`'s.
 */

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

vi.mock('@/lib/firebase-admin', async () =>
  (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m64-leaderboards', {
    me_token: 'uid_me_q7',
    top_token: 'uid_top_k2',
    norank_token: 'uid_norank_z9',
    sa_token: 'uid_sa_w4',
    super_token: 'uid_super_v1',
    sus_token: 'uid_sus_r3',
    adm_token: 'uid_adm_p5',
  })
);

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed, getJson } from './helpers/emulator-admin';
import { fyOf } from '../lib/fy';
import { DEFAULT_SETTINGS } from '../lib/admin-pool/config';
import { GET as RanksGET } from '../app/api/me/leaderboards/ranks/route';
import { GET as BandsGET } from '../app/api/me/leaderboards/special-admins/route';
import { GET as MeRankGET } from '../app/api/me/rank/route';
import { PATCH as UserPATCH } from '../app/api/admin/users/[uid]/route';

const db = mockedDb as unknown as Firestore;
type Entry = [string, string, Record<string, unknown>];
type Body = Record<string, unknown>;

const FY = fyOf(Date.now());
const COLLECTIONS = ['users', 'teamStats', 'moneySettings', 'moneySettingsLog', 'rankRefresh', 'rankUnlocks', 'rankRewards', 'memberActivity', 'chainSalesInputs'];

const STEPS = [
  { id: 'one', name: 'Starter', minMembers: 1, reward: { type: 'gift', description: 'Badge' } },
  { id: 'three', name: 'Builder', minMembers: 3, reward: { type: 'wallet', amountPaise: 30000 } },
  { id: 'big', name: 'Legend', minMembers: 100, reward: { type: 'wallet', amountPaise: 99900 } },
];

/** Every identifier and amount seeded, for the leak scan. */
const UIDS: string[] = [];
const EMAILS: string[] = [];
const PHONES: string[] = [];
const AMOUNTS_PAISE: number[] = [];

const person = (uid: string, name: string, roles: string[] = ['client'], extra: Record<string, unknown> = {}): Entry => {
  const i = UIDS.length;
  const email = `${uid}@mail.example.com`;
  const phone = `+9198765${String(10000 + i).slice(-5)}`;
  if (!UIDS.includes(uid)) {
    UIDS.push(uid);
    EMAILS.push(email);
    PHONES.push(phone);
  }
  return ['users', uid, { roles, status: 'active', name, email, phone, sponsorId: null, ...extra }];
};

/** `teamStats` as the refresh writes it (plan §2.5). */
const stats = (
  uid: string,
  name: string,
  activeMembers: number,
  rankId: string | null,
  opts: { listed?: boolean; chainSalesPaise?: number; bandId?: string | null } = {}
): Entry => {
  const listed = opts.listed ?? true;
  const chainSalesPaise = opts.chainSalesPaise ?? 0;
  if (chainSalesPaise > 0) AMOUNTS_PAISE.push(chainSalesPaise);
  const bandId = opts.bandId ?? null;
  const words = name.trim().split(/\s+/);
  const displayName = name.trim() === '' ? 'Member' : words.length === 1 ? words[0] : `${words[0]} ${words[words.length - 1][0]}.`;
  return [
    'teamStats',
    uid,
    {
      activeMembers,
      directActiveMembers: Math.min(1, activeMembers),
      rankId,
      rankName: STEPS.find((s) => s.id === rankId)?.name ?? null,
      fy: FY,
      chainSalesPaise,
      displayName,
      listed,
      boardRankId: listed ? rankId : null,
      specialAdmin: bandId !== null,
      bandId,
      boardBandId: listed ? bandId : null,
    },
  ];
};

/** Starter board: m01, m02 and "me" on 2 (position 1); m03–m29 on 1 (position 4). 30 rows. */
const STARTER: Entry[] = [
  person('uid_me_q7', 'Meera Kumari Sharma'),
  stats('uid_me_q7', 'Meera Kumari Sharma', 2, 'one'),
  ...Array.from({ length: 29 }, (_, k) => {
    const n = String(k + 1).padStart(2, '0');
    const uid = `uid_m${n}_x`;
    const name = `Member${n} Surname${n}`;
    return [person(uid, name), stats(uid, name, k < 2 ? 2 : 1, 'one')];
  }).flat(),
];

/** Builder board: 9, 5, 5, 3 → positions 1, 2, 2, 4. */
const BUILDER: Entry[] = [
  person('uid_top_k2', 'Tara Devi Joshi'),
  stats('uid_top_k2', 'Tara Devi Joshi', 9, 'three'),
  person('uid_b2_x', 'Bina Shah'),
  stats('uid_b2_x', 'Bina Shah', 5, 'three'),
  person('uid_b3_x', 'Chetan'),
  stats('uid_b3_x', 'Chetan', 5, 'three'),
  person('uid_b4_x', ''),
  stats('uid_b4_x', '', 3, 'three'),
];

/**
 * Band 1: s2 (₹8,000), "sa" and s3 (₹6,000 each) → 1, 2, 2 and 79%, 59%, 59%
 * of band 2's ₹10,001. Band 5: s5 (₹90,000), the top band.
 */
const BANDS: Entry[] = [
  person('uid_sa_w4', 'Sunil Arora', ['admin', 'client']),
  stats('uid_sa_w4', 'Sunil Arora', 0, null, { chainSalesPaise: 600_000, bandId: 'band1' }),
  person('uid_s2_x', 'Sita Ram Verma', ['admin', 'client']),
  stats('uid_s2_x', 'Sita Ram Verma', 0, null, { chainSalesPaise: 800_000, bandId: 'band1' }),
  person('uid_s3_x', 'Om Prakash', ['admin', 'client']),
  stats('uid_s3_x', 'Om Prakash', 0, null, { chainSalesPaise: 600_000, bandId: 'band1' }),
  person('uid_s5_x', 'Kavya Iyer', ['admin', 'client']),
  stats('uid_s5_x', 'Kavya Iyer', 0, null, { chainSalesPaise: 9_000_000, bandId: 'band5' }),
];

const OTHERS: Entry[] = [
  person('uid_norank_z9', 'Nikhil Bose'),
  stats('uid_norank_z9', 'Nikhil Bose', 0, null),
  person('uid_super_v1', 'Super User', ['superadmin']),
  person('uid_adm_p5', 'Old Admin', ['admin']),
  person('uid_sus_r3', 'Suspended Person', ['client'], { status: 'suspended' }),
  stats('uid_sus_r3', 'Suspended Person', 2, 'one', { listed: false }),
];

const BASE: Entry[] = [
  ...STARTER,
  ...BUILDER,
  ...BANDS,
  ...OTHERS,
  ['moneySettings', 'ranks', { steps: STEPS }],
  ['moneySettings', 'adminPool', { ...DEFAULT_SETTINGS }],
  ['rankRefresh', 'state', { lastRunAt: new Date(), leaseUntil: null }],
];

/** Every leaderboard response in this file, for the scan at the end of each test. */
const seen: Body[] = [];
const ranks = async (token: string, query = '') => {
  const r = await getJson(RanksGET, `http://localhost/api/me/leaderboards/ranks${query}`, token);
  if (r.status === 200) seen.push(r.body);
  return r;
};
const bands = async (token: string, query = '') => {
  const r = await getJson(BandsGET, `http://localhost/api/me/leaderboards/special-admins${query}`, token);
  if (r.status === 200) seen.push(r.body);
  return r;
};

const suspend = (uid: string) =>
  UserPATCH(
    new NextRequest(`http://localhost/api/admin/users/${uid}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer super_token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'suspended' }),
    }),
    { params: Promise.resolve({ uid }) }
  );

type Row = { position: number; name: string; activeMembers?: number; progressPct?: number | null; you: boolean };
const rowsOf = (b: Body) => b.rows as Row[];

async function snapshotAll() {
  const out: Record<string, unknown> = {};
  for (const c of COLLECTIONS) {
    const snap = await db.collection(c).get();
    for (const d of snap.docs) out[`${c}/${d.id}`] = d.data();
  }
  return JSON.stringify(out);
}

const FORBIDDEN_KEY = /uid|userid|email|phone|sponsor|seller|paise|rupee|amount|sales/i;

/** Walks every key and value of a JSON body; returns what looks like an identifier or money. */
function leaks(value: unknown, path = '$'): string[] {
  const found: string[] = [];
  if (Array.isArray(value)) {
    value.forEach((v, i) => found.push(...leaks(v, `${path}[${i}]`)));
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEY.test(k)) found.push(`key ${path}.${k}`);
      found.push(...leaks(v, `${path}.${k}`));
    }
  } else if (typeof value === 'string') {
    for (const id of [...UIDS, ...EMAILS, ...PHONES]) if (value.includes(id)) found.push(`value ${path} = ${value}`);
    if (/@|₹|\bRs\.?\s|\+91/.test(value)) found.push(`value ${path} = ${value}`);
    if (/Surname|Sharma|Kumari|Verma|Joshi|Arora|Prakash|Iyer|Bose/.test(value)) found.push(`full name ${path} = ${value}`);
  } else if (typeof value === 'number') {
    for (const p of AMOUNTS_PAISE) if (value === p || value === p / 100) found.push(`amount ${path} = ${value}`);
  }
  return found;
}

beforeEach(async () => {
  seen.length = 0;
  await reseed(db, COLLECTIONS, BASE);
});

describe('GET /api/me/leaderboards/ranks — refusals', () => {
  it('no token 401; a suspended client 403; a caller without the client role 403', async () => {
    expect((await ranks('')).status).toBe(401);
    expect((await ranks('sus_token')).status).toBe(403);
    expect((await ranks('adm_token')).status).toBe(403);
    expect((await ranks('super_token')).status).toBe(403);
  });

  it.each(['?page=0', '?page=41', '?page=abc', '?page=1.5', '?rankId=', '?rankId=a%2Fb'])('400 for %s, and nothing written', async (q) => {
    const before = await snapshotAll();
    const r = await ranks('me_token', q);
    expect(r.status).toBe(400);
    expect(await snapshotAll()).toBe(before);
  });

  it('a rank that does not exist is 400 UNKNOWN_RANK', async () => {
    const r = await ranks('me_token', '?rankId=nope');
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('UNKNOWN_RANK');
  });
});

describe('GET /api/me/leaderboards/ranks — the client boards', () => {
  it('defaults to the caller\'s own rank: by active members, competition positions, 25 a page, you marked', async () => {
    const before = await snapshotAll();
    const { status, body } = await ranks('me_token');
    expect(status).toBe(200);
    expect(body.rankId).toBe('one');
    expect(body.ranks).toEqual(STEPS.map((s) => ({ id: s.id, name: s.name })));
    const rows = rowsOf(body);
    expect(rows).toHaveLength(25);
    expect(rows.map((r) => r.activeMembers)).toEqual([2, 2, 2, ...Array(22).fill(1)]);
    expect(rows.map((r) => r.position)).toEqual([1, 1, 1, ...Array(22).fill(4)]);
    expect(rows.filter((r) => r.you)).toEqual([{ position: 1, name: 'Meera S.', activeMembers: 2, you: true }]);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['activeMembers', 'name', 'position', 'you']);
    expect(body).toMatchObject({ page: 1, hasMore: true, truncated: false, specialBoards: false });
    expect(body.me).toEqual({ rankId: 'one', rankName: 'Starter', position: 1, ahead: 0, activeMembers: 2, next: { name: 'Builder', toGo: 1 } });
    expect(typeof body.computedAt).toBe('string');
    // Read-only.
    expect(await snapshotAll()).toBe(before);
  });

  it('page 2 continues the positions across the page break (ties with page 1 share 4)', async () => {
    const { body } = await ranks('me_token', '?page=2');
    const rows = rowsOf(body);
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.position)).toEqual([4, 4, 4, 4, 4]);
    expect(rows.some((r) => r.you)).toBe(false);
    expect(body).toMatchObject({ page: 2, hasMore: false, truncated: false });
    // Every member of the board once over both pages; the suspended one never.
    const page1 = rowsOf((await ranks('me_token')).body);
    expect(page1.length + rows.length).toBe(30);
  });

  it('another rank\'s board: 1, 2, 2, 4 by count, first name and last initial, "Member" for no name', async () => {
    const { body } = await ranks('me_token', '?rankId=three');
    expect(rowsOf(body)).toEqual([
      { position: 1, name: 'Tara J.', activeMembers: 9, you: false },
      expect.objectContaining({ position: 2, activeMembers: 5 }),
      expect.objectContaining({ position: 2, activeMembers: 5 }),
      { position: 4, name: 'Member', activeMembers: 3, you: false },
    ]);
    expect(rowsOf(body).slice(1, 3).map((r) => r.name).sort()).toEqual(['Bina S.', 'Chetan']);
    // `me` stays the caller's own place, not this board's.
    expect(body.me).toMatchObject({ rankId: 'one', position: 1 });
    expect(body).toMatchObject({ hasMore: false });
  });

  it('the top of a board: "ahead" counts only strictly more', async () => {
    const { body } = await ranks('top_token');
    expect(body.me).toEqual({ rankId: 'three', rankName: 'Builder', position: 1, ahead: 0, activeMembers: 9, next: { name: 'Legend', toGo: 91 } });
    expect(rowsOf(body)[0]).toMatchObject({ position: 1, you: true });
  });

  it('a caller with no rank: me.rankId null and the first rank next; the board shown is the first rank', async () => {
    const { body } = await ranks('norank_token');
    expect(body.me).toEqual({ rankId: null, rankName: null, position: null, ahead: null, activeMembers: 0, next: { name: 'Starter', toGo: 1 } });
    expect(body.rankId).toBe('one');
    expect(rowsOf(body).some((r) => r.you)).toBe(false);
  });

  it('a board nobody holds is empty, with no more pages', async () => {
    const { body } = await ranks('me_token', '?rankId=big');
    expect(body).toMatchObject({ rankId: 'big', rows: [], hasMore: false, truncated: false });
  });

  it('a suspended member is left out at once (the suspension clears the board ids in its transaction)', async () => {
    const before = rowsOf((await ranks('me_token')).body);
    expect(before.filter((r) => r.activeMembers === 2)).toHaveLength(3);
    expect((await suspend('uid_m01_x')).status).toBe(200);
    expect((await db.doc('teamStats/uid_m01_x').get()).data()).toMatchObject({ boardRankId: null, boardBandId: null, activeMembers: 2 });
    const after = await ranks('me_token');
    expect(rowsOf(after.body).filter((r) => r.activeMembers === 2)).toHaveLength(2);
    expect(rowsOf((await ranks('me_token', '?page=2')).body)).toHaveLength(4);
    // A Special admin too.
    expect((await suspend('uid_s2_x')).status).toBe(200);
    const band1 = await bands('sa_token');
    expect(rowsOf(band1.body).map((r) => r.position)).toEqual([1, 1]);
    expect(band1.body.me).toMatchObject({ position: 1, ahead: 0, count: 2 });
  });

  it('a suspension of a user without teamStats writes none', async () => {
    expect((await suspend('uid_adm_p5')).status).toBe(200);
    expect((await db.doc('teamStats/uid_adm_p5').get()).exists).toBe(false);
  });

  it('pages stop at 40: page 40 of a 1,001-row board says "Showing the top 1,000"', async () => {
    const big: Entry[] = Array.from({ length: 1001 }, (_, i) => stats(`uid_big_${i}`, `Big${i} Person`, 5000 - i, 'big'));
    await reseed(db, COLLECTIONS, [...BASE, ...big]);
    const p39 = await ranks('me_token', '?rankId=big&page=39');
    expect(p39.body).toMatchObject({ hasMore: true, truncated: false });
    expect(rowsOf(p39.body)[0].position).toBe(951);
    const p40 = await ranks('me_token', '?rankId=big&page=40');
    expect(rowsOf(p40.body).map((r) => r.position)).toEqual(Array.from({ length: 25 }, (_, i) => 976 + i));
    expect(p40.body).toMatchObject({ page: 40, hasMore: false, truncated: true });
    expect((await ranks('me_token', '?rankId=big&page=41')).status).toBe(400);
  });
});

describe('GET /api/me/leaderboards/special-admins (Q7: Special admins and the superadmin)', () => {
  it('a client who is not a Special admin, an admin-only account and a suspended client are refused; no token 401', async () => {
    expect((await bands('me_token')).status).toBe(403);
    expect((await bands('adm_token')).status).toBe(403);
    expect((await bands('sus_token')).status).toBe(403);
    expect((await bands('')).status).toBe(401);
  });

  it.each(['?bandId=band9', '?bandId=', '?page=0', '?page=x'])('400 for %s', async (q) => {
    expect((await bands('sa_token', q)).status).toBe(400);
  });

  it('a Special admin sees their band: positions and percentages only, never rupees', async () => {
    const before = await snapshotAll();
    const { status, body } = await bands('sa_token');
    expect(status).toBe(200);
    expect(body.band).toEqual({ id: 'band1', name: 'Rank 1' });
    expect(body.nextBand).toEqual({ name: 'Rank 2' });
    expect(body.bands).toEqual(DEFAULT_SETTINGS.bands.map((b) => ({ id: b.id, name: b.name })));
    const rows = rowsOf(body);
    expect(rows.map((r) => [r.position, r.progressPct])).toEqual([
      [1, 79],
      [2, 59],
      [2, 59],
    ]);
    expect(rows[0]).toEqual({ position: 1, name: 'Sita V.', progressPct: 79, you: false });
    expect(rows.filter((r) => r.you)).toEqual([{ position: 2, name: 'Sunil A.', progressPct: 59, you: true }]);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(['name', 'position', 'progressPct', 'you']);
    expect(body.me).toEqual({ bandId: 'band1', bandName: 'Rank 1', position: 2, ahead: 1, count: 3, nextBandName: 'Rank 2', progressPct: 59 });
    expect(await snapshotAll()).toBe(before);
  });

  it('the top band has no percentage', async () => {
    const { body } = await bands('sa_token', '?bandId=band5');
    expect(rowsOf(body)).toEqual([{ position: 1, name: 'Kavya I.', progressPct: null, you: false }]);
    expect(body.nextBand).toBeNull();
  });

  it('the superadmin may open every band, and is on none', async () => {
    const { status, body } = await bands('super_token', '?bandId=band1');
    expect(status).toBe(200);
    expect(rowsOf(body)).toHaveLength(3);
    expect(body.me).toEqual({ bandId: null, bandName: null, position: null, ahead: null, count: null, nextBandName: null, progressPct: null });
    expect((await bands('super_token')).body.band).toEqual({ id: 'band1', name: 'Rank 1' });
  });

  it('the client board tells a Special admin they may open the band boards', async () => {
    expect((await ranks('sa_token')).body.specialBoards).toBe(true);
  });

  it('/api/me/rank gives a Special admin their own "#p of n" in their band (UX §2.10)', async () => {
    const res = await MeRankGET(new Request('http://localhost/api/me/rank', { headers: { Authorization: 'Bearer sa_token' } }));
    const body = (await res.json()) as Body;
    expect(body.specialAdminBoard).toEqual({ position: 2, count: 3 });
    const plain = await MeRankGET(new Request('http://localhost/api/me/rank', { headers: { Authorization: 'Bearer me_token' } }));
    const plainBody = (await plain.json()) as Body;
    expect(plainBody.specialAdminStatus).toMatchObject({ specialAdmin: false });
    expect(plainBody.specialAdminBoard).toBeNull();
  });
});

describe('SI-33: no uid, email, phone or rupee anywhere in a leaderboard response', () => {
  it('a recursive scan of every key and value of every board, page and caller', async () => {
    await ranks('me_token');
    await ranks('me_token', '?page=2');
    await ranks('me_token', '?rankId=three');
    await ranks('top_token');
    await ranks('norank_token');
    await ranks('sa_token');
    for (const b of ['band1', 'band2', 'band3', 'band4', 'band5']) {
      await bands('sa_token', `?bandId=${b}`);
      await bands('super_token', `?bandId=${b}`);
    }
    expect(seen.length).toBe(16);
    for (const body of seen) expect(leaks(body)).toEqual([]);
    // The scan itself catches each kind of leak.
    expect(leaks({ uid: 'x' })).not.toEqual([]);
    expect(leaks({ rows: [{ name: 'uid_me_q7' }] })).not.toEqual([]);
    expect(leaks({ who: 'uid_me_q7@mail.example.com' })).not.toEqual([]);
    expect(leaks({ chainSalesPaise: 1 })).not.toEqual([]);
    expect(leaks({ figure: 600_000 })).not.toEqual([]);
    expect(leaks({ figure: 6_000 })).not.toEqual([]);
    expect(leaks({ text: '₹6,000' })).not.toEqual([]);
    expect(leaks({ name: 'Meera Kumari Sharma' })).not.toEqual([]);
  });
});
