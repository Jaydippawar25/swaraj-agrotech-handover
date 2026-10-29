import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  MAX_GST_BP,
  USAGE,
  formatReport,
  openDb,
  parseArgs,
  planProduct,
  resolveTarget,
  run,
  GuardError,
} from '../scripts/migrate/m64-gst.mjs';
import { MAX_GST_BP as LIB_MAX_GST_BP } from '../lib/gst';

/**
 * M6.4 E2 — scripts/migrate/m64-gst.mjs (plan §2.2, §0 item 12).
 *
 * On the emulator, project `demo-m64-migrate-gst`: a product without `gstBp`
 * gets `gstBp: 0` and nothing else changes; a valid rate is left alone; an
 * invalid one is reported and never changed; a dry run writes nothing; a
 * second --apply changes nothing; the guard is the price migration's own.
 */

const PROJECT = 'demo-m64-migrate-gst';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/m64-gst.mjs');
const EMULATOR_TIMEOUT_MS = 30000;
const AT = Timestamp.fromMillis(Date.UTC(2026, 8, 1));

const base = (name: string) => ({ name, category: 'Farm', imageUrl: '', active: true, pricePaise: 1010, createdBy: 'super1', createdAt: AT, updatedAt: AT });

const PRODUCTS: Record<string, Record<string, unknown>> = {
  none1: base('No rate 1'),
  none2: { ...base('No rate 2'), active: false },
  zero: { ...base('Zero'), gstBp: 0 },
  eighteen: { ...base('Eighteen'), gstBp: 1800 },
  full: { ...base('Full'), gstBp: 10000 },
  float: { ...base('Float'), gstBp: 12.5 },
  neg: { ...base('Negative'), gstBp: -1 },
  big: { ...base('Too big'), gstBp: 10001 },
  text: { ...base('Text'), gstBp: '18' },
  nul: { ...base('Null'), gstBp: null },
};
const REPORTED = ['big', 'float', 'neg', 'nul', 'text'];

let db: Firestore;

async function reset() {
  await db.recursiveDelete(db.collection('products'));
  const batch = db.batch();
  for (const [id, data] of Object.entries(PRODUCTS)) batch.set(db.collection('products').doc(id), data);
  await batch.commit();
}

async function state() {
  const snap = await db.collection('products').get();
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  }
  db = await openDb(resolveTarget({ project: PROJECT }));
});

beforeEach(async () => {
  await reset();
}, EMULATOR_TIMEOUT_MS);

describe('planProduct (pure)', () => {
  it('a valid rate is ok, a missing one becomes 0, anything else is report-only', () => {
    expect(MAX_GST_BP).toBe(LIB_MAX_GST_BP);
    expect(planProduct('x', PRODUCTS.zero).action).toBe('ok');
    expect(planProduct('x', PRODUCTS.eighteen).action).toBe('ok');
    expect(planProduct('x', PRODUCTS.full).action).toBe('ok');
    expect(planProduct('x', PRODUCTS.none1).action).toBe('set-zero');
    for (const id of REPORTED) expect(planProduct(id, PRODUCTS[id]).action).toBe('report-only');
  });
});

describe('m64-gst', () => {
  it('a dry run plans every product and writes nothing', async () => {
    const was = await state();
    const { rows, totals, errors } = await run(db, {});
    expect(errors).toEqual([]);
    expect(await state()).toEqual(was);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.action]))).toEqual({
      big: 'report-only',
      eighteen: 'ok',
      float: 'report-only',
      full: 'ok',
      neg: 'report-only',
      none1: 'set-zero',
      none2: 'set-zero',
      nul: 'report-only',
      text: 'report-only',
      zero: 'ok',
    });
    expect(totals).toEqual({ products: 10, writes: 0, ok: 3, 'set-zero': 2, 'report-only': 5 });
  }, EMULATOR_TIMEOUT_MS);

  it('--apply writes exactly gstBp 0 on the products without a rate, and touches nothing else', async () => {
    const was = await state();
    const { totals, errors } = await run(db, { apply: true });
    expect(errors).toEqual([]);
    expect(totals.writes).toBe(2);
    const after = await state();
    for (const id of Object.keys(PRODUCTS)) {
      expect(after[id]).toEqual(id === 'none1' || id === 'none2' ? { ...was[id], gstBp: 0 } : was[id]);
    }
  }, EMULATOR_TIMEOUT_MS);

  it('a second --apply changes nothing, and the dry run after it has nothing to set', async () => {
    await run(db, { apply: true });
    const once = await state();
    const again = await run(db, { apply: true });
    expect(again.totals).toMatchObject({ writes: 0, 'set-zero': 0, ok: 5, 'report-only': 5 });
    expect(await state()).toEqual(once);
  }, EMULATOR_TIMEOUT_MS);

  it('a product given a rate after the plan is left as it is (re-read in the transaction)', async () => {
    await db.collection('products').doc('none1').update({ gstBp: 500 });
    const { totals } = await run(db, { apply: true });
    expect(totals.writes).toBe(1);
    expect((await db.collection('products').doc('none1').get()).data()?.gstBp).toBe(500);
  }, EMULATOR_TIMEOUT_MS);

  it('the report lists every product with its rate and action', async () => {
    const text = formatReport(await run(db, {}), { target: { mode: 'emulator', projectId: PROJECT } });
    expect(text).toContain('DRY RUN (nothing written)');
    expect(text).toContain('none1  name="No rate 1"  gstBp=-  -> set-zero  -> gstBp=0');
    expect(text).toContain('float  name="Float"  gstBp=12.5  -> report-only');
    expect(text).toMatch(/report-only\s+5/);
  }, EMULATOR_TIMEOUT_MS);
});

describe('m64-gst — the environment guard (the price migration\'s own)', () => {
  it('refuses the dev project on the emulator, any non-demo project, and dev without the flag or credentials', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'some-project' })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech' }, {})).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true }, {})).toThrow(GuardError);
  });

  it('parses the same flags as the roles migration', () => {
    expect(parseArgs(['--apply', '--project', 'demo-x'])).toEqual({ apply: true, project: 'demo-x', iUnderstandDev: false, help: false });
    expect(() => parseArgs(['--drop-legacy'])).toThrow(GuardError);
    expect(USAGE).toContain('--i-understand-dev');
  });

  it('the CLI exits 2 on a refused target and 0 for help; its dry run exits 1 while anything is report-only, writing nothing', async () => {
    const env = { ...process.env };
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'not-a-demo'], { env, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('REFUSED');
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env, encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Usage:');
    const was = await state();
    const dry = spawnSync(process.execPath, [SCRIPT, '--project', PROJECT], { env, encoding: 'utf8' });
    expect(dry.status).toBe(1);
    expect(dry.stdout).toContain('DRY RUN');
    expect(await state()).toEqual(was);
  }, EMULATOR_TIMEOUT_MS);
});
