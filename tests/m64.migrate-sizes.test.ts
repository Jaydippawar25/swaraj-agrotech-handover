import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  MAX_AVAILABLE_PACKS,
  MAX_SIZE_PRICE_PAISE,
  STANDARD,
  USAGE,
  formatReport,
  openDb,
  parseArgs,
  resolveTarget,
  run,
  GuardError,
} from '../scripts/migrate/m64-sizes.mjs';
import * as sizes from '../lib/catalogue/sizes';

/**
 * M6.4 E3a — scripts/migrate/m64-sizes.mjs (plan §2.3, §0 item 12, Q30).
 *
 * On the emulator, project `demo-m64-migrate-sizes`: products get the
 * "Standard" size at their price and lose `pricePaise`; listings keep their
 * stock as the Standard offer, pack of 1, and lose `availableQty`; cart lines
 * gain the Standard size, pack 1; orders are never touched; what can't be
 * converted is reported and left; a dry run writes nothing; a second --apply
 * changes nothing; the guard is the price migration's own.
 */

const PROJECT = 'demo-m64-migrate-sizes';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/m64-sizes.mjs');
const EMULATOR_TIMEOUT_MS = 30000;
const AT = Timestamp.fromMillis(Date.UTC(2026, 8, 1));
const COLLECTIONS = ['products', 'productListings', 'carts', 'orders'];

const DATA: Record<string, Record<string, Record<string, unknown>>> = {
  products: {
    seed: { name: 'Seed', pricePaise: 1010, gstBp: 0, active: true, createdAt: AT },
    free: { name: 'Free', pricePaise: 0, gstBp: 0, active: true },
    sized: { name: 'Sized', gstBp: 1800, sizes: [{ id: 'sz_a0000000', amount: 1, unit: 'l', label: '1 l', pricePaise: 100 }], fromPricePaise: 100 },
    noprice: { name: 'No price', gstBp: 0, active: true },
    floatprice: { name: 'Float', pricePaise: 10.5, gstBp: 0 },
    huge: { name: 'Huge', pricePaise: 10_000_001, gstBp: 0 },
  },
  productListings: {
    seed_s1: { productId: 'seed', sellerId: 's1', active: true, availableQty: 7, createdAt: AT },
    seed_s2: { productId: 'seed', sellerId: 's2', active: false },
    sized_s1: { productId: 'sized', sellerId: 's1', active: true, offers: { sz_a0000000: { packSize: 6, availablePacks: 1, active: true } } },
    bad_s1: { productId: 'seed', sellerId: 's3', active: true, availableQty: -2 },
  },
  carts: {
    b1: { buyerId: 'b1', items: [{ productId: 'seed', sellerId: 's1', qty: 2, pricePaiseSnapshot: 1010 }, { productId: 'sized', sellerId: 's1', sizeId: 'sz_a0000000', sizeLabel: '1 l', packSize: 6, qty: 1, pricePaiseSnapshot: 600 }] },
    b2: { buyerId: 'b2', items: [] },
    b3: { buyerId: 'b3', items: 'junk' },
  },
  orders: {
    o1: { buyerId: 'b1', sellerId: 's1', items: [{ productId: 'seed', nameSnapshot: 'Seed', pricePaiseSnapshot: 1010, qty: 1 }], amountPaise: 1010, status: 'paid' },
  },
};

let db: Firestore;

async function reset() {
  for (const c of COLLECTIONS) await db.recursiveDelete(db.collection(c));
  const batch = db.batch();
  for (const [c, docs] of Object.entries(DATA)) for (const [id, data] of Object.entries(docs)) batch.set(db.collection(c).doc(id), data);
  await batch.commit();
}

async function state() {
  const out: Record<string, Record<string, unknown>> = {};
  for (const c of COLLECTIONS) {
    for (const d of (await db.collection(c).get()).docs) out[`${c}/${d.id}`] = d.data();
  }
  return out;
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

describe('m64-sizes', () => {
  it('keeps the same constants as lib/catalogue/sizes.ts', () => {
    expect(STANDARD).toEqual({ id: sizes.STANDARD_SIZE_ID, label: sizes.STANDARD_SIZE_LABEL });
    expect(MAX_SIZE_PRICE_PAISE).toBe(sizes.MAX_SIZE_PRICE_PAISE);
    expect(MAX_AVAILABLE_PACKS).toBe(sizes.MAX_AVAILABLE_PACKS);
  });

  it('a dry run plans products, then listings, then carts, and writes nothing', async () => {
    const before = await state();
    const { rows, totals, errors } = await run(db, {});
    expect(errors).toEqual([]);
    expect(await state()).toEqual(before);
    expect(rows.map((r) => `${r.collection}/${r.id}:${r.action}`)).toEqual([
      'products/floatprice:report-only',
      'products/free:convert',
      'products/huge:report-only',
      'products/noprice:report-only',
      'products/seed:convert',
      'products/sized:already-done',
      'productListings/bad_s1:report-only',
      'productListings/seed_s1:convert',
      'productListings/seed_s2:convert',
      'productListings/sized_s1:already-done',
      'carts/b1:convert',
      'carts/b2:already-done',
      'carts/b3:report-only',
    ]);
    expect(totals).toMatchObject({ documents: 13, writes: 0, 'report-only': 5 });
  }, EMULATOR_TIMEOUT_MS);

  it('--apply converts exactly the plan; orders and everything reported stay as they were', async () => {
    const before = await state();
    const { totals, errors } = await run(db, { apply: true });
    expect(errors).toEqual([]);
    expect(totals.writes).toBe(5);
    const after = await state();

    const { pricePaise: _p, ...seedRest } = before['products/seed'];
    void _p;
    expect(after['products/seed']).toEqual({
      ...seedRest,
      sizes: [{ id: 'standard', amount: null, unit: null, label: 'Standard', pricePaise: 1010 }],
      fromPricePaise: 1010,
    });
    expect(after['products/free']).toMatchObject({ sizes: [{ id: 'standard', pricePaise: 0 }], fromPricePaise: 0 });
    expect(after['products/free']).not.toHaveProperty('pricePaise');

    const { availableQty: _q, ...listingRest } = before['productListings/seed_s1'];
    void _q;
    expect(after['productListings/seed_s1']).toEqual({ ...listingRest, offers: { standard: { packSize: 1, availablePacks: 7, active: true } } });
    expect(after['productListings/seed_s2']).toEqual({ ...before['productListings/seed_s2'], offers: { standard: { packSize: 1, availablePacks: 0, active: true } } });

    expect(after['carts/b1'].items).toEqual([
      { productId: 'seed', sellerId: 's1', qty: 2, pricePaiseSnapshot: 1010, sizeId: 'standard', sizeLabel: 'Standard', packSize: 1 },
      (before['carts/b1'].items as unknown[])[1],
    ]);

    for (const key of ['products/sized', 'products/noprice', 'products/floatprice', 'products/huge', 'productListings/sized_s1', 'productListings/bad_s1', 'carts/b2', 'carts/b3', 'orders/o1']) {
      expect(after[key]).toEqual(before[key]);
    }
  }, EMULATOR_TIMEOUT_MS);

  it('a second --apply changes nothing; the dry run after it has nothing to convert', async () => {
    await run(db, { apply: true });
    const once = await state();
    const again = await run(db, { apply: true });
    expect(again.totals.writes).toBe(0);
    expect(again.rows.filter((r) => r.action === 'convert')).toEqual([]);
    expect(await state()).toEqual(once);
  }, EMULATOR_TIMEOUT_MS);

  it('the report lists every document with its action', async () => {
    const text = formatReport(await run(db, {}), { target: { mode: 'emulator', projectId: PROJECT } });
    expect(text).toContain('DRY RUN (nothing written)');
    expect(text).toContain('products/seed  Standard at 1010 paise  -> convert');
    expect(text).toContain('productListings/seed_s1  Standard pack of 1, 7 packs  -> convert');
    expect(text).toContain('products/floatprice  pricePaise=10.5  -> report-only');
  }, EMULATOR_TIMEOUT_MS);
});

describe('m64-sizes — the environment guard (the price migration\'s own)', () => {
  it('refuses the dev project on the emulator, any non-demo project, and dev without the flag or credentials', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'some-project' })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech' }, {})).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true }, {})).toThrow(GuardError);
    expect(parseArgs(['--apply'])).toMatchObject({ apply: true });
    expect(USAGE).toContain('--i-understand-dev');
  });

  it('the CLI exits 2 on a refused target and 0 for help; its dry run exits 1 while anything is report-only, writing nothing', async () => {
    const env = { ...process.env };
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'not-a-demo'], { env, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env, encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Usage:');
    const before = await state();
    const dry = spawnSync(process.execPath, [SCRIPT, '--project', PROJECT], { env, encoding: 'utf8' });
    expect(dry.status).toBe(1);
    expect(await state()).toEqual(before);
  }, EMULATOR_TIMEOUT_MS);
});
