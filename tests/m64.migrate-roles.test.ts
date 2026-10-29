import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  USAGE,
  formatReport,
  openDb,
  parseArgs,
  planUser,
  resolveTarget,
  run,
  GuardError,
} from '../scripts/migrate/m64-roles.mjs';

/**
 * M6.4 E1 — scripts/migrate/m64-roles.mjs (plan §2.1, §0 item 12).
 *
 * On the emulator, project `demo-m64-migrate-roles` (so nothing else clears
 * these users): ["admin"] becomes ["admin","client"]; every other non-set is
 * reported and never changed (§7 Q14); a dry run writes nothing; a second
 * --apply changes nothing; the guard is the price migration's own.
 */

const PROJECT = 'demo-m64-migrate-roles';
const SCRIPT = path.resolve(__dirname, '../scripts/migrate/m64-roles.mjs');
const EMULATOR_TIMEOUT_MS = 30000;
const SEEDED_AT = Timestamp.fromMillis(Date.UTC(2026, 8, 1));

const USERS: Record<string, Record<string, unknown>> = {
  // already a set
  c1: { roles: ['client'], status: 'active', updatedAt: SEEDED_AT },
  ac1: { roles: ['admin', 'client'], status: 'active', updatedAt: SEEDED_AT },
  s1: { roles: ['superadmin'], status: 'active', updatedAt: SEEDED_AT },
  // converted (a suspended one too: the role set doesn't depend on status)
  a1: { roles: ['admin'], status: 'active', name: 'Old Admin', updatedAt: SEEDED_AT },
  a2: { roles: ['admin'], status: 'suspended', updatedAt: SEEDED_AT },
  // reported, never changed
  sc: { roles: ['superadmin', 'client'], status: 'active', updatedAt: SEEDED_AT },
  sa: { roles: ['superadmin', 'admin'], status: 'active', updatedAt: SEEDED_AT },
  all3: { roles: ['superadmin', 'admin', 'client'], status: 'active', updatedAt: SEEDED_AT },
  order: { roles: ['client', 'admin'], status: 'active', updatedAt: SEEDED_AT },
  dup: { roles: ['admin', 'admin'], status: 'active', updatedAt: SEEDED_AT },
  none: { status: 'active', updatedAt: SEEDED_AT },
  junk: { roles: 'admin', status: 'active', updatedAt: SEEDED_AT },
};

const REPORTED = ['all3', 'dup', 'junk', 'none', 'order', 'sa', 'sc'];

let db: Firestore;

async function reset() {
  await db.recursiveDelete(db.collection('users'));
  const batch = db.batch();
  for (const [id, data] of Object.entries(USERS)) batch.set(db.collection('users').doc(id), data);
  await batch.commit();
}

async function state() {
  const snap = await db.collection('users').get();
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

describe('planUser (pure)', () => {
  it('the three sets are ok, ["admin"] converts, anything else is report-only', () => {
    expect(planUser('x', { roles: ['client'] }).action).toBe('ok');
    expect(planUser('x', { roles: ['admin', 'client'] }).action).toBe('ok');
    expect(planUser('x', { roles: ['superadmin'] }).action).toBe('ok');
    expect(planUser('x', { roles: ['admin'] }).action).toBe('convert');
    for (const id of REPORTED) expect(planUser(id, USERS[id]).action).toBe('report-only');
    expect(planUser('x', undefined).action).toBe('report-only');
  });
});

describe('m64-roles', () => {
  it('a dry run plans every user and writes nothing', async () => {
    const before = await state();
    const { rows, totals, errors } = await run(db, {});
    expect(errors).toEqual([]);
    expect(await state()).toEqual(before);
    expect(Object.fromEntries(rows.map((r) => [r.id, r.action]))).toEqual({
      a1: 'convert',
      a2: 'convert',
      ac1: 'ok',
      all3: 'report-only',
      c1: 'ok',
      dup: 'report-only',
      junk: 'report-only',
      none: 'report-only',
      order: 'report-only',
      s1: 'ok',
      sa: 'report-only',
      sc: 'report-only',
    });
    expect(totals).toEqual({ users: 12, writes: 0, ok: 3, convert: 2, 'report-only': 7 });
  }, EMULATOR_TIMEOUT_MS);

  it('--apply converts exactly the ["admin"] users and leaves every other user untouched', async () => {
    const before = await state();
    const { totals, errors } = await run(db, { apply: true });
    expect(errors).toEqual([]);
    expect(totals.writes).toBe(2);

    const after = await state();
    for (const id of ['a1', 'a2']) {
      expect(after[id]).toEqual({ ...before[id], roles: ['admin', 'client'], updatedAt: expect.any(Timestamp) });
      expect((after[id].updatedAt as Timestamp).toMillis()).toBeGreaterThan(SEEDED_AT.toMillis());
    }
    for (const id of Object.keys(USERS).filter((u) => u !== 'a1' && u !== 'a2')) {
      expect(after[id]).toEqual(before[id]);
    }
  }, EMULATOR_TIMEOUT_MS);

  it('a second --apply changes nothing, and the dry run after it has nothing to convert', async () => {
    await run(db, { apply: true });
    const once = await state();
    const again = await run(db, { apply: true });
    expect(again.totals).toMatchObject({ writes: 0, convert: 0, ok: 5, 'report-only': 7 });
    expect(await state()).toEqual(once);
    const dry = await run(db, {});
    expect(dry.totals.convert).toBe(0);
  }, EMULATOR_TIMEOUT_MS);

  it('a user whose roles changed after the plan is not converted (re-read in the transaction)', async () => {
    await db.collection('users').doc('a1').update({ roles: ['client'] });
    const { totals } = await run(db, { apply: true });
    expect(totals.writes).toBe(1);
    expect((await db.collection('users').doc('a1').get()).data()?.roles).toEqual(['client']);
  }, EMULATOR_TIMEOUT_MS);

  it('the report lists every user by id with its roles and action, and no name', async () => {
    const result = await run(db, {});
    const text = formatReport(result, { target: { mode: 'emulator', projectId: PROJECT } });
    expect(text).toContain('DRY RUN (nothing written)');
    expect(text).toContain('a1  roles=["admin"]  -> convert  -> ["admin","client"]');
    expect(text).toContain('sc  roles=["superadmin","client"]  -> report-only');
    expect(text).toContain('none  roles=-  -> report-only');
    expect(text).toMatch(/report-only\s+7/);
    expect(text).not.toContain('Old Admin');
  }, EMULATOR_TIMEOUT_MS);
});

describe('m64-roles — the environment guard (the price migration\'s own)', () => {
  it('refuses the dev project on the emulator, even with the flag, and any non-demo project', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true })).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'some-project' })).toThrow(GuardError);
  });

  it('refuses the dev project without the flag or without credentials (no emulator)', () => {
    expect(() => resolveTarget({ project: 'swaraj-agrotech' }, {})).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'swaraj-agrotech', iUnderstandDev: true }, {})).toThrow(GuardError);
    expect(() => resolveTarget({ project: 'production-project', iUnderstandDev: true }, {})).toThrow(GuardError);
  });

  it('parses the backfill\'s flags', () => {
    expect(parseArgs(['--apply', '--project', 'demo-x'])).toEqual({ apply: true, project: 'demo-x', iUnderstandDev: false, help: false });
    expect(parseArgs(['--project=swaraj-agrotech', '--i-understand-dev'])).toEqual({
      apply: false,
      project: 'swaraj-agrotech',
      iUnderstandDev: true,
      help: false,
    });
    expect(() => parseArgs(['--drop-legacy'])).toThrow(GuardError);
    expect(() => parseArgs(['--project'])).toThrow(GuardError);
    expect(USAGE).toContain('--i-understand-dev');
  });

  it('the CLI exits 2 on a refused target, and prints help with exit 0', () => {
    const env = { ...process.env };
    const refused = spawnSync(process.execPath, [SCRIPT, '--project', 'not-a-demo'], { env, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('REFUSED');
    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { env, encoding: 'utf8' });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Usage:');
  });

  it('the CLI dry run on the emulator exits 1 while anything is report-only, and writes nothing', async () => {
    const before = await state();
    const env = { ...process.env, GOOGLE_CLOUD_PROJECT: PROJECT };
    const dry = spawnSync(process.execPath, [SCRIPT, '--project', PROJECT], { env, encoding: 'utf8' });
    expect(dry.status).toBe(1);
    expect(dry.stdout).toContain('DRY RUN');
    expect(await state()).toEqual(before);
  }, EMULATOR_TIMEOUT_MS);
});
