import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import type { Firestore } from 'firebase-admin/firestore';
import {
  DEV_PROJECT,
  GuardError,
  USAGE,
  formatReport,
  openDb,
  parseArgs,
  resolveTarget,
  run,
} from '../scripts/migrate/prices-to-paise.mjs';

/**
 * M5.2 B2 — scripts/migrate/prices-to-paise.mjs (plan §4.3 step 2).
 *
 * Emulator-based, inside `npm test`. It uses its own project,
 * `demo-m52-migrate`, so the suites that clear `demo-swaraj-agrotech` can run
 * in parallel without touching these documents.
 */

const PROJECT = 'demo-m52-migrate';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/prices-to-paise.mjs');
const EMULATOR_TIMEOUT_MS = 30000;

/** The fixture catalogue: one product per action the migration can take. */
const FIXTURE: Record<string, Record<string, unknown>> = {
  p_whole: { name: 'Whole rupees', price: 3000 },
  p_1999: { name: 'Nineteen ninety-nine', price: 19.99 },
  p_rounded: { name: 'Three decimals', price: 10.555 },
  p_correct: { name: 'Already migrated', price: 10.1, pricePaise: 1010 },
  p_mismatch: { name: 'Wrong paise', price: 5, pricePaise: 400 },
  p_float_paise: { name: 'Float paise', price: 2, pricePaise: 200.5 },
  p_no_price: { name: 'No price' },
};

let db: Firestore;

const readAll = async () => {
  const snap = await db.collection('products').get();
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
};

const seed = async (docs: Record<string, Record<string, unknown>>) => {
  const existing = await db.collection('products').get();
  const batch = db.batch();
  existing.docs.forEach((d) => batch.delete(d.ref));
  for (const [id, data] of Object.entries(docs)) batch.set(db.collection('products').doc(id), data);
  await batch.commit();
};

beforeAll(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FIRESTORE_EMULATOR_HOST is not set: run this suite through `npm test`.');
  }
  db = await openDb(resolveTarget({ project: PROJECT }));
});

beforeEach(async () => {
  await seed(FIXTURE);
}, EMULATOR_TIMEOUT_MS);

describe('prices-to-paise — migrate', () => {
  it('a dry run plans every case and writes nothing', async () => {
    const before = await readAll();
    const { rows, totals, errors } = await run(db, {});

    expect(await readAll()).toEqual(before);
    expect(errors).toEqual([]);
    expect(Object.fromEntries(rows.map((r) => [r.id, [r.action, r.computedPaise, r.rounded]]))).toEqual({
      p_whole: ['write', 300000, false],
      p_1999: ['write', 1999, false],
      p_rounded: ['write', 1056, true],
      p_correct: ['skip-already-correct', 1010, false],
      p_mismatch: ['fix-mismatch', 500, false],
      p_float_paise: ['fix-mismatch', 200, false],
      p_no_price: ['missing-price-error', null, false],
    });
    expect(totals).toMatchObject({ products: 7, writes: 0, write: 3, 'fix-mismatch': 2, rounded: 1 });
  }, EMULATOR_TIMEOUT_MS);

  it('--apply writes the correct pricePaise (the ROUNDED case included) and leaves price alone', async () => {
    const { totals } = await run(db, { apply: true });
    const after = await readAll();

    expect(totals.writes).toBe(5);
    expect(after.p_whole).toEqual({ name: 'Whole rupees', price: 3000, pricePaise: 300000 });
    expect(after.p_1999).toEqual({ name: 'Nineteen ninety-nine', price: 19.99, pricePaise: 1999 });
    expect(after.p_rounded).toEqual({ name: 'Three decimals', price: 10.555, pricePaise: 1056 });
    expect(after.p_correct).toEqual(FIXTURE.p_correct);
    expect(after.p_mismatch.pricePaise).toBe(500);
    expect(after.p_float_paise.pricePaise).toBe(200);
    expect(after.p_no_price).toEqual(FIXTURE.p_no_price);
  }, EMULATOR_TIMEOUT_MS);

  it('a second --apply makes 0 writes', async () => {
    await run(db, { apply: true });
    const between = await readAll();
    const second = await run(db, { apply: true });

    expect(second.totals.writes).toBe(0);
    expect(second.totals['skip-already-correct']).toBe(6);
    expect(await readAll()).toEqual(between);
  }, EMULATOR_TIMEOUT_MS);

  it('the report lists each product, flags ROUNDED, and prints the totals', async () => {
    const result = await run(db, {});
    const text = formatReport(result, { target: { mode: 'emulator', projectId: PROJECT }, apply: false, dropLegacy: false });

    expect(text).toContain('DRY RUN (nothing written)');
    expect(text).toMatch(/p_rounded .*price=10\.555 .*computed=1056 {2}ROUNDED {2}-> write/);
    expect(text).toMatch(/p_no_price .*-> missing-price-error/);
    expect(text).toMatch(/products\s+7/);
  }, EMULATOR_TIMEOUT_MS);
});

describe('prices-to-paise — --drop-legacy', () => {
  it('drops price only where pricePaise matches it; the dry run writes nothing', async () => {
    await seed({
      d_match: { name: 'Match', price: 10.1, pricePaise: 1010 },
      d_mismatch: { name: 'Mismatch', price: 5, pricePaise: 400 },
      d_no_paise: { name: 'Legacy only', price: 7 },
      d_no_price: { name: 'Already dropped', pricePaise: 700 },
    });
    const before = await readAll();

    const dry = await run(db, { dropLegacy: true });
    expect(await readAll()).toEqual(before);
    expect(Object.fromEntries(dry.rows.map((r) => [r.id, r.action]))).toEqual({
      d_match: 'drop-price',
      d_mismatch: 'keep-mismatch',
      d_no_paise: 'keep-no-paise',
      d_no_price: 'skip-no-price',
    });

    const applied = await run(db, { dropLegacy: true, apply: true });
    const after = await readAll();
    expect(applied.totals.writes).toBe(1);
    expect(after.d_match).toEqual({ name: 'Match', pricePaise: 1010 });
    expect(after.d_mismatch).toEqual(before.d_mismatch);
    expect(after.d_no_paise).toEqual(before.d_no_paise);
    expect(after.d_no_price).toEqual(before.d_no_price);

    expect((await run(db, { dropLegacy: true, apply: true })).totals.writes).toBe(0);
  }, EMULATOR_TIMEOUT_MS);
});

describe('prices-to-paise — environment guard', () => {
  const emu = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' };
  const devCreds = { FIREBASE_CLIENT_EMAIL: 'x@example.test', FIREBASE_PRIVATE_KEY: 'not-a-key' };

  it('allows the emulator with a demo- project', () => {
    expect(resolveTarget({ project: 'demo-anything' }, emu)).toEqual({ mode: 'emulator', projectId: 'demo-anything' });
  });

  it('refuses a non-demo project on the emulator, even the dev project with the flag', () => {
    expect(() => resolveTarget({ project: DEV_PROJECT, iUnderstandDev: true }, emu)).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'my-prod-project' }, emu)).toThrow(/demo-/);
  });

  it('refuses the dev project without --i-understand-dev', () => {
    expect(() => resolveTarget({ project: DEV_PROJECT }, devCreds)).toThrow(/--i-understand-dev/);
  });

  it('refuses unknown projects even with the flags', () => {
    for (const project of ['my-prod-project', 'swaraj-agrotech-prod', 'demo-swaraj-agrotech', null]) {
      expect(() => resolveTarget({ project, iUnderstandDev: true }, devCreds)).toThrow(GuardError);
    }
  });

  it('allows the dev project only with both flags, no emulator host and the owner-supplied credentials', () => {
    expect(resolveTarget({ project: DEV_PROJECT, iUnderstandDev: true }, devCreds)).toEqual({
      mode: 'dev',
      projectId: DEV_PROJECT,
    });
    expect(() => resolveTarget({ project: DEV_PROJECT, iUnderstandDev: true }, {})).toThrow(/FIREBASE_CLIENT_EMAIL/);
  });

  it('refuses when the credential environment names another project', () => {
    expect(() =>
      resolveTarget(
        { project: DEV_PROJECT, iUnderstandDev: true },
        { ...devCreds, NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'some-other-project' }
      )
    ).toThrow(/NEXT_PUBLIC_FIREBASE_PROJECT_ID names a different project/);
  });

  it('parses the flags and rejects unknown ones', () => {
    expect(parseArgs(['--apply', '--project', DEV_PROJECT, '--i-understand-dev'])).toEqual({
      apply: true,
      dropLegacy: false,
      project: DEV_PROJECT,
      iUnderstandDev: true,
      help: false,
    });
    expect(parseArgs(['--project=demo-x', '--drop-legacy']).dropLegacy).toBe(true);
    expect(() => parseArgs(['--force'])).toThrow(/Unknown argument/);
    expect(() => parseArgs(['--project'])).toThrow(/needs a value/);
  });

  it('the CLI exits 2 on a refused target, and prints help with exit 0', () => {
    // The parent's environment without any emulator host or credential.
    const env = { ...process.env };
    for (const k of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) delete env[k];
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'my-prod-project', '--i-understand-dev'], {
      env,
      encoding: 'utf8',
    });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('REFUSED');

    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env, encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout.trim()).toBe(USAGE.trim());
  });
});
