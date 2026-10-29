import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  BY_UID,
  DEFAULT_BANDS,
  DEFAULT_MIN_CHAIN_SALES_PAISE,
  DEFAULT_POOL_BP,
  USAGE,
  formatReport,
  openDb,
  parseArgs,
  planSettings,
  resolveTarget,
  run,
  GuardError,
} from '../scripts/migrate/m64-pool-settings.mjs';
import { DEFAULT_SETTINGS } from '../lib/admin-pool/config';

/**
 * M6.4 E4 — scripts/migrate/m64-pool-settings.mjs (plan §2.4.1; §6.1): the new
 * fields are written, the monthly ones removed, the hand list kept, one log
 * entry; a dry run writes nothing; a re-run is a no-op; the guard is the price
 * migration's own. Emulator project `demo-m64-migrate-pool`.
 */

const PROJECT = 'demo-m64-migrate-pool';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/m64-pool-settings.mjs');
const TIMEOUT = 30000;
const AT = Timestamp.fromMillis(Date.UTC(2026, 8, 1));
const MANUAL = [{ uid: 'ac2', action: 'include', reason: 'Founding partner', at: '2026-09-01T00:00:00.000Z', by: 'sa1' }];
const MONTHLY = { minBp: 600, maxBp: 800, minLifetimeSalesPaise: 10_000_000, manual: MANUAL, updatedAt: AT, updatedBy: 'sa1' };

let db: Firestore;
const settings = async () => (await db.doc('moneySettings/adminPool').get()).data();
const logs = async () => (await db.collection('moneySettingsLog').get()).docs.map((d) => d.data());

async function reset(data: Record<string, unknown> | null) {
  for (const col of ['moneySettings', 'moneySettingsLog']) await db.recursiveDelete(db.collection(col));
  if (data) await db.doc('moneySettings/adminPool').set(data);
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  db = await openDb(resolveTarget({ project: PROJECT }));
});

beforeEach(async () => {
  await reset(MONTHLY);
}, TIMEOUT);

describe('planSettings (pure)', () => {
  it('the defaults are lib/admin-pool/config.ts\' own', () => {
    expect(DEFAULT_POOL_BP).toBe(DEFAULT_SETTINGS.poolBp);
    expect(DEFAULT_MIN_CHAIN_SALES_PAISE).toBe(DEFAULT_SETTINGS.minChainSalesPaise);
    expect(DEFAULT_BANDS).toEqual(DEFAULT_SETTINGS.bands);
    expect(DEFAULT_SETTINGS.bandsConfirmed).toBe(false);
  });

  it('none saved → create; monthly → convert; yearly → ok; a bad yearly field → report-only', () => {
    expect(planSettings(null)).toMatchObject({ action: 'create', next: { poolBp: 1000, minChainSalesPaise: 100, bandsConfirmed: false, manual: [] } });
    expect(planSettings({ minBp: 600, maxBp: 800, minLifetimeSalesPaise: 1, manual: MANUAL })).toMatchObject({ action: 'convert', next: { manual: MANUAL } });
    const yearly = { poolBp: 1200, minChainSalesPaise: 0, bands: DEFAULT_BANDS, bandsConfirmed: true, manual: [] };
    expect(planSettings(yearly)).toEqual({ action: 'ok', next: null });
    expect(planSettings({ ...yearly, minBp: 600 })).toMatchObject({ action: 'convert', next: yearly });
    expect(planSettings({ poolBp: 0 })).toMatchObject({ action: 'report-only' });
    expect(planSettings({ manual: 'x' })).toMatchObject({ action: 'report-only' });
  });
});

describe('m64-pool-settings', () => {
  it('a dry run writes nothing', async () => {
    const was = await settings();
    const result = await run(db, {});
    expect(result.plan.action).toBe('convert');
    expect(result.totals).toEqual({ writes: 0, convert: 1 });
    expect(await settings()).toEqual(was);
    expect(await logs()).toEqual([]);
    const text = formatReport(result, { target: { mode: 'emulator', projectId: PROJECT } });
    expect(text).toContain('DRY RUN (nothing written)');
    expect(text).toContain('removed: minBp, maxBp, minLifetimeSalesPaise');
  }, TIMEOUT);

  it('--apply writes the yearly fields, removes the monthly ones, keeps the hand list, and logs one entry', async () => {
    const { totals, errors } = await run(db, { apply: true });
    expect(errors).toEqual([]);
    expect(totals.writes).toBe(1);
    const after = await settings();
    expect(Object.keys(after ?? {}).sort()).toEqual(['bands', 'bandsConfirmed', 'manual', 'minChainSalesPaise', 'poolBp', 'updatedAt', 'updatedBy']);
    expect(after).toMatchObject({ poolBp: 1000, minChainSalesPaise: 100, bands: DEFAULT_BANDS, bandsConfirmed: false, manual: MANUAL, updatedBy: BY_UID });
    const log = await logs();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      setting: 'adminPool',
      byUid: 'migration:m6.4',
      before: { minBp: 600, maxBp: 800, minLifetimeSalesPaise: 10_000_000, manual: MANUAL },
      after: { poolBp: 1000, minChainSalesPaise: 100, bandsConfirmed: false, manual: MANUAL },
    });
    expect('updatedAt' in log[0].before).toBe(false);
  }, TIMEOUT);

  it('a second --apply changes nothing', async () => {
    await run(db, { apply: true });
    const once = await settings();
    const again = await run(db, { apply: true });
    expect(again.totals).toEqual({ writes: 0, ok: 1 });
    expect(await settings()).toEqual(once);
    expect(await logs()).toHaveLength(1);
  }, TIMEOUT);

  it('no settings saved: the defaults are created and logged with before null', async () => {
    await reset(null);
    const { totals } = await run(db, { apply: true });
    expect(totals).toEqual({ writes: 1, create: 1 });
    expect(await settings()).toMatchObject({ poolBp: 1000, bands: DEFAULT_BANDS, manual: [] });
    expect((await logs())[0]).toMatchObject({ before: null });
  }, TIMEOUT);

  it('a report-only document is never changed; the CLI exits 1', async () => {
    await reset({ poolBp: 'ten', manual: [] });
    const was = await settings();
    const { totals } = await run(db, { apply: true });
    expect(totals).toEqual({ writes: 0, 'report-only': 1 });
    expect(await settings()).toEqual(was);
    const dry = spawnSync(process.execPath, [SCRIPT, '--project', PROJECT], { env: { ...process.env }, encoding: 'utf8' });
    expect(dry.status).toBe(1);
    expect(dry.stdout).toContain('report-only');
  }, TIMEOUT);
});

describe('m64-pool-settings — the environment guard (the price migration\'s own)', () => {
  it('refuses the dev project on the emulator, any non-demo project, and dev without the flag or credentials', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'some-project' })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech' }, {})).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true }, {})).toThrow(GuardError);
  });

  it('the same flags; the CLI exits 2 on a refused target and 0 for help', () => {
    expect(parseArgs(['--apply', '--project', 'demo-x'])).toEqual({ apply: true, project: 'demo-x', iUnderstandDev: false, help: false });
    expect(USAGE).toContain('--i-understand-dev');
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'not-a-demo'], { env: { ...process.env }, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('REFUSED');
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env: { ...process.env }, encoding: 'utf8' });
    expect(help.status).toBe(0);
  });
});
