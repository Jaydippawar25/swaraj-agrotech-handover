import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import {
  SEED_FY,
  USAGE,
  bandOf,
  candidatesOf,
  chainSalesOf,
  formatReport,
  openDb,
  parseArgs,
  planSeed,
  resolveTarget,
  run,
  GuardError,
} from '../scripts/migrate/m64-qa-fy-seed.mjs';
import { DEFAULT_BANDS } from '../lib/admin-pool/config';

/**
 * M6.4 E4 — scripts/migrate/m64-qa-fy-seed.mjs, the dev QA year (plan §7.3,
 * Q6): a dry run writes nothing; --apply writes only marked documents
 * (`demoSeed: true`) that put one account in each of bands 1, 3 and 5 and none
 * in band 2, and bumps the inputs version; --remove deletes only the marked
 * ones; fewer than three accounts or a real FY 2025–26 total is report-only;
 * the dev guard. Emulator project `demo-m64-qa-seed`.
 */

const PROJECT = 'demo-m64-qa-seed';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/m64-qa-fy-seed.mjs');
const TIMEOUT = 30000;
const COLLECTIONS = ['users', 'sellerYearTotals', 'chainSalesInputs', 'moneySettings'];

type Entry = [string, string, Record<string, unknown>];
const user = (uid: string, roles: string[], extra: Record<string, unknown> = {}): Entry => ['users', uid, { roles, status: 'active', sponsorId: null, ...extra }];
const BASE: Entry[] = [
  user('sa1', ['superadmin']),
  user('ac1', ['admin', 'client']),
  user('ac2', ['admin', 'client']),
  user('ac3', ['admin', 'client']),
  user('ac4', ['admin', 'client'], { status: 'suspended' }),
  user('a1', ['admin']),
  user('c1', ['client'], { sponsorId: 'ac1' }),
  // A real total from another year is never touched.
  ['sellerYearTotals', 'FY2026-27_c1', { fy: 'FY2026-27', sellerId: 'c1', deliveredSalesPaise: 5000, deliveredOrders: 1 }],
];

let db: Firestore;

async function reset(entries: Entry[]) {
  for (const col of COLLECTIONS) await db.recursiveDelete(db.collection(col));
  const batch = db.batch();
  for (const [col, id, data] of entries) batch.set(db.collection(col).doc(id), data);
  await batch.commit();
}
const totals = async () => Object.fromEntries((await db.collection('sellerYearTotals').get()).docs.map((d) => [d.id, d.data()]));
const version = async () => (await db.doc('chainSalesInputs/state').get()).data()?.version ?? 0;

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  db = await openDb(resolveTarget({ project: PROJECT }));
});

beforeEach(async () => {
  await reset(BASE);
}, TIMEOUT);

describe('the plan (pure)', () => {
  it('active Admin + client accounts only, by id', () => {
    expect(candidatesOf(BASE.filter(([c]) => c === 'users').map(([, id, data]) => ({ id, data })))).toEqual(['ac1', 'ac2', 'ac3']);
  });

  it('chain sales are own plus below; the bands are the configured ones', () => {
    const sponsors = new Map([['ac1', null], ['c1', 'ac1'], ['ac2', 'ac1']]);
    expect(chainSalesOf('ac1', sponsors, new Map([['ac1', 100], ['ac2', 50], ['c1', 7]]))).toBe(157);
    expect(bandOf(500_000, DEFAULT_BANDS)).toBe('band1');
    expect(bandOf(3_000_000, DEFAULT_BANDS)).toBe('band3');
    expect(bandOf(8_000_000, DEFAULT_BANDS)).toBe('band5');
  });

  it('a sponsor link between the accounts is worked around by handing the amounts out differently', () => {
    // ac1 sponsors ac2: ac1 can't take ₹5,000 if ac2 has ₹30,000 below it — the plan finds an order that works.
    const users = [
      { id: 'ac1', data: { roles: ['admin', 'client'], status: 'active', sponsorId: null } },
      { id: 'ac2', data: { roles: ['admin', 'client'], status: 'active', sponsorId: 'ac1' } },
      { id: 'ac3', data: { roles: ['admin', 'client'], status: 'active', sponsorId: null } },
    ];
    const plan = planSeed({ users, totals: [], bands: DEFAULT_BANDS.map((b) => ({ ...b })) });
    expect(plan.ok).toBe(true);
    expect((plan.rows as Array<{ bandId: string }>).map((r) => r.bandId).sort()).toEqual(['band1', 'band3', 'band5']);
  });
});

describe('--two-accounts (the owner\'s decision of 2026-10-26)', () => {
  const two = (sponsorOfB: string | null) => [
    { id: 'a', data: { roles: ['admin', 'client'], status: 'active', sponsorId: null } },
    { id: 'b', data: { roles: ['admin', 'client'], status: 'active', sponsorId: sponsorOfB } },
  ];
  type Row = { uid: string; sponsorId: string | null; ownSalesPaise: number; chainSalesPaise: number; bandId: string };
  const bands = DEFAULT_BANDS.map((b) => ({ ...b }));

  it('two unrelated accounts: ₹5,000 in band 1 and ₹80,000 in band 5', () => {
    const plan = planSeed({ users: two(null), totals: [], bands, twoAccounts: true });
    expect(plan.ok).toBe(true);
    expect((plan.rows as Row[]).map((r) => [r.uid, r.sponsorId, r.ownSalesPaise, r.chainSalesPaise, r.bandId])).toEqual([
      ['a', null, 500_000, 500_000, 'band1'],
      ['b', null, 8_000_000, 8_000_000, 'band5'],
    ]);
  });

  it('one sponsors the other: the sponsor takes ₹80,000 (its chain ₹85,000, band 5), the other ₹5,000 (band 1)', () => {
    const plan = planSeed({ users: two('a'), totals: [], bands, twoAccounts: true });
    expect((plan.rows as Row[]).map((r) => [r.uid, r.sponsorId, r.ownSalesPaise, r.chainSalesPaise, r.bandId])).toEqual([
      ['a', null, 8_000_000, 8_500_000, 'band5'],
      ['b', 'a', 500_000, 500_000, 'band1'],
    ]);
  });

  it('fewer than two accounts is report-only', () => {
    const plan = planSeed({ users: two(null).slice(0, 1), totals: [], bands, twoAccounts: true });
    expect(plan).toMatchObject({ ok: false, problem: 'only 1 active Admin + client account(s); 2 are needed' });
  });
});

describe('m64-qa-fy-seed', () => {
  it('a dry run writes nothing and shows the accounts and amounts', async () => {
    const was = await totals();
    const result = await run(db, {});
    type SeedRow = { uid: string; ownSalesPaise: number; bandId: string; action: string };
    expect((result.rows as SeedRow[]).map((r) => [r.uid, r.ownSalesPaise, r.bandId, r.action])).toEqual([
      ['ac1', 500_000, 'band1', 'write'],
      ['ac2', 3_000_000, 'band3', 'write'],
      ['ac3', 8_000_000, 'band5', 'write'],
    ]);
    expect(result.totals).toMatchObject({ accounts: 3, writes: 0, 'report-only': 0 });
    expect(await totals()).toEqual(was);
    expect(await version()).toBe(0);
    expect(formatReport(result, { target: { mode: 'emulator', projectId: PROJECT } })).toContain('ac1  own=₹5,000  chain=₹5,000  band=band1  -> write');
  }, TIMEOUT);

  it('--apply writes only marked FY 2025–26 documents and bumps the inputs version; a re-run changes nothing', async () => {
    const { totals: t, errors } = await run(db, { apply: true });
    expect(errors).toEqual([]);
    expect(t.writes).toBe(3);
    const after = await totals();
    expect(Object.keys(after).sort()).toEqual(['FY2025-26_ac1', 'FY2025-26_ac2', 'FY2025-26_ac3', 'FY2026-27_c1']);
    for (const id of ['FY2025-26_ac1', 'FY2025-26_ac2', 'FY2025-26_ac3']) {
      expect(after[id]).toMatchObject({ fy: SEED_FY, demoSeed: true, deliveredOrders: 1 });
    }
    expect(after['FY2026-27_c1']).toEqual({ fy: 'FY2026-27', sellerId: 'c1', deliveredSalesPaise: 5000, deliveredOrders: 1 });
    expect(await version()).toBe(1);

    const again = await run(db, { apply: true });
    expect(again.totals).toMatchObject({ writes: 0, ok: 3, write: 0 });
    expect(await version()).toBe(1);
  }, TIMEOUT);

  it('--remove deletes only the marked documents', async () => {
    await run(db, { apply: true });
    await db.doc(`sellerYearTotals/${SEED_FY}_real`).set({ fy: SEED_FY, sellerId: 'real', deliveredSalesPaise: 100, deliveredOrders: 1 });
    const dry = await run(db, { remove: true });
    expect((dry.rows as Array<{ id: string }>).map((r) => r.id).sort()).toEqual(['FY2025-26_ac1', 'FY2025-26_ac2', 'FY2025-26_ac3']);
    expect(Object.keys(await totals())).toHaveLength(5);
    const removed = await run(db, { apply: true, remove: true });
    expect(removed.totals).toMatchObject({ remove: 3, writes: 3 });
    expect(Object.keys(await totals()).sort()).toEqual(['FY2025-26_real', 'FY2026-27_c1']);
    expect(await version()).toBe(2);
  }, TIMEOUT);

  it('report-only, writing nothing: fewer than three accounts, or a real FY 2025–26 total', async () => {
    await reset(BASE.filter(([, id]) => id !== 'ac3'));
    const few = await run(db, { apply: true });
    expect(few.plan?.ok).toBe(false);
    expect(few.totals).toMatchObject({ writes: 0, 'report-only': 1 });
    expect(formatReport(few, { target: { mode: 'emulator', projectId: PROJECT } })).toContain('only 2 active Admin + client account(s); 3 are needed');

    await reset([...BASE, ['sellerYearTotals', `${SEED_FY}_x`, { fy: SEED_FY, sellerId: 'x', deliveredSalesPaise: 1, deliveredOrders: 1 }]]);
    const real = await run(db, { apply: true });
    expect(real.plan?.ok).toBe(false);
    expect(Object.keys(await totals()).sort()).toEqual([`${SEED_FY}_x`, 'FY2026-27_c1']);
    expect(await version()).toBe(0);

    const cli = spawnSync(process.execPath, [SCRIPT, '--project', PROJECT], { env: { ...process.env }, encoding: 'utf8' });
    expect(cli.status).toBe(1);
    expect(cli.stdout).toContain('REPORT-ONLY');
  }, TIMEOUT);
});

describe('m64-qa-fy-seed — the dev guard (the price migration\'s own)', () => {
  it('refuses the dev project on the emulator, any non-demo project, and dev without the flag or credentials', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'some-project' })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech' }, {})).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true }, {})).toThrow(GuardError);
  });

  it('--remove is its own flag; the CLI exits 2 on a refused target and 0 for help', () => {
    expect(parseArgs(['--remove', '--apply', '--project', 'demo-x'])).toEqual({ apply: true, remove: true, twoAccounts: false, project: 'demo-x', iUnderstandDev: false, help: false });
    expect(parseArgs(['--two-accounts'])).toMatchObject({ apply: false, remove: false, twoAccounts: true });
    expect(parseArgs([])).toMatchObject({ apply: false, remove: false, twoAccounts: false });
    expect(() => parseArgs(['--drop-legacy'])).toThrow(GuardError);
    expect(USAGE).toContain('--remove');
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'not-a-demo'], { env: { ...process.env }, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('REFUSED');
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env: { ...process.env }, encoding: 'utf8' });
    expect(help.status).toBe(0);
  });
});
