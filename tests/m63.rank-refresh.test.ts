import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';

/**
 * M6.3 D3 — the rank refresh (plan A4; SI-22), against the Firestore emulator
 * on its own project, `demo-m63-refresh`.
 */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

vi.mock('@/lib/firebase-admin', async () => (await import('./helpers/emulator-admin')).emulatorAdmin('demo-m63-refresh', {}));

import { db as mockedDb } from '@/lib/firebase-admin';
import { reseed } from './helpers/emulator-admin';
import { RankRefreshError, countTeams, isStale, readRefreshState, refreshRanks } from '../lib/ranks/refresh-server';

const db = mockedDb as unknown as Firestore;

type Entry = [string, string, Record<string, unknown>];
const COLLECTIONS = ['users', 'memberActivity', 'moneySettings', 'teamStats', 'rankUnlocks', 'rankRewards', 'rankRefresh'];

const client = (uid: string, sponsorId: string | null, extra: Record<string, unknown> = {}): Entry => [
  'users',
  uid,
  { roles: ['client'], status: 'active', sponsorId, name: uid, ...extra },
];
const activity = (uid: string): Entry => ['memberActivity', uid, { firstOrderId: `o_${uid}`, firstDeliveredAt: Timestamp.fromMillis(1) }];
const steps = (list: unknown[]): Entry => ['moneySettings', 'ranks', { steps: list }];

const STEP2 = { id: 'two', name: 'Two', minMembers: 2, reward: { type: 'wallet', amountPaise: 20000 } };
const STEP4 = { id: 'four', name: 'Four', minMembers: 4, reward: { type: 'gift', description: 'Cap' } };

/** A 6-level chain: c0 ← c1 ← … ← c6, everyone below c0 active. */
const CHAIN: Entry[] = [
  client('c0', null),
  ...[1, 2, 3, 4, 5, 6].map((i) => client(`c${i}`, `c${i - 1}`)),
  ...[1, 2, 3, 4, 5, 6].map((i) => activity(`c${i}`)),
];

async function docs(col: string) {
  const snap = await db.collection(col).get();
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}
const stat = async (uid: string) => (await db.collection('teamStats').doc(uid).get()).data();

beforeEach(async () => {
  await reseed(db, COLLECTIONS, []);
});

describe('countTeams (pure)', () => {
  it('counts active members at every depth, not the user themselves', () => {
    const users = new Map<string, string | null>([
      ['a', null],
      ['b', 'a'],
      ['c', 'b'],
      ['d', 'b'],
      ['e', 'missing'], // a sponsor that doesn't exist: a root
    ]);
    const counts = countTeams(users, new Set(['a', 'b', 'c', 'd', 'e']));
    expect(Object.fromEntries(counts)).toEqual({ a: 3, b: 2, c: 0, d: 0, e: 0 });
  });

  it('a cycle fails with SPONSOR_CYCLE and never loops', () => {
    const users = new Map<string, string | null>([
      ['r', null],
      ['x', 'y'],
      ['y', 'z'],
      ['z', 'x'],
    ]);
    expect(() => countTeams(users, new Set())).toThrow(RankRefreshError);
    try {
      countTeams(users, new Set());
    } catch (e) {
      expect((e as RankRefreshError).code).toBe('SPONSOR_CYCLE');
      expect((e as Error).message).toMatch(/user [xyz]/);
    }
    expect(() => countTeams(new Map([['s', 's']]), new Set())).toThrow(/user s/);
  });
});

describe('refreshRanks', () => {
  it('a 6-level chain is counted at every depth, and each client gets their rank', async () => {
    await reseed(db, COLLECTIONS, [...CHAIN, steps([STEP2, STEP4])]);
    const out = await refreshRanks();
    // "Two" for c0…c4 (2+ members) and "Four" for c0…c2 (4+).
    expect(out).toMatchObject({ running: false, users: 7, newUnlocks: 5 + 3 });

    const counts = Object.fromEntries(
      await Promise.all(['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map(async (u) => [u, (await stat(u))?.activeMembers]))
    );
    expect(counts).toEqual({ c0: 6, c1: 5, c2: 4, c3: 3, c4: 2, c5: 1, c6: 0 });
    expect(await stat('c0')).toMatchObject({ rankId: 'four', rankName: 'Four' });
    expect(await stat('c4')).toMatchObject({ rankId: 'two', rankName: 'Two' });
    expect(await stat('c5')).toMatchObject({ rankId: null, rankName: null });
  });

  it('only active members count; the sponsor is not counted; suspended members count (Q1a)', async () => {
    await reseed(db, COLLECTIONS, [
      client('s', null),
      client('a', 's', { status: 'suspended' }),
      client('b', 's'),
      client('c', 'a'),
      activity('s'), // the sponsor's own delivery doesn't count for themselves
      activity('a'), // suspended, still counted
      activity('c'),
      // b never had an order delivered: not counted
      steps([]),
    ]);
    await refreshRanks();
    expect((await stat('s'))?.activeMembers).toBe(2);
    expect((await stat('a'))?.activeMembers).toBe(1);
    expect((await stat('b'))?.activeMembers).toBe(0);
  });

  it('non-clients get no teamStats and no rank; a former client\'s teamStats is removed', async () => {
    await reseed(db, COLLECTIONS, [
      ['users', 'adm', { roles: ['admin'], status: 'active', sponsorId: null }],
      client('k', 'adm'),
      activity('k'),
      ['teamStats', 'adm', { activeMembers: 9, rankId: 'two', rankName: 'Two' }],
      steps([{ ...STEP2, minMembers: 1 }]),
    ]);
    const out = await refreshRanks();
    expect(await stat('adm')).toBeUndefined();
    expect(await docs('rankUnlocks')).toEqual({});
    expect(out).toMatchObject({ newUnlocks: 0 });
  });

  it('unlocks once, with a snapshot; a second run creates nothing and rewrites no teamStats', async () => {
    await reseed(db, COLLECTIONS, [...CHAIN, steps([STEP2, STEP4])]);
    await refreshRanks();

    const unlock = (await db.doc('rankUnlocks/c0_four').get()).data();
    expect(unlock).toMatchObject({
      uid: 'c0',
      stepId: 'four',
      snapshot: { name: 'Four', minMembers: 4, reward: { type: 'gift', description: 'Cap' } },
      activeMembersAtUnlock: 6,
    });
    const reward = (await db.doc('rankRewards/c0_two').get()).data();
    expect(reward).toMatchObject({
      uid: 'c0',
      stepId: 'two',
      status: 'pending',
      snapshot: { name: 'Two', minMembers: 2, reward: { type: 'wallet', amountPaise: 20000 } },
    });

    const before = await db.doc('teamStats/c0').get();
    const second = await refreshRanks();
    expect(second).toMatchObject({ running: false, newUnlocks: 0, changedStats: 0 });
    const after = await db.doc('teamStats/c0').get();
    expect(after.updateTime?.isEqual(before.updateTime!)).toBe(true);
  });

  it('teamStats is written only where something changed', async () => {
    await reseed(db, COLLECTIONS, [...CHAIN, steps([STEP2])]);
    await refreshRanks();
    // One more active member under c5 changes c0…c5, not c6.
    await db.doc('users/c7').set({ roles: ['client'], status: 'active', sponsorId: 'c6', name: 'c7' });
    await db.doc('memberActivity/c7').set({ firstOrderId: 'o7' });
    const out = await refreshRanks();
    // c0…c6 gain one (c6 now has c7 below); c7 itself is new.
    expect(out).toMatchObject({ changedStats: 8 });
    const again = await refreshRanks();
    expect(again).toMatchObject({ changedStats: 0 });
  });

  it('a step added later is unlocked for members already past it (Q4)', async () => {
    await reseed(db, COLLECTIONS, [...CHAIN, steps([STEP4])]);
    await refreshRanks();
    expect(Object.keys(await docs('rankUnlocks')).sort()).toEqual(['c0_four', 'c1_four', 'c2_four']);

    await db.doc('moneySettings/ranks').set({ steps: [STEP2, STEP4] });
    const out = await refreshRanks();
    expect(out).toMatchObject({ newUnlocks: 5 });
    expect(Object.keys(await docs('rankUnlocks')).filter((k) => k.endsWith('_two')).sort()).toEqual([
      'c0_two',
      'c1_two',
      'c2_two',
      'c3_two',
      'c4_two',
    ]);
  });

  it('editing or deleting a step changes no existing unlock or reward (SI-22)', async () => {
    await reseed(db, COLLECTIONS, [...CHAIN, steps([STEP2, STEP4])]);
    await refreshRanks();
    const unlocksBefore = await docs('rankUnlocks');
    const rewardsBefore = await docs('rankRewards');

    await db.doc('moneySettings/ranks').set({
      steps: [{ ...STEP2, name: 'Two (renamed)', reward: { type: 'wallet', amountPaise: 99900 } }],
    });
    await refreshRanks();
    expect(await docs('rankUnlocks')).toEqual(unlocksBefore);
    expect(await docs('rankRewards')).toEqual(rewardsBefore);
    // The ranks themselves follow the current steps.
    expect(await stat('c0')).toMatchObject({ rankId: 'two', rankName: 'Two (renamed)' });
  });

  it('a sponsor cycle fails the run cleanly, writes nothing, and releases the lease', async () => {
    await reseed(db, COLLECTIONS, [client('x', 'y'), client('y', 'x'), activity('x'), steps([STEP2])]);
    await expect(refreshRanks()).rejects.toMatchObject({ code: 'SPONSOR_CYCLE' });
    expect(await docs('teamStats')).toEqual({});
    const state = await readRefreshState();
    expect(state.running).toBe(false);
    expect(state.lastRunAt).toBeNull();
  });

  it('the lease blocks a concurrent run', async () => {
    await reseed(db, COLLECTIONS, [
      ...CHAIN,
      steps([STEP2]),
      ['rankRefresh', 'state', { leaseUntil: Timestamp.fromMillis(Date.now() + 60_000), leaseId: 'other' }],
    ]);
    expect(await refreshRanks()).toEqual({ running: true });
    expect(await docs('teamStats')).toEqual({});
    expect((await readRefreshState()).running).toBe(true);
  });

  it('an expired lease is taken over, and the run records lastRunAt and lastResult', async () => {
    await reseed(db, COLLECTIONS, [
      ...CHAIN,
      steps([STEP2]),
      ['rankRefresh', 'state', { leaseUntil: Timestamp.fromMillis(Date.now() - 1000), leaseId: 'old' }],
    ]);
    const out = await refreshRanks();
    expect(out.running).toBe(false);
    const state = await readRefreshState();
    expect(state.running).toBe(false);
    expect(state.lastRunAt).not.toBeNull();
    expect(state.lastResult).toMatchObject({ users: 7, newUnlocks: 5 });
    expect(isStale(state)).toBe(false);
    expect(isStale({ ...state, lastRunAt: new Date(Date.now() - 7 * 3600_000) })).toBe(true);
    expect(isStale({ running: false, lastRunAt: null, lastResult: null })).toBe(true);
  });

  it('more users than the cap is TOO_MANY_USERS (422), before anything is written', async () => {
    await reseed(db, COLLECTIONS, [...CHAIN, steps([STEP2])]);
    await expect(refreshRanks({ maxUsers: 6 })).rejects.toMatchObject({ code: 'TOO_MANY_USERS', status: 422 });
    expect(await docs('teamStats')).toEqual({});
    expect((await readRefreshState()).running).toBe(false);
  });
});
